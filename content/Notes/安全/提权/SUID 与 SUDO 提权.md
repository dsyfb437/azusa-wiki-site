---
tags: [安全, 提权, 待核对]
---

# SUID 与 SUDO 提权

SUID 与 SUDO [提权](https://attack.mitre.org/tactics/TA0004/)，是利用「文件带 SUID 位」或「sudoers 给命令开免密」这两类便利配置拿 root 的[[权限提升与权限转移|提权]]方式；两者成因同源，区别在入口点与配置载体，此外 sudo 自身还有版本漏洞。

## 一个改文件权限位，一个改命令的执行身份

SUID（Set owner User ID up on execution）是文件上的特殊权限位。程序正常运行时继承调用者身份，加了 SUID 后改为继承文件属主的 UID/GID——属主是 root，任何用户执行它，进程就带着 root 身份跑。`ls -l` 里属主执行位显示为 `s`（如 `rwsr-xr-x`），`chmod u+s` 即加它。资料里写成 GUID/GID 的那一位指 group，是同一套机制。

SUDO 不是权限位，而是指令加配置：root 通过 `/etc/sudoers` 把只有超级用户能执行的命令授权给普通用户，效果类似 Windows 的「以管理员身份运行」。调用默认要输当前用户密码，配置里写 `NOPASSWD` 则免密。

## 入口点先分清：SUID 能打 www-data，SUDO 必须普通用户

按 [[权限提升与权限转移]] 的口径确认当前处在哪一层，再决定走哪条路：

| 维度 | SUID | SUDO |
| --- | --- | --- |
| 载体 | 文件权限位 | `/etc/sudoers` 授权行 |
| 判定 | `find / -perm -u=s -type f 2>/dev/null` | `sudo -l` |
| 入口 | Web 权限与普通用户均可 | 必须在 sudoers 里的用户 |

www-data 下 `sudo -l` 报错、`cat /etc/sudoers` 被拒是常态：该账户不在 sudoers 里，继续在 Web 权限上试 SUDO 就是白费。要先落一个普通用户，来源如应用部署自带的运行账户、备份文件里的另一套站点凭据、托管平台「更新」钩子写一条反弹，再回来做 SUDO。

## 用 -perm 把带 s 位的文件筛出来

- 手工：`find / -perm -u=s -type f 2>/dev/null` 筛 SUID，组位对应 `-perm -g=s`；逐条看属主是否 root、程序能否利用。
- 脚本：LinEnum、PEASS-ng（linpeas）、linux-smart-enumeration 会把 SUID、SUDO、内核版本、可疑 cron 一起列出，内核方向见 [[Linux 内核溢出提权]]；讲义另用自备的 `1.sh`（综合）与 `2.sh`（简洁）检测，上传到可写目录后 `chmod +x`。
- 参考站点：按命令名查写法，页面会标该条适用于 SUID 还是 SUDO。

脚本只给候选，带颜色的行是「可能有问题」的项；输出太长容易翻乱，仍要手工复核。

## 能不能利用，取决于程序能不能把命令代出来

有 SUID 不等于能提权。`ping`、`su` 同样带 s 位，但参数里没有能塞进命令的位置。能用的都自带执行外部命令或代码的能力：

- `find` 的 `-exec` 可再执行程序（`find <任意文件> -exec /bin/sh` 只是结构示意，终止符要按写法补，第一次 `id` 不变多错在这里）；
- `python` 带 SUID 时 `python -c` 能跑任意代码；
- `awk` 可在 `BEGIN` 段用 `system()` 拉起 `/bin/sh`；
- `cp`、`tar` 借参数写文件或解包覆盖，思路相同。

判据一句话：被赋权的程序能不能把要执行的命令或代码「释放」出来。第三方程序同样成立——`mawk`、`python 2.7` 都挂 SUID，选 python 即可。写法不唯一，只标 SUDO 的条目不适用于 SUID。

## root 身份是继承来的，不是拿到了密码

成功后 `id`、`whoami` 是 root，能直接读 `/root` 下的 flag。退出重连执行 `su root` 仍被拒，说明 root 来自程序继承的权限，密码并未到手。写报告、判断影响面时这个区别要讲清。

## sudoers 的 NOPASSWD 决定 SUDO 打法

`sudo -l` 先看被允许的命令与是否免密。典型宽松配置：`<用户> ALL=(ALL) NOPASSWD: /usr/bin/awk`。配了这行，用户直接执行 `awk` 即是 root，不必再套 `sudo`；照站点多套一层反而没反应、`id` 不变，这是最常见的坑。

`sudo -u#-1 <命令>`（CVE-2019-14287）利用 sudo 对 `#-1` 这类非法 UID 的解析缺陷绕过 Runas 限制，让命令以 root 执行；但只在该用户本就被允许执行该命令时成立，定位是「绕过」，要和提权漏洞分开记。

## sudo 版本漏洞：CVE-2021-3156

受影响版本为 1.8.2 至 1.8.31p2、1.9.0 至 1.9.5p1。先 `sudo --version` 核对，再用 `sudoedit -s /` 判定：报错即有洞，不报错说明已修补，最好找一台干净机器做对照。

利用走公开 EXP：上传到可写目录，`make` 编译，`chmod +x` 后运行，按提示选对应版本编号（0/1/2）。此前 `sudo -l` 里那条免密命令按站点写法执行报 `no TTY`，先建伪终端也不行——已不在配置层面。教材判断：2019 年那个只用于绕过，2021 年这个才提权。

## 管理员为什么会这么配，以及怎么收口

成因都是「让命令不受权限限制、少输密码」：普通用户跑 `find` 时进不去的目录不报错、结果不全，索性加 SUID；嫌每次输密码，就配 NOPASSWD。便利与风险一体。

收口：改用 `/etc/sudoers.d/` 分文件细粒度授权；只放行具体命令与参数，别把 `find`、`awk`、`vi`、`less`、`python`、`perl` 这类能起 shell 的程序整只授权；定期扫 SUID 清单、复核 `sudo -l`，跟住 sudo 版本与补丁。

来源：第 139 天讲义；第 146 天视频笔记。相关：[[Linux 内核溢出提权]]、[[PATH、NFS 与 Cron 提权]]、[[Linux Capabilities 与 LD_Preload]]、[[权限提升与权限转移]]

[[安全|返回安全]]

![[安全概念索引#运行身份与最小权限|专题导航]]
