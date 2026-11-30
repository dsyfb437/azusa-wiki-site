---
tags: [安全, 内网, 待核对]
---

# Docker 逃逸

[Docker](https://docs.docker.com/get-started/) 逃逸指在容器内拿到执行权限后，借容器的不安全配置或自身漏洞把权限落到宿主机，使一个只能影响容器内部的 shell 变成 Linux 主机权限，并常作为进入内网的跳板。

## 逃逸的目标是宿主机，不是容器

容器是宿主机上被 namespace 隔离出的一块空间，改文件、起进程都在隔离层内部，宿主目录与网卡在外。所以它是「拿到 shell 之后」的动作，前置仍是 Web 打点——常见形态是由 docker-compose 起一套含组件漏洞的环境（如 Shiro 的 CVE-2016-4437 [反[序列化](https://docs.oracle.com/javase/tutorial/jndi/objects/serial.html)](https://cheatsheetseries.owasp.org/cheatsheets/Deserialization_Cheat_Sheet.html)），先经 Web 入口进入容器，再谈出容器。

值得逃的另一原因是网络位置：宿主常同时挂业务网段与另一张网卡，容器里只见容器网络，逃出来才拿到通往内网的第二个出口，之后才谈得上 [[Linux 横向]]。

边界要说清：逃逸不等于提权。逃出容器拿到的可以是宿主 root，也可能只是宿主上的普通用户；反过来，容器内是 root 也不代表宿主 root，两者是两套权限。低权限（PHP 站的 `www-data`）连 `mount` 都执行不了，得先提权或改走带提权的漏洞路径。

## 三条路按容器启动方式分，再看权限够不够

- **特权模式**：`--privileged=true`，或管理员图省事用 sudo 起 Docker，容器拿到接近宿主 root 的整套 capability，最直接的一条。详见 [[Docker 特权模式逃逸]]。
- **危险挂载**：`docker.sock`、`/proc` 被 `-v` 挂进容器，等于把宿主守护进程或内核接口交出去，同见 [[Docker 特权模式逃逸]]。
- **组件与内核漏洞**：runc、containerd 版本旧，或宿主内核有洞，不依赖启动参数，但要核版本区间、要能编译。见 [[容器逃逸内核漏洞与 CDK]]。

前两条不挑版本，换个靶机照样成立，所以判断时优先核。

## 判断在不在容器里：能读 cgroup 就读，读不到看特征

`cat /proc/1/cgroup` 是最常用的判据：1 号进程落在 docker 的 cgroup 下即说明在容器里，讲义习惯接 `grep -qi docker && echo "Is Docker" || echo "Not Docker"` 把结果压成一句话。辅助可看根目录有没有 `/.dockerenv`，或 `fdisk -l` 是否只有自身 overlay、没有真实块设备。

读不到不等于不在容器：低权限 shell 读 `/proc/1/cgroup` 会返回空或报错，那只是权限问题。此时看外部信息——端口扫描里端口后跟着 `docker-proxy` 这类关键字；仍无特征也不能反证，先打进去再看。

## 特权判定看 CapEff，别只看有没有 root

`cat /proc/self/status | grep CapEff` 取能力位掩码：全 `f`（形如 `0000003fffffffff`）表示特权容器，近似等于宿主 root；非特权是一串明显更小的值。读到全零同样要怀疑是读不到，而不是真的没有。

判定的落点是「能不能碰块设备」，所以 `CapEff`、`ls /dev`、`fdisk -l` 要一起看：位掩码像特权却看不到 `/dev/sda`，多半是设备没映射或判断有误。

## 挂宿主磁盘：讲义里最短的一条逃逸链

确认特权与块设备后，逃逸就是三步：`fdisk -l` 记下宿主磁盘设备名（`/dev/sda`、`/dev/sdb`，虚拟化平台不同也可能是 `vda`，分区号以输出为准）；容器内 `mkdir /test` 建挂载点，把设备 `mount` 上去，如 `mount /dev/sda3 /test`；最后 `cd /test && ls`，出现 `root`、`etc`、`home` 这套完整目录、且 `/test/root` 有内容，即挂到的是宿主文件系统——容器自身的 `/root` 仍是空的，这个对比就是判据。

挂不上的排查看 `mount` 报错：`permission denied` 是权限或能力不够，`wrong fs type` 是设备名、分区号不对；挂上后目录残缺说明挂错分区，按 `fdisk -l` 换一个再试。挂载是运行时状态，容器重建后要重做。

## 挂上之后：先取凭据，再留门与上线

拿到宿主文件系统别急着反弹，先取能换权限的东西：`/test/etc/shadow` 可读就拿去离线破解；宿主 root 目录下的应用配置、启动脚本里常有明文口令与密钥。

讲义选的是公钥留门：容器内 `ssh-keygen` 生成一对密钥，把公钥内容追加到 `/test/root/.ssh/authorized_keys`，再从攻击机直接 ssh 宿主 root。两处细节必须对：`/test/root/.ssh` 权限 700、`authorized_keys` 600 且属主 root，否则 sshd 严格模式会拒绝使用；宿主 22 端口是否对攻击机可达要先确认。

计划任务是等价做法：往 `/test/etc/cron.d/` 或 `/test/var/spool/cron/` 落一条周期任务，注意宿主 cron 会检查文件属主与权限。要长控就在宿主上跑 ELF 后门：`msfvenom` 用 `linux/x64/meterpreter/reverse_tcp` 载荷、`-f elf` 输出、`LHOST` 填 `<靶机>` 可达的地址、`LPORT` 指定监听端口，再由计划任务或 ssh 登陆后执行，转成 C2 会话。维持细节见 [[Cron 与 Rootkit 后门]]，回连思路见 [[反弹Shell与正反向连接]]。

## 判断顺序与常见卡点

按「是否在容器里 → 启动配置是否放开 → 容器内权限够不够 → 落点选公钥还是计划任务 → 宿主网络是否可达」的顺序走。

卡点集中在三处：没确认设备名就盲试 `mount`；密钥写进去但目录权限不对，ssh 仍要密码；逃逸成功后只顾回连，忘了先 `ip a` 看一眼宿主新网段——那往往才是这次逃逸真正的收益。

来源：第 199 天讲义；无对应视频笔记。相关：[[Docker 特权模式逃逸]]、[[容器逃逸内核漏洞与 CDK]]、[[Linux 横向]]、[[Cron 与 Rootkit 后门]]

[[安全|返回安全]]
