---
tags: [安全, 提权, 待核对]
---

# Linux Capabilities 与 LD_Preload

Linux Capabilities 与 LD_Preload [提权](https://attack.mitre.org/tactics/TA0004/)，是不打内核漏洞、转而滥用系统预发给程序的高危能力（capability）或运行时动态库加载顺序（LD_PRELOAD），把 Web 权限或普通用户换成 root 的两条配置型路径。

## Capability 把 SUID 的「全有」拆成逐项授权

[[SUID 与 SUDO 提权]] 里的 SUID 是给文件一份完整的属主权限，执行时不再受权限限制，粒度是全有或全无。Capability 把内核特权切成一项项能力，单独发给某个可执行文件，文件只多出被点名的那几样本事。

教材的类比是手机 App 安装时逐项申请权限：给网络权限才能联网、给存储权限才能读相册。放到 Linux 上，只带 `cap_net_raw` 的程序当不了 root，而带 `cap_setuid` 的程序已经半只脚进门。

- 设置：`setcap cap_setuid+ep <可执行文件>`，`+ep` 对应 effective 与 permitted 两个集合，两位都置上程序才真正拿到特权；
- 查看单个：`getcap <文件>`；
- 查看全盘：`/sbin/getcap -r / 2>/dev/null`；
- 撤销：`setcap -r <文件>`。

`getcap` 不在普通用户的 PATH 里，直接敲只会得到命令未找到，不是机器上没有能力，换完整路径就有输出——这一步最容易被误判成「无事发生」。

## cap_setuid：能改 UID 就等于能改身份

`cap_setuid` 允许进程修改自己的 UID。普通用户执行一个带这项能力的程序，再让它调 `setuid(0)`（PHP 里是 `posix_setuid(0)`），进程的真实身份就是 root，后续读文件、起 shell 都按 root 算。

验证顺序有讲究：把目标机上现成的解释器复制一份到 `/tmp`，给它设能力，切到普通用户执行。只加能力位不等于加了执行位，漏掉 `chmod +x` 会直接报权限被拒绝，补上后 `id` 才变 root。

## cap_sys_ptrace：借 root 进程的身份

高危能力就那么几个，`cap_setuid` 之外最实用的是 `cap_sys_ptrace`——允许跟踪任意进程。带这项能力的程序可以把代码注进以 root 运行的进程，借它的身份执行，和 [[Windows 令牌窃取与进程注入]] 里借令牌是同一个思路，只是换了 ptrace 这套机制。

靶场链路：Web 入口先落一个普通用户（本例是 [[SSTI 模板注入]] 打出来的），`/sbin/getcap -r /` 扫到某个 `python2.7` 带 `cap_sys_ptrace`，`ps` 列进程并筛出 root 名下的 PID，用这个 python 逐个 PID 跑注入脚本，脚本注入成功后自己监听 5600 端口，`nc` 连上去 `id` 即为 root。

两个坑：注入脚本必须由带能力的那个程序来跑，换别的解释器就没有这项能力；监听端口是注入成功后才开的，先连只会失败，顺序得是「先注入、再看端口」。

## LD_PRELOAD 改的是程序启动时先加载哪个库

LD_PRELOAD 是一个环境变量，作用是让程序在运行前优先加载指定的动态链接库——Linux 的 `.so`，对应 Windows 的 DLL。程序本来加载哪些库是固定的，这个变量让它额外先载入一份，于是同名符号被自己的库顶掉。

它在 Web 侧的老用途是绕 `disable_functions`：`php.ini` 里 `disable_functions`（更老的版本还有 `safe_mode`）一开，PHP 内置的命令执行函数全失效，其中一种绕法就是写个劫持 `execve` 一类系统调用的 `.so`，靠 `putenv()` 配合 `mail()`、`error_log()` 这类会拉起外部进程的函数把它载进去。

## 成立条件写在 /etc/sudoers 的两行里

光有环境变量没用，`sudo` 默认在 `env_reset` 时清掉外来变量。可用的配置是两行：

- `Defaults env_keep += LD_PRELOAD`：把 LD_PRELOAD 列进白名单，让它能穿过 sudo 传给被执行的程序；
- `<用户> ALL=(ALL:ALL) NOPASSWD: <某个程序>`：允许该用户免密以 root 运行该程序。

先用 `sudo -l` 确认这两条真的生效，再谈利用。缺第一行，后面全部走不通。

## 自写 .so 在 main 之前拿到 root

做法是写一个 C 文件，把提权逻辑放在库的初始化函数 `_init()` 里：先 `setuid(0)`、`setgid(0)`，再 `execve` 起一个 shell。用 `gcc -fPIC -shared -o <名字>.so <名字>.c -nostartfiles` 编译，`-nostartfiles` 是为了不让标准启动文件占掉 `_init` 这个入口。

执行时写 `sudo LD_PRELOAD=/tmp/<名字>.so <那个被免密的程序>`。加载发生在目标程序 `main` 之前，此时进程已是 root，`setuid(0)` 只是把真实 UID 也钉成 0。也正因为先于 `main`，程序自身报参数错误、缺子命令都不影响结果——库已经跑完了。

## 和 sudo 提权的边界：要不要程序配合

sudo 提权依赖程序自带一个能执行命令的参数，比如 `find -exec`、`python -c`、`awk` 的 `system()`。教材在演示里把 sudoers 的对象换成一个第三方程序后，这条路立刻失效，执行完 `id` 还是普通用户——教材的说法是不懂二进制逆向，就没法从陌生程序里翻出可用的参数。

LD_PRELOAD 不需要程序配合，只要它被 sudo 拉起并加载了我们的库即可，所以价值正好落在未知的第三方程序上。代价是多一个条件：sudoers 必须放行 LD_PRELOAD。

## 数据库场景：同一套「借高权限进程动手」的判断

MySQL UDF 看着是另一条线，判断方式其实一样：当前身份的权限边界不够，就去借一个权限更高的进程。

前置条件三条：拿到 `root` 及其密码；确认 `version` 与 `plugin_dir`；`secure_file_priv` 没把导出目录限死。流程是本地把 C 源码编译成 `.so`，让目标机远程下载一份到 `/tmp`，连库后建表把文件内容存成 blob，用 `... into dumpfile '<插件目录>/<文件>.so'` 落进插件目录，最后 `create function do_system returns integer soname '<文件>.so'` 绑成可执行系统命令的函数。

最值得记的判断是「为什么不直接把 `.so` 下到插件目录」：Web 权限只写得动 `/tmp` 这类目录，插件目录写不进去；而 MySQL 进程往往以 root 跑，它导得出去。这条路借的是数据库进程的写权限，不是 Web 的上传权限，详见 [[数据库提权]]。

两个翻车点：导出时报「文件太短」，多是上一轮环境残留冲突，快照回滚无效，要重装环境重走；「外联」也容易混——「库不支持外联」指的是它不接受你从外部发起的连接，而让目标机主动去某个地址下载文件属于它自己发起的请求，跟外联不是一回事；两条路分别是在目标机上本机连库、或先进库把外联打开再用本地工具连。

## 判断口径与收口项

- Capability 与 SUID 一样给的是继承来的身份，退出重连 `su root` 仍要密码；报告里要写「拿到继承身份」，不能写成拿到了 root 密码。
- 能力给得越高越容易提，但真能用的只有 `cap_setuid`、`cap_sys_ptrace` 这少数几项，`cap_net_raw`、`cap_ipc_lock` 与提权无关，扫到不必兴奋。
- 入口点决定你能看到哪条痕迹，不决定成败：Capability 看的是「哪个程序被赋了高危能力」，LD_PRELOAD 看的是「sudoers 放没放行」，UDF 看的是「有没有库的最高权限账密」。
- 收口：定期 `/sbin/getcap -r /` 复核异常能力；sudoers 不写 `env_keep += LD_PRELOAD`，第三方程序不给 `NOPASSWD`；数据库侧最小权限、`secure_file_priv` 收紧。剩下的方向回到 [[权限提升与权限转移]]、[[Linux 内核溢出提权]]。

来源：第 141 天讲义；第 148 天视频笔记。相关：[[SUID 与 SUDO 提权]]、[[数据库提权]]、[[Linux 内核溢出提权]]、[[权限提升与权限转移]]

[[安全|返回安全]]

![[安全概念索引#运行身份与最小权限|专题导航]]
