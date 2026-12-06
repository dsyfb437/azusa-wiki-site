---
tags: [安全, 云原生, 待核对]
---

# Dashboard 与 Kubectl Proxy 暴露

Dashboard 与 kubectl proxy 暴露指 K8s 控制面的两类入口问题：面板被配置成可跳过登录，或用 `kubectl proxy` 把只监听本地的 API Server 转发到对外地址，集群管理面因此直接暴露。

## 面板是集群的 Web 控制端，默认 8001

Kubernetes Dashboard 把 `kubectl` 常用操作图形化：看节点与工作负载、提交 YAML 建 Pod、进容器终端。默认端口 **8001**，实际监听由部署用的配置文件决定，也常经 `nodePort` 转发到别的端口（演示环境落在 3009）。

部署、查看、卸载都靠这份 YAML：`kubectl apply -f <面板配置文件>.yaml`、`kubectl get pod,svc -n kubernetes-dashboard`、`kubectl delete -f <面板配置文件>.yaml`。

面板的 ServiceAccount 通常绑定 `cluster-admin`，即管理集群的最高权限。所以打进面板不是「看到一个仪表盘」，而是直接拿到管理员操作面：能建 Pod 就能挂宿主目录，能 exec 就能落地命令。

## 未授权只有两个成因：skip 开关与登录凭据

Dashboard 未授权分两种情况：

1. **本身存在免登录的 [HTTP](https://www.rfc-editor.org/rfc/rfc9110) 接口**，默认不对外暴露，一旦整个面板被放到公网，接口也跟着暴露；
2. **嫌登录麻烦改配置**：打开 `enable-skip-login`，登录页多出「跳过」按钮，点一下即以面板自身的 `cluster-admin` 身份进入。

第一种是暴露面问题，第二种是鉴权被主动关掉，后者更常见。判断入口只看登录页：有「跳过」就点进去；没有才是常态，此时需 token 或 kubeconfig 登录。这一层对应**弱口令与凭据泄露**——面板不做口令策略，token 长期不过期，管理员把 kubeconfig 或 token 留在浏览器、笔记、代码仓库里，泄露即登录。部分版本面板不支持文件登录，只能走命令行。

## kubectl proxy 把 API Server 搬到对外地址

`kubectl proxy` 是官方代理转发功能：本地起一个 HTTP 代理转给 API Server，方便没配证书的机器访问。

默认只监听 `<本机>`，改成对外监听后 API Server 就被搬到外部。代理前后差别直观：代理前 8009 无内容，代理后同一端口直接返回 API Server 响应，`kubectl -s http://<靶机>:8009 get pods -n kube-system` 即可读出集群资源。

暴露面由几个参数决定：

| 参数 | 作用 |
|---|---|
| `--address` | 监听地址，`0.0.0.0` 即对所有网络开放 |
| `--port` | 代理监听端口，如 8009 |
| `--accept-hosts` | Host 头正则，`^.*$` 即不限制 |
| `--insecure-skip-tls-verify` | 跳过与 API Server 的证书校验，自签环境常用 |

proxy 本身不是漏洞，问题在于被代理出去的服务按本地免认证处理，凭据在代理进程里，谁连上谁就是管理员。这与 [[etcd 与 K8s 配置泄露]] 一致：只允许本地访问的组件被放出去，安全配置就翻成了入口。

## 进了入口之后：hostPath 挂载根目录的后门 Pod

无论从面板还是命令行进来，后利用是同一套：

1. 建一个 Pod，镜像取尽量小的 Linux 镜像，把宿主机根目录用 `hostPath` 挂到容器内 `/mnt`；
2. 等状态 `ready` 后进容器终端；
3. `cd /mnt` 即宿主机根目录，`chroot . bash` 落到宿主机 shell；也可往 `/mnt` 下的宿主机计划任务里写东西，等定时触发。

面板里这一步就是「+」→ 上传或粘贴 YAML → 保存 → exec，等价于 `kubectl apply -f` 与 `kubectl exec -it`。它不同于 [[Docker 特权模式逃逸]]：不依赖特权容器，只要允许指定 `hostPath` 就能自己开逃逸口，之后按 [[K8s 污点与横向移动]] 从 node 摸向 master。

## 先判「打不开」还是「没权限」，再谈收敛

先分清两类失败：

- Pod 已 running 却打不开页面：先看 Pod 是否 `ready`，再看浏览器是否不信任面板的自签证书（演示中需给浏览器加信任）；
- 服务启动异常：多半是改配置时改坏或漏改别处，换回官方原始配置、只动 `enable-skip-login` 一处重启；
- kubectl 报配置文件不存在：多为 `--kubeconfig` 后的文件名写错。

教材认为两类问题都不是 K8s 自身的漏洞，而是管理员图方便：关登录、监听 `0.0.0.0`、随手代理。默认配置下许多组件只监听本地（如 [[Kubelet 与 API Server 未授权]] 的 8080、10250），未授权也只能本地看，需借 [[SSRF 服务端请求伪造]] 才通；可对照 [[未授权访问三形态]] 看「只监听本地 / 只暴露端口 / 两者兼备」。收敛侧：面板不开 skip、按最小权限授权面板 ServiceAccount、proxy 不留 `--address=0.0.0.0`、对外只留必要入口。

来源：第 98 天讲义；第 103 天视频笔记。

## 关联

- **对比** [[Kubelet 与 API Server 未授权]]：那篇直连 8080、6443、10250 看返回 JSON 判鉴权；本篇用 `--address` 把本地 API Server 代理到 8009。
- **前置** [[etcd 与 K8s 配置泄露]]：面板要 token 才能登录，etcd 2379 未授权时可用 `etcdctl` 捞出 Service Account token 填进登录框。
- **对比** [[Docker 特权模式逃逸]]：本篇不要 `--privileged`，Pod 能写 `hostPath` 把 `/` 挂到 `/mnt` 就 `chroot . bash` 到宿主。
- **后续** [[K8s 污点与横向移动]]：后门 Pod 只落在单台 node；跳 master 得看 `Taints` 有无 `NoSchedule`，再写 `tolerations` 调度过去。

[[安全|返回安全]]

![[安全概念索引#容器与云资源|专题导航]]
