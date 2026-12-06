---
tags: [安全, 内网, 待核对]
---

# SSP 注入与 Skeleton Key

SSP 注入与 Skeleton Key 都是拿下域控后在 lsass 里做文章的内存型凭据后门：前者把伪造的 Security Support Provider 挂进认证链，记录每次登录的账号口令，后者给所有域账号追加一个通用口令，两者都随域控重启失效。

## SSP 是 LSA 的认证插件，代码跑在 lsass 里

Windows 的登录认证由 LSA 统一调度，具体协议交给一组 Security Support Provider（SSP）实现：`kerberos`、`msv1_0`、`schannel`、`wdigest`、`tspkg`、`pku2u` 登记在 `HKLM\SYSTEM\CurrentControlSet\Control\Lsa` 的 `Security Packages` 值里（`REG_MULTI_SZ`），LSA 按清单把对应 DLL 加载进 lsass.exe。认证时 SSP 拿得到用户提交的凭据，写一个 SSP 等于在认证链上插一个记录器。

- 注入点通常是域控：域账号口令在域控的 lsass 里被验证，其他机器上只收得到登录本机的账号；教材也提到普通机器适用——打到运维常登录的跳板机上，同样能收到域账号口令。
- 前提是管理员或 SYSTEM 权限与 `SeDebugPrivilege`（mimikatz 里先 `privilege::debug`），调试特权拿不到，后续模块一律失败。
- 日志固定写在 `C:\Windows\System32\` 下，lsass 以 SYSTEM 运行，该目录默认只有高权限可写。

## 内存注入重启即失效，注册表注册能活过重启

两种形态的区别在活多久、留多少痕迹：

| 形态 | 落点 | 存活 | 痕迹 |
|---|---|---|---|
| 内存注入 | lsass 内存 | 域控重启即失效 | `mimilsa.log` |
| 注册表注册 | `mimilib.dll` 与 `Security Packages` | 重启后仍生效 | DLL、注册表值、`kiwissp.log` |

- 内存注入用 `misc::memssp`，注入后无需干预；此后每次向这台域控认证，`mimilsa.log` 追加一条账号与口令，删掉文件，下次登录又会重建。
- 注册表注册是把 `mimilib` 追到 `Security Packages` 末尾，原有 `kerberos`、`msv1_0` 等项必须原样保留（多字符串以 `\0` 分隔），DLL 位数与系统一致，重启后由 LSA 加载。
- 教材的取舍是叠加使用：域控很少重启（重启会让通讯方短时失联、打断业务），先注入内存版立刻收密码，再用注册表版兜住意外重启。

## 日志留在被控机上，SSP 就没有意义

[权限维持](https://attack.mitre.org/tactics/TA0003/)的前提是「权限丢了还能再拿回来」。SSP 把口令写在被控机的 System32 里，权限一被清，文件就读不到；不知道最新口令，[[哈希传递 PTH]] 和[[Kerberos 票据攻击|票据]]那条线都接不上。教材因此把「只记日志、不外送」判为无效的[[C2 远控维持|权限维持]]。

外送通道的设计要点：

- 发送端每 5 秒到 1 分钟读一次日志发包，挂在计划任务或启动项上；控制权短暂丢失，进程仍在发。
- 接收端优先用内网已有 Web 站点：域内本就有 Web 流量，数据混在业务里不易被流量设备挑出；反之从无网站的环境突然冒出 Web 请求才可疑。有没有站点可先看 SPN（[[SPN 扫描与域控定位]]）或扫端口。
- 能不落地 exe 就不落地：站点放一个脚本，计划任务定时访问脚本地址，由脚本读文件、自己发包，省掉落地与[免杀](https://attack.mitre.org/tactics/TA0005/)；脚本语言随目标环境选（PHP、ASPX、JSP），ASPX 打不开多半是站点没配好解析。
- 真要转 exe，`pyinstaller -F` 的程序在目标上可能因缺运行库报 DLL 加载失败，换打包环境或改用 Go 编译。

联调耗时间的是数据形态而非网络：按行读会被末尾换行拆断，要整份读取、去掉行尾再发；PHP 落盘用追加模式，覆盖模式只留最后一行；UTF-8 换 GBK 才不乱码；GET 塞不下这类数据，改 POST；参数名以[[抓包技术与协议分析|抓包]]为准。

## Skeleton Key：一条通用口令覆盖所有域账号

Skeleton Key 不动 AD 数据库，改的是域控 lsass 里的认证判断：`misc::skeleton` 注入成功后，域内所有账号在原有口令之外多出一个通用口令 `mimikatz`，任意用户名配上它都能通过认证。

- 对照实验：注入前用任意账号加 `mimikatz` 建 `\\<靶机>\ipc$` 会被拒，注入后同样连接直接成功，之后的 SMB、WMI 与 [[IPC 与 SMB 共享横向]] 都认这个口令。
- 原密码仍有效，用户与管理员不会从「密码被改」察觉异常；被替换的只是那台域控内存里的验证逻辑。
- 只对被注入的那台域控生效，其它域控仍验证原口令；域控重启，通用口令即消失。
- 拿到的是「能过认证的口令」，不是固定账号的权限，能走多远取决于所用域账号本身的权限。

## 与 DSRM、SID History 的差别在存活方式

与 [[DSRM 与 SID History 后门]] 的差别就在存活方式：SSP 与 Skeleton Key 只活在内存里，重启即失效，适合短期集中收口令；DSRM 与 SID History 写进 AD 数据库与注册表，重启不消失，适合长期驻留。两类手法不是替代关系，前者管收密码，后者管保入口。

排查顺着痕迹走：`Security Packages` 是否多出 `mimilib` 这类非系统项，`C:\Windows\System32\` 下有没有 `mimilib.dll`、`mimilsa.log`、`kiwissp.log`，lsass 是否加载了来源不明的认证 DLL；内存态手法最直接的验证是重启域控看异常是否消失。具体清单见 [[权限维持排查与清理]]，凭据到手后如何横向见 [[域内凭据获取]]。

来源：第 190 天讲义；第 199 天视频笔记。相关：[[DSRM 与 SID History 后门]]、[[域内凭据获取]]、[[哈希传递 PTH]]、[[权限维持排查与清理]]

[[安全|返回安全]]

![[安全概念索引#目录身份与委派|专题导航]]
