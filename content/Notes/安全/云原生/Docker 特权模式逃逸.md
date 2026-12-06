---
tags: [安全, 云原生, 待核对]
---

# Docker 特权模式逃逸

Docker 特权模式逃逸指容器以 `--privileged` 启动、或挂着宿主机 `docker.sock`、`/proc` 等危险配置运行时，攻击者凭容器内执行权限把这些放开的接口接回宿主磁盘、守护进程或进程文件系统，读到宿主文件并跳出 namespace——属 [[Docker 逃逸]] 中由不安全启动与危险配置造成的一类，是拿到权限之后的后渗透动作。

## 逃逸必须排在拿到容器权限之后

容器是宿主机上被 namespace 与 cgroup 隔离出的空间，不逃出去就只能影响容器内部，宿主目录看不到，也谈不上横向。入口仍是应用漏洞、[文件上传](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)、RCE，先有容器内 shell 才谈逃逸；镜像自带的后门投毒、组件不更新、弱口令用常规渗透就能打，与打普通主机无异。

方向有四个：特权模式启动、危险挂载、[Docker](https://docs.docker.com/get-started/) 自身版本漏洞、宿主机系统漏洞；本质只两类——权限给多了（不安全启动、危险配置）与真正的漏洞，本篇只覆盖前两类。

## 判断是否在容器内：有权限看 /.dockerenv，无权限看 docker-proxy

按可靠性排序：根目录下是否有 `/.dockerenv` 最直接；`cat /proc/1/cgroup` 返回中带 docker 或 k8s 关键字，权限不足时读不到、输出为空，是权限问题而非方法失效；`fdisk -l` 一类磁盘信息在容器内通常无块设备输出，教材自评不够可靠。

无权限时没有可靠办法：主要看端口扫描信息里端口后是否跟着 `docker-proxy` 这类关键字；辅助看应用表现，镜像组件长期不更新，界面与版本会与官方新版有差异，但要熟悉该系统。查不到特征也不能反证不是容器，先打进去再看。

## 特权模式：从 CapEff 全 f 到挂载 /dev/vda1

成因很直接：加了 `--privileged=true`，或图省事用 sudo 起 Docker，容器就拿到接近宿主 root 的整套 [[Linux Capabilities 与 LD_Preload]] 里的 capability——不是多给一个，而是全给。

判定看 `/proc/self/status` 的 `CapEff` 能力位掩码：全 `f`（形如 `0000003fffffffff`）即特权，非特权是另一串更小的值。低权限 webshell 读它返回 `00` 只说明读不到，不能据此判定镜像不是特权启动，需进镜像内部复核。

逃逸三步：`fdisk -l` 找宿主块设备（`/dev/sda`、`/dev/vda1`，随虚拟化平台不同），建目录作挂载点并把设备 `mount` 上去，进挂载点看 `root`；挂载点下 `root` 是宿主内容而容器自身 `/root` 仍空，即已读到宿主文件系统。往后写公钥、塞计划任务属权限维持。

## 挂载 docker.sock：在容器里再造一个挂载宿主根的容器

`/var/run/docker.sock` 是守护进程的通讯接口，可查询也可下命令，管理员为方便会挂进来：`-v /var/run/docker.sock:/var/run/docker.sock`；摸到它等于拿到宿主 Docker 的控制权。判定看文件在不在——`ls -lah /var/run/docker.sock`；挂 sock 的容器一般不是特权模式，特权容器里也找不到 sock。

利用是套娃：容器里先备 docker 客户端（镜像通常不带，需 `apt-get update`、装 `curl`，再用官方脚本安装或上传离线包），然后 `docker run` 一个新容器，加 `-v /:/host` 把宿主根挂到 `/host`，最后 `chroot /host` 把根切到宿主机。代价是装一整套 docker，但官方站点一般不在拦截名单里。

## 挂载 procfs：借 core_pattern 让宿主内核执行指定程序

`/proc` 是伪文件系统，反映进程与内核状态，挂进容器（`-v /proc:/proc`，或只挂 `/proc/sys/kernel/core_pattern` 单文件）等于连带写权限一起交出去。判定用 `find / -name core_pattern`，再用 `cat /proc/mounts | grep docker` 看出挂载来源、推出它在宿主上的绝对路径——取 overlay2 的 `merged` 层，别带 `work` 层。

原理：`core_pattern` 第一段以 `|` 开头时核心转储不落盘，而是管道交给后面指定的程序，由宿主内核以高权限执行；把它改成宿主路径下我们能控制的程序，再制造一次 core dump，程序即以宿主权限运行。

操作要点：在 `/tmp` 写反弹脚本，文件名取隐藏形态（如 `.x.py`），内容只需三件事——连 `<靶机>` 指定端口、把 socket 复制到标准输入输出错误、用 `pty.spawn` 起交互 shell；再写一个必然崩溃的 C 程序（解引用空指针）并 `gcc` 编译；随后把 `core_pattern` 改成脚本在宿主上的路径，执行该程序，本地 `nc -lvvp <端口>` 接收。

坑：写文件用 `cat > 文件 << EOF` heredoc，别用 vim；python 靠缩进，echo 容易把空格写错。`gcc` 前先 `cd` 到文件所在目录，否则报「没有那个文件或目录」；改 `core_pattern` 报 No such file or directory，多半是路径多写了一层 `/proc`。

## 入口权限高低决定哪条路能走通

三条路的触发配置分别是 `--privileged=true`、`-v /var/run/docker.sock:...`、`-v /proc:/proc`。差别在权限高低：Java/JSP 站点的 webshell 往往是系统权限（root），前两条一步做完；PHP 站点（DVWA 一类）拿到的是 `www-data`，`mount` 直接失败、`/root` 也读不到。此时要么先提权，要么改走 [[容器逃逸内核漏洞与 CDK]] 那类不依赖容器配置的漏洞路径——限制更少、低权限也能直接跑 exp，教材认为常是权限不够时的首选。判定顺序即：先确认在容器里，再看配置，最后看权限够不够。

来源：第 95 天讲义；第 95 天视频笔记。

## 关联

- **上位** [[Docker 逃逸]]：那边按启动方式把逃逸分成特权模式、危险挂载、组件与内核漏洞三条路，本篇只展开前两条中的 `--privileged` 与 `docker.sock` 挂载。
- **对比** [[容器逃逸内核漏洞与 CDK]]：`www-data` 下 `mount` 直接失败，先提权或改走那边：后者不依赖启动参数，核 runc/containerd 版本区间与宿主内核 CVE，低权限也能跑 CDK 的 exp。
- **易混** [[Linux Capabilities 与 LD_Preload]]：两个词都叫 capability 但讲的是两套授权：本篇看 `CapEff` 掩码是否全 `f` 判容器特权，那边用 `getcap -r /` 找带 `cap_setuid` 的单文件，再借它改 UID 提权。
- **对比** [[Docker 容器应急分析]]：攻防两侧看同一组配置：本篇三种触发条件正是那边 `docker inspect` 里要核的 `--privileged`、`-v /var/run/docker.sock`，隔离复现时还刻意不加。

[[安全|返回安全]]

![[安全概念索引#容器与云资源|专题导航]]
