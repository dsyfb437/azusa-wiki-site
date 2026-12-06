---
tags: [安全, 云原生, 待核对]
---

# K8s 污点与横向移动

K8s 污点与[横向移动](https://attack.mitre.org/tactics/TA0008/)指拿下容器 shell 后，借节点污点（Taint）判断 master 是否挡普通 Pod，再用容忍（tolerations）把后门 Pod 调度过去并挂载逃逸，从 worker 节点跳到控制面。

## 污点是节点侧的调度闸门，容忍是 Pod 侧的通行证

K8s 里的横向移动，指拿到一台节点权限后去取得另一台 node 或 master 的权限；污点就是这条路上第一道要先判断的闸门。

污点写在节点对象上，形如 `key=value:Effect`，Effect 有三种：`NoSchedule`（新 Pod 不被调度过来，已在运行的不管）、`PreferNoSchedule`（软性，尽量不调度）、`NoExecute`（连已在运行的 Pod 一起驱逐）。默认装出来的集群会给 master 打一个 `node-role.kubernetes.io/master:NoSchedule`，目的就是不让业务 Pod 落到控制面。

Pod 想落到有污点的节点，必须在 `spec.tolerations` 里显式声明容忍：`key` 对应污点的键，`operator: Exists` 表示键存在即可容忍、不比较值，`operator: Equal` 还要求 `value` 与污点值一致，`effect` 要与污点的 Effect 对齐。横向移动的技巧全在这里——拿到能创建 Pod 的权限，就等于能给自己的 Pod 写任意容忍。

判定节点有没有污点，两条命令足够：

- `kubectl get nodes`：先看节点清单与状态；
- `kubectl describe node <节点名>`：详情里的 `Taints` 字段才是准的，实战中常接 `grep -i taint` 一次过滤多台。

教材给出的判定口径是：`Taints` 值后面跟减号、或者为空，等于没设污点；有实际值才算设置过。教材同时认为这一步可以跳过——直接把带容忍的 Pod 建上去，调度成功就说明通，失败再回头查详情，成本比读文档低。

## 先确认自己在容器里，再看 Pod 归属哪台节点

从 Web 漏洞打进 Pod 后，第一件事不是提权而是认清环境。典型现象是 `ifconfig`、`netstat` 一条都执行不了，这不是系统坏了，而是镜像只保留了极少量二进制，人已经在容器内。

判断分两步：`ls -al /` 看有没有 `.dockerenv`，有则在 Docker 里；K8s 的 Pod 同样由容器运行时承载，所以还要看进程与挂载信息里有没有 `kubepods` 一类关键字，有才是 Pod。

更关键的是 **Pod 归属**：`kubectl get pods -o wide` 的 `NODE` 列直接给出这个 Pod 落在哪台节点。这一列决定逃逸出来的是哪台主机——落在 node 上的 Pod 逃出来就是那台 node，落在 master 上的逃出来就是控制面，教材的说法是「通过它就能拿到所有下属节点」。所以后面所有横向动作，目标都是把自己的 Pod 调度到想要的节点上。

## 第一跳：未授权建 Pod 与 hostPath 挂载拿到节点

靶场里逃逸的四条常规路（挂载目录、特权模式、Docker 自身漏洞、内核漏洞）常常一条都不满足，此时先做信息收集而不是硬打。[[容器逃逸内核漏洞与 CDK|CDK]] 一类的工具会依次输出 SUID、节点数据、提权方式、端口、K8s 账号、内核漏洞线索、API 端口与地址，最有价值的发现是 **API Server 允许匿名请求（anonymous request）**；同时探到的地址是集群虚拟 IP，形如 `https://<API Server 内部地址>:443`，落在装集群时分配的 Service 网段里，不是节点平时用的内网网段。

有匿名请求基本等于有创建权限：向 `/api/v1/namespaces/<命名空间>/pods` 发 POST，请求体是一个挂载了宿主机根目录的 Pod——`volumes[].hostPath.path` 写 `/`，`volumeMounts[].mountPath` 写 `/host`——`metadata.name` 换成没被占用的唯一值。这里最容易翻车的不是思路而是标点：教材演示中两次失败都只是引号或符号写错，命令里多一个引号就「毫无回显」，改成单引号或换回原样的命令才成功。验证不能看面板，要 `get pods` 后过滤自己起的名字。

以控制台方式连容器会遇到第二个坑：WebShell 的终端是**单次执行、非交互式**的，`kubectl exec` 若不把整条命令挂在 `--` 之后就会卡死（它要等你输用户名密码再回显，这条通道给不了）。办法是把连接参数写死、一次执行完：

```
kubectl --server=https://<API Server 内部地址>:443 \
  --insecure-skip-tls-verify=true --username=A --password=A \
  exec <后门 Pod 名> -- ls /host
```

`--username`、`--password` 是占位，走匿名路径时并不校验，但客户端要求参数齐备。`ls /host` 列出的已是宿主机根目录，逃逸到此完成；用 `hostname` 或面板对照确认落地节点，通常是某台 worker。再往上一步是写 `/host/etc/cron.d/` 计划任务做持久化——外层已用双引号时内层必须改单引号，否则符号冲突写不进去。

## 第二跳：给后门 Pod 加容忍，落到被污染的 master

拿到 node1 后，主线是 `describe node` 过滤 `Taints`，会看到 node1、node2 为空、master 有值。把第一跳那份 Pod 清单复制一份，只改两处：

- `spec.tolerations` 补一条，`key` 取 master 上查到的污点键（默认即 `node-role.kubernetes.io/master`），`operator: Exists`，`effect: NoSchedule`；
- `metadata.name` 换新名字，避开已有 Pod。

`kubectl create -f` 提交时同样要带整套 `--server`、`--insecure-skip-tls-verify`、`--username`、`--password`（匿名路径下认证参数是摆设，但客户端仍要求）。创建成功后 `get pods -o wide` 的 `NODE` 列应当直接是 master；再 `exec` 进去列一遍挂载目录，读到的就是 master 的根文件系统，flag 在 `/root` 下。

这一步也留下一个未解问题：节点分配本由调度器按资源、亲和性与污点综合决定，教材试着用 `nodeName` 强制指定，现场两次都报错，属未验证结论；教材认为写 `affinity` 更可靠，但没有展开。

## 另一条路：从挂载目录里捡 kubeconfig

污点不是必经之路。逃逸后在挂载出的宿主机目录里翻 `/etc/kubernetes/`、`/root/.kube/` 一类位置，常能找到 `kubeconfig` 或 `config` 文件；拷回本地用 `--kubeconfig=config` 就能直连集群：

```
kubectl -s https://<API Server 内部地址>:443/ --kubeconfig=config \
  --insecure-skip-tls-verify=true get nodes
```

这条路的意义是**不依赖未授权**：开没开匿名请求都能连，权限还比匿名高，能 `apply` 新清单、`exec` 进任意 Pod。它属于典型的凭证复用，与 [[etcd 与 K8s 配置泄露]]、[[Kubelet 与 API Server 未授权]] 里拿到的是同一类资产。

## 靶场与实战的差别，以及收敛方向

教材反复强调一处落差：靶场里能从 Pod 直接访问集群内部地址，真实环境对外只暴露那个 Web 应用的端口，内网段外网根本访问不到，教材的原话是「即使存在未授权你也不知道，只能先进去、有了网络权限之后才操作」。反过来，不逃逸也走不下去：容器里命令不全，[[端口扫描与协议识别|端口扫描]]做不了，必须先逃到节点，再针对 node 与 master 做探测。

防守侧要收的口子正好对应上面每一跳：关闭 API Server 匿名认证，并在 RBAC 里去掉 `system:anonymous` 的默认绑定；用准入控制限制 `hostPath` 挂载与 `privileged`、`hostPID`、`hostNetwork`；master 的 `NoSchedule` 之外再加节点隔离，避免任何带容忍的 Pod 都能落到控制面；收紧节点上 `kubeconfig`、`admin.conf` 的权限并轮换证书。检测上，突然出现的 `ubuntu:18.04` 加长 `sleep` 的常驻 Pod、挂载 `/` 的 Pod、以及 Pod 网段对 API Server 的匿名 POST，都是高价值告警点。

来源：第 99 天讲义；第 104 天视频笔记。

## 关联

- **前置** [[Kubelet 与 API Server 未授权]]：第一跳就是照该篇在 6443 发匿名 POST，请求体是带 `hostPath` 根挂载的 Pod；它按 8080、6443、10250 各端口返回码判断哪个口未授权，POST 路径末尾斜杠写错会返回 405。
- **前置** [[容器逃逸内核漏洞与 CDK]]：先在容器里跑 `cdk ev` 收集 K8s 账号、API 地址与端口，本条正是靠它发现 API Server 允许匿名建 Pod；该篇的 `cdk auto-escape` 负责从容器落到节点。
- **对比** [[etcd 与 K8s 配置泄露]]：本条捡宿主机上的 `kubeconfig` 直连集群，不依赖未授权；该篇要靠 2379 端口通且 `client-cert-auth` 关闭，再用 `etcdctl --prefix` 捞 token，条件更苛刻但拿到的是同类凭证。
- **上位** [[Docker 逃逸]]：该篇按启动方式把逃逸分成特权模式、危险挂载、组件与内核漏洞三条，止步于容器到宿主；本条从落到 node 起接着走，用 `describe node` 读 `Taints`、补 `tolerations` 调度到 master。

[[安全|返回安全]]

![[安全概念索引#容器与云资源|专题导航]]
