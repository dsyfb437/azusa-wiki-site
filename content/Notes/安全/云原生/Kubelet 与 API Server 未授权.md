---
tags: [安全, 云原生, 待核对]
---

# Kubelet 与 API Server 未授权

Kubelet 与 API Server 未授权指 kube-apiserver 的 8080 / 6443 与 kubelet 的 10250 在免认证状态下可达：前者在 master，后者在每台 node 上；打通即等于无凭据下发集群指令、在容器里执行命令。

## kube-apiserver 的 8080 与 6443：同一服务的两种认证形态

两个口分工明确：**8080** 是 [HTTP](https://www.rfc-editor.org/rfc/rfc9110) 的 insecure 端口，不校验身份，定位是测试用；**6443** 走 HTTPS 与 [TLS](https://www.rfc-editor.org/rfc/rfc8446)，默认要认证。

分界是 **1.16.0**：低于它默认开 8080，大于等于则默认关闭，须在 `/etc/kubernetes/manifests/` 下 kube-apiserver 的静态 Pod 清单里加 `--insecure-port=8080`、`--insecure-bind-address=0.0.0.0` 才开。成因因此有二：老版本默认开着；新版本有人图方便把绑定地址放到 `0.0.0.0`，与安全组放行全网等价。

判断不必纠结版本，直接请求 `http://<靶机>:8080/` 或 `https://<靶机>:6443/`：返回节点、Pod 的 JSON 即未授权，返回 403、`Unauthorized` 或要认证则鉴权在位。

## 6443 未授权的成因：system:anonymous 被绑进 cluster-admin

RBAC 配错是主因：把系统匿名用户 `system:anonymous` 用 `clusterrolebinding` 绑到 `cluster-admin`，匿名请求就带了管理员权限。检查时看有没有指向 `cluster-admin` 的那条 ClusterRoleBinding 即可。

利用与 8080 同构，只差协议：

- 向 `/api/v1/namespaces/default/pods/` 发 POST，请求体是 Pod 清单：`kind: Pod`，容器挂 `hostPath` 卷，卷的 `path` 写 `/`，`mountPath` 指容器内目录。
- kubectl 连 6443 要带 `--insecure-skip-tls-verify`，提示输账号密码可随意填；之后 `get pods`、`exec` 与 8080 一样。

踩坑在地址：照网上文章抄的路径，末尾斜杠多一个少一个都返回 **405**，Pod 建不出来；核对斜杠重发才得 **201 Created**。教材认为这类文章多为互相转载，错一处后面全错，复现只能以返回码回推地址。

## kubelet 10250 的两个配置开关

kubelet 跑在 node 上，配置也在 node 上，默认不许匿名。改 `/var/lib/kubelet/config.yaml` 两处：`authentication.anonymous.enabled` 置 `true`，`authorization.mode` 改成 `AlwaysAllow`，再 `systemctl restart kubelet` 生效。

验证看 `https://<靶机>:10250/`：返回 `Unauthorized` 是没开，返回一大段 JSON 就是开了，`/pods`、`/runningpods/` 列出该节点全部 Pod。

## /run 接口能执行命令，但权限停在容器里

接口是 `/run/<namespace>/<pod>/<container>`，方法 POST，表单只带 `cmd=`；三个占位值都从 10250 返回的 Pod 数据里抄。`id`、`ls`、`uname` 都能回显，但在宿主机目录新建文件后用 10250 `ls` 看不到——命令仍在容器内跑，拿到的只是容器权限，要落到 node 还得走容器逃逸，如 [[Docker 特权模式逃逸]]。

## 建 Pod 时挂宿主机根目录，命令才落到 node

api-server 未授权的价值是能自建 Pod 并挂宿主机目录：把 node 的 `/` 以 `hostPath` 挂到容器内 `/mnt` 后，`/mnt/etc/cron.d/` 就是宿主机计划任务目录，在里面写一条周期任务，执行者就是 node。

两个现象值得记：Pod 名冲突会创建失败，改名再提交，状态先创建中、拉完镜像才变 `Running`，演示用小镜像；回连来源不是 master，而是 Pod 被调度到的 node——教材演示预期落 node2，实际回连自 node1。先看清自己站在 master、node 还是 Pod 哪一层，比记命令更重要。

## 黑盒阶段靠特征端口认出 K8s

无权限时只看端口：api-server 是 6443（旧版另有 8080），kubelet 是 10250、10255，etcd 是 2379。测绘平台按应用关键词能批量检索到带 6443 的资产。扫不到不等于没有：目标在内网或有防火墙都会漏，判断要结合 [[端口扫描与协议识别]] 与返回页面，别死认端口。

教材指出这些点多数是配置不当，配好就不出问题；实战最常见的入口仍是业务镜像自带漏洞——从 Pod 打进去、逃逸、再横向。同源问题见 [[etcd 与 K8s 配置泄露]]、[[Dashboard 与 Kubectl Proxy 暴露]]。

## 收敛与自查

- 1.16.0 及以后不手工开 insecure port，`--insecure-bind-address` 绝不给 `0.0.0.0`。
- 不把 `system:anonymous` 绑到 `cluster-admin`，匿名最多留 discovery 只读权限。
- kubelet 保持 `authentication.anonymous.enabled: false`、`authorization.mode: Webhook`，10250 只对 API Server 网段放行。
- 用 PodSecurity Admission 或准入控制器禁掉 `hostPath` 挂 `/` 与 `privileged`，让「能建 Pod」不再等于「能控宿主机」。

来源：第 97 天讲义；第 101 天视频笔记。

## 关联

- **对比** [[etcd 与 K8s 配置泄露]]：那边 2379 要关 `client-cert-auth`、改监听地址两项同时成立；这边 6443 是 RBAC 把匿名绑进 `cluster-admin`。
- **对比** [[Dashboard 与 Kubectl Proxy 暴露]]：面板靠 `enable-skip-login` 跳过登录，proxy 用 `--address 0.0.0.0` 转发 8009；这边 6443 认证没开。
- **后续** [[K8s 污点与横向移动]]：建 Pod 只解决能下发指令，落哪台 node 归调度器；要上带污点的 master，得补 `spec.tolerations` 容忍字段。
- **后续** [[Docker 特权模式逃逸]]：`/run` 只把 `cmd=` 丢进容器执行，宿主机新建的文件它 `ls` 不到；要上 node 得看 `CapEff` 全 f、挂 `/dev/vda1`。

[[安全|返回安全]]

![[安全概念索引#容器与云资源|专题导航]]
