---
tags: [安全, 云原生, 待核对]
---

# etcd 与 K8s 配置泄露

etcd 与 K8s 配置泄露指的是：集群的键值数据库 2379 端口被未授权读写，或者承载管理凭证的 kubeconfig 文件被泄漏出去，两条路径都直接交出 token 与证书，可据此连上 API Server 接管整个集群。

## 2379 端口里存的是 Service Account token 和证书

etcd 随控制面跑在 master 上，默认监听 2379，K8s 把节点注册信息、Service Account token、各类 Secret 和证书都序列化后写在这里。用 kubeadm 部署时，它的静态 Pod 清单落在 `/etc/kubernetes/manifests/etcd.yaml`，这个文件就是判断「能不能打」的第一依据。

找目标很直接：用网络空间测绘按 2379 搜，返回里带 etcd 版本和健康信息的，多半是某个集群的控制面，与 [[网络空间测绘与威胁情报]] 是同一套定位思路，只是特征换成了端口加响应体。

版本要先分清：v2 是纯 [HTTP](https://www.rfc-editor.org/rfc/rfc9110) 的 KV 接口，v3 是 gRPC 加网关。集群越新越是 v3，v2 属于多年前的老集群，现在能碰到的机会很小。

## 真未授权要「取消证书校验」和「监听 0.0.0.0」同时成立

默认安装的 etcd 是安全的：`client-cert-auth` 为 true，客户端必须带证书；监听地址是 <本机>，外部连不进来。两处配置组合出三种状态，只有第一种能直接打：

- **两项都放开**：删掉证书校验，同时把监听改成 0.0.0.0，外部不带证书即可读写，这才是真正的未授权。
- **只删了 `client-cert-auth`**：端口通了，`etcdctl` 从外部连却报连接关闭：服务仍只监听本地，只有本地访问才免认证，外部地址照样要证书。这就是「假未授权」。
- **两项都保持默认**：外面根本连不上，只能借业务应用的 [[SSRF 服务端请求伪造]]，让 Pod 自己请求 <本机>:2379。

现场判读只有两个信号：浏览器打开 `https://<靶机>:2379` 返回 `404 page not found`，说明端口和协议都已打通（根路径本来就没有内容）；而 `etcdctl` 一连就断开，说明校验其实还在生效。

## v2 用一条 URL 列全量，v3 靠 etcdctl --prefix 捞 secrets

v2 不需要客户端：访问 `http://<靶机>:2379/v2/keys/?recursive=true` 就返回整棵键树的 K/V；返回空通常说明目标是 v3，而不是库里没数据。

v3 要单独装 `etcdctl`，用 `--endpoints` 指到目标再按前缀列举：

- 列键：`etcdctl --endpoints=<靶机>:2379 get / --prefix --keys-only | grep /secrets/`
- 读 token：`etcdctl --endpoints=<靶机>:2379 get /registry/secrets/kube-system/<sa 名>-token-<后缀>`
- 验可写：`etcdctl --endpoints=<靶机>:2379 put /testdir/testkey1 "<值>"` 后再 `get` 读回，说明这个库不止可读

拿到 token 后换一个身份访问 API Server：`kubectl --insecure-skip-tls-verify -s https://<靶机>:6443/ --token="<token>" -n kube-system get pods`，能列出 Pod 就意味着已经是集群内的合法身份。

容易忽略的前提是：初始化不久的集群里本来没有 Service Account token 和证书，库是空的，能连上也只能看看它存了什么。教材认为 etcd 未授权在攻击面图上不标重点，正因为条件叠得太苛刻——要暴露、要关校验、版本要对、库里还得有凭据。

## kubeconfig 的查找顺序说明凭据全在这一个文件里

kubectl 按固定顺序找配置：`--kubeconfig` 参数优先，其次是环境变量 `$KUBECONFIG`，都没有才落到默认的 `~/.kube/config`。文件里是 API Server 地址、集群 CA 和客户端证书私钥，等价于一张管理员身份证。

泄漏面比 etcd 宽得多：webshell 翻用户目录能翻到，代码仓库、镜像和资源平台上也常有人把 `config` 传上去（见 [[源码泄漏与备份文件]]）。用法就是把它放到本地带上：

`kubectl -s https://<靶机>:6443/ --kubeconfig=config --insecure-skip-tls-verify=true get nodes`

去掉 `--kubeconfig` 就提示输入用户名密码，或以匿名用户被拒；文件名写错则报文件不存在——这反过来证明权限全在这个文件里。面板支持选文件登录时也可以直接选它。

## 凭据到手后的落点都是同一个后门 Pod

不管入口是 etcd 里捞到的 token、泄漏的 kubeconfig，还是集群面板（[[Dashboard 与 Kubectl Proxy 暴露]]），后续三步完全一样：

1. 提交一个 Pod 清单：镜像选尽量小的 Linux 启动镜像（省拉取时间），把宿主机根目录用 `hostPath` 挂到容器内的 `/mnt`。
2. `kubectl exec -it <pod> -- bash` 进容器。
3. `cd /mnt` 看到的就是宿主机根目录，`chroot . bash` 把根切过去即完成逃逸。

原因是 `hostPath` 由使用者自己指定，等于给自己留了逃逸口，同一条挂载还能用来改宿主机计划任务。所以有个简单判据：**能创建 Pod 又能写 `hostPath` 的账号，实际上已经拥有宿主机权限**（[[Docker 特权模式逃逸]]）。

## 修复要落在默认配置不被改动上

这类问题的共性：全是配置问题，不是漏洞。管理员图方便，删掉 `client-cert-auth`、把监听改成 0.0.0.0、用完 `kubectl proxy` 不关。教材认为 K8s 本身相对安全，用户量太大，真随手就能打掉早就出事了。

防护就三件事：控制面端口（2379、6443、8009）不对公网暴露，远程访问走跳板；etcd 的证书校验与本地监听保持默认；kubeconfig 不落在开发机和代码仓库，RBAC 不发放可创建 Pod、可挂 `hostPath` 的权限。

实战主流也不是先打 K8s 未授权，而是先打 Pod 里的业务应用，拿到容器后逃逸到节点，再横向到 master（[[K8s 污点与横向移动]]）。etcd 与配置文件泄漏是这条链后半段的加速器：拿到它们就不必一层层往上爬。

来源：第 98 天讲义；第 103 天视频笔记。

## 关联

- **前置** [[SSRF 服务端请求伪造]]：etcd 只监听 <本机> 且 `client-cert-auth` 为 true，外部连不上，只能靠业务应用的 SSRF 让 Pod 打 <本机>:2379。
- **对比** [[Kubelet 与 API Server 未授权]]：6443 是 RBAC 把 `system:anonymous` 绑进 `cluster-admin`；2379 要证书校验与监听地址同时放开。
- **并用** [[Dashboard 与 Kubectl Proxy 暴露]]：面板 `enable-skip-login` 或 proxy 的 `--address` 是另一路入口，落点同为挂 `hostPath` 的后门 Pod。
- **易混** [[Docker 特权模式逃逸]]：建 Pod 写 `hostPath` 就能把 `/` 挂到 `/mnt` 再 `chroot`，不必 `--privileged`；那边先验 `CapEff`。

[[安全|返回安全]]

![[安全概念索引#容器与云资源|专题导航]]
