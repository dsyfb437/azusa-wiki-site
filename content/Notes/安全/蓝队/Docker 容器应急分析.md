---
tags: [安全, 蓝队, 待核对]
---

# Docker 容器应急分析

Docker 容器应急分析针对镜像本身被污染这类事件：攻击者在镜像构建层里写入后门、挖矿程序或恶意入口点，用户 `docker run` 后恶意代码随容器启动；处置要从镜像层与运行时配置还原它做了什么，再冻结、取证、下线。

## 镜像层才是落地点，容器只是它的运行实例

主机应急里恶意文件落在磁盘某个路径，容器里不是——镜像由多层只读层叠加而成，恶意文件可能只存在于中间某一层。`docker ps` 看到的是一次运行实例，删掉容器和镜像重建，只要基础镜像还是脏的，问题就会复现。所以排查顺序是「镜像 → Dockerfile → 运行时配置」，而不是「进程 → 文件」。

镜像污染集中在两处：一是拉取的第三方或官方镜像被抢注、被替换，同一个 `tag` 对应的 `DIGEST` 已经变了；二是自建 CI 的构建脚本被改动。前者用 `docker images` 对比 `IMAGE ID` 与 `DIGEST` 就能发现异常，后者只能回到 Dockerfile 去看。

## 先 docker pause 冻住，别急着 kill

容器处置有一个反直觉的地方：停得越彻底，证据丢得越多。`docker kill`、`docker rm -f` 会连同可写层、进程内存与环境变量一起清掉，而这些恰恰是判断「谁在跑、跑了什么、连去哪」的依据。

正确顺序是先冻结再取证：

- `docker pause <容器ID>` 向容器内所有进程发 SIGSTOP，进程与内存都保留，网络连接不会主动断开，需要时 `docker unpause` 可恢复。
- 冻结之后再 `docker inspect`，把完整配置落盘，然后把可写层与镜像层目录拷出来。
- 只有确需观察行为时才重新 `docker run`，且应加 `--network none` 或接入隔离网络、不写 `--restart=always`、不加 `--privileged`、不挂 `-v /var/run/docker.sock`、不映射宿主目录，观察完立即删除。

把可疑镜像当普通容器直接跑起来，是最常见的一次污染变两次事故。容器逃逸方向的风险可对照 [[Docker 逃逸]]。

## docker history --no-trunc 读构建历史

`docker history <镜像>` 按层倒序列出每一层的大小与创建命令 `CREATED BY`。默认会把长命令截断，加 `--no-trunc` 才能看到完整指令——恶意点几乎都藏在被截断的那半句里，常见形态是 `RUN curl ... | sh`、`ADD` 一个来路不明的压缩包、`ENV` 里直接写矿池地址与钱包、`ENTRYPOINT` 被改成自写的启动脚本。

判断上三条线索很有效：`RUN` 后面跟着下载执行、出现来源不明的 `ADD`、某一层体积异常大。同时出现基本可以认定镜像被改过。`docker history` 只读镜像元数据、不执行镜像内容，是安全的。

## dfimage 把层还原成 Dockerfile 指令

`dfimage -sV=1.36 <镜像>` 从镜像各层反解出等价的 Dockerfile 指令序列，恶意镜像「装了什么、下了什么、改了哪个二进制」在输出里能直接看到，这就是最省事的 Dockerfile 路径定位。两个细节：

- `-sV` 是 schema 版本参数，遇到解析失败的老旧或异形镜像时用它指定或跳过校验，不要因为一次报错就放弃。
- 输出是**按层拼出来的** Dockerfile，与原文件不逐字节相同，层的合并与 `RUN` 链的拆分都会造成差异，比对要按语义看。

`docker save -o image.tar <镜像>` 后解开 tar 同样能得到各层 `layer.tar`，比 dfimage 更原始，适合做证据留存。

## inspect 的三个对象：Config、LowerDir 与运行时配置

`docker inspect --format` 是镜像分析里最省事的入口，三条命令对应三类问题：

- `--format='{{json .Config}}'` 看运行时配置：`Env`、`Entrypoint`、`Cmd`、`User`、`ExposedPorts`、`Healthcheck`、`Labels`。矿池地址、反弹地址、被改过的入口点大多在这里露出。
- `--format='{{.GraphDriver.Data.LowerDir}}'` 输出 overlay2 的下层目录，多个路径以冒号分隔，每一项对应 `/var/lib/docker/overlay2/<层ID>/diff`，直接进去就能看该层写入的文件，这是定位 Dockerfile 落地路径最直接的手段。
- 完整 `docker inspect` 还能看到 `Mounts` 与 `HostConfig`（`Privileged`、`CapAdd`、`PidMode`、`NetworkMode`），据此判断容器是否具备逃逸到宿主的能力。

## 基线检查分两层：宿主上的容器清单与镜像里的组件

容器侧基线看四组字段，而不是只看 `docker ps`：

- 资源：`docker stats --no-stream`，挖矿容器 CPU 长期贴顶且曲线平直。
- 端口与重启策略：`docker ps -a` 的 `PORTS` 出现 `0.0.0.0:xxxx`、`STATUS` 带 `Restarting`，配合 `HostConfig.RestartPolicy` 看是否 `always`——这是挖矿镜像最常用的自愈手段。
- 挂载与卷：`Mounts` 里出现 `/`、`/etc`、`docker.sock`，或 `-v` 指向宿主敏感目录。
- 日志：`docker logs --tail 200 <容器ID>` 看启动瞬间的下载与探测行为。

镜像侧[[Windows 与 Linux 基线检查|基线]]用[[SCA 组件依赖分析#清单怎么读：版本对公告，修复建议分三档|组件扫描器]]，两个常用工具：

- `grype <镜像>` 默认只扫最后一层，`grype <镜像> --scope all-layers` 才扫全部层；恶意镜像塞在中间层的组件只有加这个参数才看得见。
- `trivy image <镜像>:<tag>` 输出 OS 包与语言依赖的 CVE，顺带能看出基础镜像是否已过期。

两者查的都是已知漏洞与过期依赖，属于组件维度，不是后门检测；后门与挖矿仍要靠 `history`、`Config` 和层目录里的文件比对，定性思路与 [[挖矿病毒应急响应]] 的主机侧一致。基线项的整体清单参考 [[Windows 与 Linux 基线检查]]。

## 下线的顺序，以及删不干净的位置

处置按「冻结 → 取证 → 删容器 → 删镜像 → 清宿主残留」推进：

1. `docker pause <容器ID>`，导出 `docker inspect` 与层目录。
2. `docker rm -f <容器ID>` 删除容器；`docker rmi <镜像名>` 删除镜像。镜像仍被容器引用时会报 `image is being used by running container`，必须先删容器。
3. 宿主残留单独清：`-v` 挂载的卷不会被 `docker rm -f` 删除，需 `docker volume rm`；`docker rmi` 之后仍留 `<none>:<none>` 中间层，要 `docker image prune -a` 才清得掉；还要查宿主 `crontab`、`/etc/docker/daemon.json`、`/var/lib/docker` 下的异常目录。
4. 换可信镜像重建，重建前核对 `DIGEST`，把镜像固定到摘要而不是 `tag`。

镜像被替换说明仓库凭据或 CI 流水线已经泄漏，这一步在运行侧清不干净，必须回到构建环节，和 [[权限维持排查与清理]] 的收尾要求一致。

## 几个容易走偏的判断

- 用 `docker kill` 代替 `pause`，证据和内存现场一起没了。
- 先 `docker exec` 进去翻文件，反而改了时间戳、写进可写层，exec 应放到拷层之后。
- 只看 `docker ps`（运行中），漏掉 `docker ps -a` 里已退出但带 `--restart=always` 的容器。
- 只删本地镜像不改仓库与构建，下次 `pull` 拉回来还是脏的。

来源：第 219 天讲义。相关：[[Docker 逃逸]]、[[挖矿病毒应急响应]]、[[Windows 与 Linux 基线检查]]、[[权限维持排查与清理]]

[[安全|返回安全]]

![[安全概念索引#日志与事件分析|专题导航]]
