---
tags: [安全, 内网, 待核对]
---

# DSRM 与 SID History 后门

DSRM 后门把域控的目录服务还原账号改造成可做 PTH 的本地管理员，SID History 后门把特权 SID 写进普通域账号的属性使其继承域管权限；两者都靠系统既有机制生效，不驻内存，重启与改密都不清除。

## 两类后门的共同点是都写在磁盘与 AD 属性里

[[SSP 注入与 Skeleton Key]] 那一类是把代码塞进 lsass，域控一重启就归零；这里的两类走的是另外两条路——「启用一个既有机制账号」和「修改一个既有用户属性」。

- DSRM 账号本来就在域控的本地 SAM 里，SID History 属性本来就在 AD 用户对象上，攻击者只是改了它们的取值，没有新增可执行体、没有新增账号。
- 判断方式也不同：前一类问「进程还在不在」，这两类问「哪个配置项、哪个属性被改成了什么」，所以重启、清内存、重置域管理员密码都清不掉。
- 门槛更高：两者都以已拿到域控管理员或 SYSTEM 权限为前提，属于拿下 DC 之后的持久化，不是入口手段。

## DSRM 是域控本地的还原账号，默认只允许本机进还原模式

DSRM 全称 Directory Services Restore Mode（目录服务还原模式）。提升域控时安装程序强制要求设一个「目录还原模式密码」，装完这个密码基本就再没人管了。

- 它对应域控的本地管理员账号，存在本地 SAM 中，不是域账号；用途是 AD 数据库损坏、目录服务起不来时进还原模式做还原，相当于系统还原点，进入前要验证这个密码。
- 默认它只能在本机、且目录服务未运行时使用，这才让它一直不算后门。开关是注册表 `HKLM\System\CurrentControlSet\Control\Lsa` 下的 `DsrmAdminLogonBehavior`：`0`（默认）只允许在 DSRM 模式下登录，`1` 只在 AD DS 服务停止时允许本地登录，`2` 才允许网络身份验证——用 `reg add` 或 PowerShell 的 `New-ItemProperty` 把该 DWORD 改成 `2`，域内任意机器都能拿这个账号连域控。
- 改成 `2` 之后，域控上就多了一个能过网络认证、且不受域策略约束的本地管理员入口。

## ntdsutil 把 DSRM 密码对齐到 krbtgt

DSRM 的密码有两条改法：强制重置成自己知道的值，或让它与某个域账号的密码同步。教材演示用的是后者，同步对象固定选 `krbtgt`。

- 操作全在域控自带的 `ntdsutil` 里：`set dsrm password` 进入密码设置模式，`sync from domain account <域账号>` 完成同步，再连按两次 `q` 退出；同一模式里另有 `reset password on server null` 用于强制重置。
- 选 krbtgt 而不选普通用户，理由是它系统内置、专门用于验证[[Kerberos 票据攻击|票据]]，运维不会去改它的密码、也不会去禁用它；同步普通账号则随时可能被改密或停用，后门跟着失效。
- 同步报错时先确认 krbtgt 是否被禁用，启用后重来一次即可。
- ⚠️ `ntdsutil` 是交互式的，回车后会弹窗等下一句输入；在 CS 这类非图形会话里命令会卡住不返回，实战要把这几条拼成一条执行。

## 读 krbtgt 的哈希接 PTH，适用范围有版本边界

DSRM 同步的是 krbtgt，所以直接取 krbtgt 的 NTLM 哈希即可：`mimikatz` 的 `lsadump::lsa /patch /name:krbtgt` 能读出该哈希；若同步的是普通账号，则先 `token::elevate` 提权，再用 `lsadump::sam` 取本地 SAM 里对应账号的哈希。取哈希与前面 [[域内凭据获取]] 是同一套动作。

拿到哈希后接 [[哈希传递 PTH]]：`sekurlsa::pth /domain:<目标域> /user:<用户> /ntlm:<NTLM 哈希>`，成败不看 mimikatz 的提示，看 `dir \\<靶机>\C$` 能不能列目录，之后的落地与拉起和 [[IPC 与 SMB 共享横向]] 一致。

教材只标注了 Windows Server 2008 这一个适用版本，更高版本上 DSRM 账号的网络认证与哈希同步是否仍然成立，需要实测确认。

## SID History 本是域迁移属性，授权时会一并进令牌

- SID 是账号的唯一标识，域内账号的 SID 由域 SID 加 RID 拼成，内置 Administrator 的 RID 固定是 `500`，域管理员组的 RID 同样是固定值。`whoami /user` 能看到当前用户的 SID 和所属组。
- `SIDHistory` 是为域迁移准备的：账号搬到新域后把老域的 SID 记进这个属性，老资源上的 ACL 继续认它，免得逐条重授权。正常情况下它是空的。
- 授权时系统把 SID History 一并写进用户令牌，ACL 里出现这些 SID 就等于出现本人。因此只要把域管账号的 SID（或直接 `500`）追加到某个普通账号上，这个账号组成员一个没变，访问域控资源时却能通过管理员检查。
- 查看方式：域控上 `Import-Module ActiveDirectory` 后执行 `Get-ADUser <用户> -Properties sidhistory`。

## sid::patch 与 sid::add 写入一次就长期有效

- `mimikatz` 里的三步：`privilege::debug` 拿调试权限，`sid::patch` 打补丁让 SAM/AD 接受 SID History 写入，再 `sid::add /sam:<普通账号> /new:<特权账号>` 追加；`/new:` 也可以直接给 `500`。
- 判据是前后对照：写入前 `dir \\<靶机>\C$` 报拒绝访问，写入后能进 C 盘，接下来就能 copy 文件、建计划任务拉起载荷。
- 「隐藏账户」的隐藏点在组成员没变：`net group "Domain Admins"` 和图形界面里都看不到它，账号在用户列表里仍是个普通域用户，只有专门去查 `sidhistory` 属性才会暴露。
- 它不会自行过期，域管改密也不影响——比对的是令牌里的 SID，不是密码；要清掉只能删除该属性或直接删号，禁用账号没用。
- ⚠️ 域内连共享有时按计算机名解析、有时按 IP，一种连不上就换另一种，否则很容易误判成注入失败。

## 两类后门的对照与各自的排查入口

| 维度 | DSRM 后门 | SID History 后门 |
|---|---|---|
| 载荷位置 | 域控本地 SAM 的 DSRM 账号 + 注册表 `DsrmAdminLogonBehavior` | AD 用户对象的 `sidhistory` 属性 |
| 生效步骤 | 密码同步或重置 + 注册表值改 `2` | 单次写入属性 |
| 所用凭据 | krbtgt（或同步账号）的 NTLM 哈希 | 被写账号自身的口令 |
| 失效条件 | 重设 DSRM 密码，或把注册表值改回 `0` | 清除 SID History 或删号 |
| 排查入口 | 核对 `DsrmAdminLogonBehavior` 是否为 `0` | 全量扫 `Get-ADUser -Properties sidhistory` |

两者的共同盲区是不产生新账号、不进新组、不落文件，账户清单和组成员报表都照不出来，只能靠属性与注册表[[Windows 与 Linux 基线检查|基线]]比对。蓝队的处置思路见 [[权限维持排查与清理]]：先固化基线，再定期核对域控上的这几个取值，别等下次上线才发现。

来源：第 190 天讲义；第 199 天视频笔记。相关：[[SSP 注入与 Skeleton Key]]、[[哈希传递 PTH]]、[[Kerberos 票据后门]]、[[权限维持排查与清理]]

[[安全|返回安全]]

![[安全概念索引#目录身份与委派|专题导航]]
