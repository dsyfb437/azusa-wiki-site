---
tags: [安全, 内网, 待核对]
---

# Cron 与 Rootkit 后门

Cron 与 Rootkit 后门是 Linux 主机拿到 root 后维持访问的四类手法：定时任务周期拉起回连，alias 劫持交互命令，strace 窃取 SSH 明文，Rootkit 以内核模块负责隐藏。

## 四条路径的触发层不同，共同点是复用系统组件

- Cron 由 crond 到点 fork 执行，载体是配置文件里的一行文字；alias 由交互式 bash 在命令展开阶段触发，载体是 shell 的 rc 文件；strace 依附在 sshd 进程上被动记录，载体只是多出来的一个调试进程；Rootkit 加载进内核，在内核函数层决定「什么可见」。
- 留存形态决定了重启后的命运：前两者是磁盘上的几行配置，重启仍在；strace 只活在进程树里，sshd 一重启就丢失；Rootkit 是 `.ko` 模块，写进开机加载后重启依旧。
- 四者都以 root（或等价的 `CAP_SYS_PTRACE`、可加载模块权限）为前提，解决的是「进来之后怎么留下」，不是入口。
- 同一批 Linux 维持手段里还有改 PAM 认证逻辑、替换 OpenSSH 编译产物的做法，属 [[PAM 与 OpenSSH 后门]]，这里不展开。

## Cron 后门：往 /etc/crontab 里加一行就够

系统级 crontab 与用户级的分界是这道后门的关键。`/etc/crontab` 与 `/etc/cron.d/` 下的文件比用户 crontab 多一个用户字段，格式为「分 时 日 月 周 用户 命令」，写进去即以该用户身份执行；用户级则是 `crontab -e` 落到 `/var/spool/cron/<用户>`，没有用户字段。

教材的演示分两步：先把回连脚本放到 `/etc` 下一个点开头的隐藏文件名，`chmod +x` 赋执行权；脚本只有一行，用 bash 内置的 `/dev/tcp` 伪设备把交互式 shell 的标准输入、输出与错误一并重定向到 `<靶机>` 的监听端口。再在 `/etc/crontab` 末尾补一条 `*/1 * * * * root /etc/<隐藏脚本>`，每分钟拉起一次。

判断与限制：

- `crontab -l` 看不到它，查的是当前用户的 spool；要看 `cat /etc/crontab`，或翻 `/etc/cron.d/` 目录。
- `ps` 里没有常驻进程，cron 只在到点那一瞬间 fork 出脚本，回连断了下一分钟自动补。
- 执行痕迹落在 `/var/log/cron`（发行版不同也可能进 syslog），排查先看这里有没有可疑的周期条目。
- 代价是最短周期一分钟，交互体验差，且回连规律性强、流量节奏固定，反而容易被[[Windows 与 Linux 基线检查|基线]]告警挑出来。

## Alias 后门：把回连藏进命令展开

alias 本是给命令起别名，`alias ls='ls -al'` 定义、`unalias ls` 删除，交互式 shell 解析命令时先把别名替换成它的值。后门利用的正是这一步：别名值不写单纯命令，而写成「定义一个函数并立即调用」，函数体里先执行原来的 `ls`，再顺手拉起回连——用户敲 `ls` 看到正常目录，动作已经发生。

隐蔽性靠三件事：

- 覆盖 `alias` 与 `unalias` 两个内建命令，让 `alias` 输出里过滤掉真身、`unalias` 对这几个名字报 not found，自查时看不出异常。
- 回连逻辑不写明文：讲义里的升级版把它 base64 编码后交给 `python3 -c` 的 `exec` 解码执行，或换成 `os.fork` 加 socket 的短脚本，绕过肉眼与简单字符串匹配。
- 持久化：定义写到 `/etc/upload` 之类的普通文件，再在 `~/.bashrc` 里加一句 `if [ -f /etc/upload ]; then . /etc/upload; fi`，每次开 shell 自动加载，重启依旧生效；放在 `/etc/profile.d/` 下的 `.sh` 效果相近。

触发面就是它的边界：别名只在交互式 shell 展开（`expand_aliases` 默认关闭），且只对被劫持的那几个命令生效；cron、`scp`、非交互登录都不读 `.bashrc`，所以它抓不到自动化任务。反过来，正因为只在人手工操作时响，流量稀少，不容易撞上流量告警。

## Strace 后门：把 sshd 当成键盘记录器

strace 是动态跟踪系统调用的工具，能看到进程每一次 `read`、`write` 的内容。把它挂到 sshd 主进程上，等于在 SSH 服务端装了一个键盘记录：

- 取 PID：`ps aux | grep "sshd -D"`，`-D` 是前台不脱离终端的监听进程，这个 PID 才是要挂的目标。
- 命令形态是 `strace -f -F -p <sshd PID> -t -e trace=read,write -s 32 2> /tmp/.sshd.log`：`-f` 跟子进程，`-F` 跟 vfork（strace 后续版本已并入 `-f`），`-t` 打时间戳，`-e trace=` 只留读写两类系统调用，`-s` 限制每次打印的字符串长度，`2>` 把跟踪结果写进文件。
- `-s 32` 抓的是口令这一级别的短串，口令会以 `"…\0\0\0."` 的形态残留在 read 缓冲区里，用 grep 按这个形态提取；`-s 4096` 才够抓完整的、含 `PRIVATE KEY` 的私钥块，配合 `grep 'PRIVATE KEY'` 直接拿到主机密钥。
- 日志同样放在 `/tmp` 下用点开头命名，跟踪进程本身用 `( … &)` 放进子 shell 后台，当前会话断开也不受影响。

三条硬限制：附加要求 root 且目标进程允许被 ptrace，遇到 Yama `ptrace_scope` 或容器 seccomp 就挂不上；sshd 重启后跟踪丢失，必须重挂；日志按秒增长，磁盘与 inode 的异常变化是它最明显的破绽。

## Rootkit：Reptile 让进程、文件、连接一起消失

strace 是「看得见但没人看」，Rootkit 更进一步，直接篡改「能看见什么」。教材用的是 LKM 型开源 Rootkit Reptile 2.0：编译成内核模块加载，通过 hook 内核函数决定哪些对象对用户态可见。

它声称的能力清单是：给非特权用户 root 权限、隐藏文件与目录、隐藏进程、隐藏 TCP/UDP 连接、开机自启、篡改文件内容、混淆自身，以及用 ICMP/TCP/UDP 端口敲门（发送 magic packet）触发回连的 reptile shell。

装之前先对齐内核：模块必须用与 `uname -r` 完全一致的头文件编译，CentOS 上装 `kernel-devel-$(uname -r)` 的 rpm，Ubuntu 上装 `linux-headers-$(uname -r)`，再执行 `./setup.sh install`，按交互提示依次填入 token、后门密码、回连地址与端口。日常控制走 `reptile_cmd`：

- `reptile_cmd hide <PID>` 与 `show <PID>`：先 `nohup ping <地址> &` 造一个显眼进程，`ps` 看得到，hide 之后 `ps -ef | grep` 就空了。
- `reptile_cmd tcp <靶机> <端口> hide` 与 `tcp show`：`netstat -anpt` 里的那条连接随之消失；UDP 用 `reptile_cmd udp hide`。
- 文件名里含 `reptile` 字符串的目录与文件被自动隐藏，`ls` 看不到、`cd` 进不去——这既是隐藏规则，也是排查时值得反查的特征。
- 配合 [[C2 远控维持]]：把生成的 elf 载荷放进被隐藏的目录，`msfvenom` 生成时只调整 `lhost`、`lport` 指向 `<靶机>`，handler 起在同一组地址端口上，于是进程、文件、连接三样在 `ps`、`ls`、`netstat` 里同时消失。

它也是这批手法里最重的一种：要 root、要匹配的内核头文件，编译失败或模块与内核版本不合可能直接 panic、且卸不掉；更麻烦的是它会连模块自身一并隐藏，`lsmod`、`/proc/modules` 里都可能看不到，常规巡检抓不到，只能靠内核日志异常、启动项比对这类侧证。清除与取证思路见 [[Rootkit 后门分析清除]]。

## 自动化项目把菜单做齐，特征也就固定了

HackerPermKeeper 把上述 Linux 维持方式打包成脚本：`python check.py` 先检测目标环境满足哪些条件，`python main.py -c 1(2)` 在本地生成对应的维持脚本，`python main.py -m x` 指定要用的模块。教材认为它的价值是省掉逐个手工验证的工夫；代价是生成物与命令形态固定，落地文件、进程名与连接特征都带工具痕迹，遇到会查的防守方反而比手改过的版本更难留。

## 选型与排查入口对照

| 手法 | 落脚点 | 触发条件 | 重启后 | 排查入口 |
|---|---|---|---|---|
| Cron | `/etc/crontab`、`/etc/cron.d/`、`/var/spool/cron/` | crond 到点执行 | 仍在 | `cat /etc/crontab`、`/var/log/cron` |
| Alias | `~/.bashrc`、`/etc/profile.d/`、`/etc/upload` | 交互式 shell 执行被劫持命令 | 仍在 | `alias`、`type <命令>`、比对 rc 文件 |
| Strace | sshd 旁的 strace 子进程 | 有 SSH 登录发生 | 失效，需重挂 | `ps` 找 strace、`/proc/<PID>/fd` |
| Rootkit | 内核中的 `.ko` 模块 | 模块加载后持续生效 | 仍在（写入开机加载） | `lsmod`、`dmesg`、内核与模块清单比对 |

共同弱点是都要求 root，也都留在可枚举的位置上：配置文件、进程树、内核模块清单。防守方的做法是先把这三处固化成基线再定期比对，流程见 [[权限维持排查与清理]]；这批手法与 Windows 侧的 [[映像劫持]]、[[自启动与 Logon 脚本后门]] 只是载体不同，思路一致。

来源：第 195 天讲义；本日无视频笔记。相关：[[PAM 与 OpenSSH 后门]]、[[C2 远控维持]]、[[权限维持排查与清理]]、[[Rootkit 后门分析清除]]

[[安全|返回安全]]

![[安全概念索引#终端行为与证据|专题导航]]
