---
tags: [安全, 内网, 待核对]
---

# PAM 与 OpenSSH 后门

PAM 与 OpenSSH 后门是 Linux 上的一类权限维持手法：不装独立远控、不动内核，而是替换认证链里核对口令的那段程序（`sshd` 或 `pam_unix.so`），或在登录方式上留一条长期入口，用来记录明文口令或万能登录。

## 认证链上只有两处可以动手

一次 SSH 登录的验证路径是固定的：`sshd` 收到凭据后，按服务名读 `/etc/pam.d/sshd`，逐行执行其中的模块，最后由 `/lib64/security/pam_unix.so` 去比对 `/etc/shadow` 里的口令散列。PAM 配置每行由 type（`auth`、`account`、`password`、`session`）与 control（`required`、`sufficient`、`optional`）两部分约束，模块本身是动态库，`libpam` 只在需要时加载。

所以落点只有两个：换掉 `sshd` 本体，或换掉它调用的 `.so`。前者只影响 SSH 一个服务，后者被 `ssh`、`login`、`su`、`vsftpd`、`sudo` 共用——改一次，所有走 PAM 的入口都带着后门。这与 Windows 上往认证模块塞万能口令的 [[SSP 注入与 Skeleton Key]] 是同一思路，区别只在被改的是 `lsass` 里的认证逻辑还是 PAM 的 `.so`。

## 换 sshd：给 OpenSSH 源码打补丁再原地编译

手段是取与目标版本相近的 `openssh` 源码，打上第三方补丁后按原前缀编译安装，覆盖系统二进制。依赖分两类：编译链 `gcc`、`gcc-c++`、`make`，以及 `openssl-devel`、`pam-devel`、`zlib-devel`，缺哪一项 `./configure` 都会在对应特性上失败退出。

补丁 `sshbd5.9p1.diff` 打到源码根目录后，真正改动的只有 `includes.h` 里的三个宏：

- `ILOG`：别人用 SSH 登入本机时，口令被追加到这个路径，教材的例子放在 `/tmp` 下；
- `OLOG`：本机用 SSH 登出到其他主机时，把目标与口令一并记下；
- `SECRETPW`：万能口令，与真实口令无关，输入它即通过验证。

编译参数的关键在三个前缀——`--prefix=/usr` 让 `sshd` 落回系统默认位置，`--sysconfdir=/etc/ssh` 让它继续读原有的 `sshd_config`，`--with-pam` 与 `--with-kerberos5` 打开对应支持；`make install` 后 `service sshd restart` 生效。好处是行为与原版几乎一致，`sshd -V` 一类版本输出都不一定露馅；坏处是原二进制被覆盖，系统包一升级就还原，且明文口令躺在 `/tmp`，重启清空、也容易被排查看见，所以教材把「把口令发到外网」列为拓展玩法。

## 换 pam_unix.so：一个文件，但版本必须对上

PAM 源码要按目标机版本取。`rpm -qa | grep pam` 读出已装版本，去 linux-pam 的发布页下同版本源码——`pam_unix.so` 与 `libpam` 之间是内部接口，跨版本替换常见结果是登录直接报 `PAM_SYSTEM_ERR`，甚至段错误，等于把自己锁在门外。编译前先 `setenforce 0` 关掉 SELinux，否则新模块加载会被拒绝；`gcc`、`flex`、`flex-devel` 是编译依赖。

改动集中在 `modules/pam_unix/pam_unix_auth.c`：在 `_unix_verify_password` 返回之后插一段判断，口令等于预设值就直接 `return PAM_SUCCESS`，跳过真实校验；再在 `retval == PAM_SUCCESS` 分支里用 `fopen` 打开日志、以 `fprintf(fp, "%s : %s\n", name, p)` 把账号与明文口令（`name`、`p`）追加进去。

只要 `./configure && make`，不必 `make install`：产物在 `modules/pam_unix/.libs/pam_unix.so`，单文件拷进 `/lib64/security/` 覆盖即生效，因为模块是运行时加载的。覆盖前必须把原文件 `cp` 到 `/tmp/pam_unix.so.bak`，覆盖后先另开一个会话验证 `su` 与 `ssh` 都还能登，再关掉手里这个——这是这类操作唯一的安全绳。

## 软链接配 pam_rootok：不落文件，任意口令可登

`su` 的 PAM 策略里，`pam_rootok.so` 被放在 `sufficient` 行，含义是「调用者 euid 为 0 即通过，不再往下验」。而 `sshd` 取 PAM 服务名用的是自身程序名：把 `/usr/sbin/sshd` 软链接到一个名为 `su` 的路径，再用这个路径启动一个独立实例（`-oPort=<端口>` 换端口），它就会按 `/etc/pam.d/su` 的政策认证；认证阶段的 `sshd` 本身就是 root，`pam_rootok` 直接判过，于是任意口令都能登进去。

结构示意：`ln -sf /usr/sbin/sshd /tmp/<名字>` 后 `/tmp/<名字> -oPort=<端口>`，客户端 `ssh <用户>@<靶机> -p <端口>`。前提有三条：`/etc/ssh/sshd_config` 里 `UsePAM` 为 `yes`（用 `grep UsePAM` 确认）、`su` 的 PAM 文件没被改过、防火墙放行新端口。它不改任何文件，进程一停入口就没了，适合临时过渡而不是长期驻留。

## 公钥与 UID 0 账号：不碰二进制的两条常驻入口

公钥走的是正常机制：`PubkeyAuthentication yes` 打开密钥认证，`AuthorizedKeysFile .ssh/authorized_keys` 指定公钥文件（旧讲义还写 `RSAAuthentication yes`，该项在 7.4 之后已从 OpenSSH 移除，实际只认前者）。本地 `ssh-keygen -t rsa` 生成 `id_rsa` 与 `id_rsa.pub`，把公钥内容并入 `/root/.ssh/authorized_keys`，该文件置 600、`.ssh` 置 700，否则 `sshd` 会以权限过宽为由拒绝加载。`AuthorizedKeysFile` 是相对家目录的路径，挪位置或写错规则都会失效。默认配置里的 `PermitRootLogin prohibit-password` 只禁口令、放行密钥，反倒正好配合这条后门；口令与私钥在横向中的用法见 [[Linux 横向]]。

后门账号靠 UID 做文章：`useradd` 的 `-o` 允许 UID 重复，`-u 0 -g root -G root` 让新账号与 root 同 UID 同组，`-s /bin/bash`、`-d` 指定 shell 与家目录，`-p` 接 `openssl passwd -1 -salt <盐> <口令>` 生成的 `$1$` 密文。也可以直接往 `/etc/passwd` 追加一行，第三、第四字段都写 0，再用 `passwd` 补口令（否则 shadow 里的 `x` 会把口令比对挡回去）。这类账号 `id` 直接回 `uid=0(root)`，`whoami` 却是另一个名字。

## 五种入口的落点与痕迹对照

| 手法 | 落点 | 依赖 | 持久性 | 主要痕迹 |
| --- | --- | --- | --- | --- |
| 替换 `sshd` | `/usr/sbin/sshd` | 编译环境、PAM/SSL 依赖 | 重启仍在，升级失效 | 包校验、二进制里的日志路径 |
| 替换 `pam_unix.so` | `/lib64/security/` | 版本严格对齐、SELinux 关闭 | 重启仍在，影响所有 PAM 服务 | 包校验、文件修改时间 |
| 软链接 | 无文件改动 | `UsePAM yes` 加 `pam_rootok` sufficient | 随进程消失 | 进程路径与监听端口 |
| 公钥 | `authorized_keys` | 无 | 长期 | 文件内容与新增条目 |
| UID 0 账号 | `/etc/passwd` | 无 | 长期 | 重复的 UID 0 |

## 动手先备份，排查就对包校验

几个反复踩到的点：替换任何组件前先备份，并留一个已登录会话当验证通道；`sshd` 改配置后用 `sshd -t` 校语法，重启前确认还能登；PAM 版本与模块目录（`/lib/security` 与 `/lib64/security` 的 32/64 位差异）都要和目标一致；SELinux 不关，PAM 替换会在认证时被拒。

排查侧先做完整性比对：`rpm -V openssh-server`、`rpm -V pam` 报出 `sshd` 或 `pam_unix.so` 校验和不符，基本就锁定；再用 `rpm -qf` 认文件归属、`strings` 在二进制里搜 `/tmp` 一类日志路径、`ss` 找监听在非常规端口且可执行路径不在 `/usr/sbin` 的 `sshd`，最后看 `/root/.ssh/authorized_keys` 与 UID 为 0 的账号清单。Linux 上另一条并用的维持面是计划任务与 rootkit，见 [[Cron 与 Rootkit 后门]]；完整处置流程见 [[权限维持排查与清理]] 与 [[Rootkit 后门分析清除]]。

来源：第 194 天讲义。相关：[[Linux 横向]]、[[Rootkit 后门分析清除]]、[[权限维持排查与清理]]、[[Cron 与 Rootkit 后门]]

[[安全|返回安全]]

![[安全概念索引#终端行为与证据|专题导航]]
