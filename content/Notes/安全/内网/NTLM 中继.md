---
tags: [安全, 内网, 待核对]
---

# NTLM 中继

[NTLM](https://learn.microsoft.com/en-us/windows/win32/secauthn/microsoft-ntlm) 中继（Net-NTLM Relay）是截下 NTLM 认证第三步里的 Net-NTLM Hash 并原样转给另一台主机、借被强制认证方的身份完成认证的攻击，解决「拿不到明文、手里也没有目标机凭据」时的[横向移动](https://attack.mitre.org/tactics/TA0008/)。

## 中继的是第三步的认证数据，不是密码

NTLM 认证分 Type 1 协商、Type 2 挑战、Type 3 响应三步，真正能被转发的只有 Type 3 里那段 challenge-response（NetNTLMv1/v2），它不是密码本身。因此中继成立与否不看知不知道密码，而看两件事：

- 下游服务认不认：[SMB](https://learn.microsoft.com/zh-cn/windows-server/storage/file-server/file-server-smb-overview) 签名、[LDAP](https://www.rfc-editor.org/rfc/rfc4511) 签名、[HTTP](https://www.rfc-editor.org/rfc/rfc9110) 的 EPA（含 CBT 绑定）任一被强制，中继就断。
- 被中继的账号在目标机上是否存在、凭据是否对得上：对上就直接以该身份执行，对不上退回爆破（`hashcat -m 5600`）或换目标。

与 [[哈希传递 PTH]] 的分界：PTH 手里已有 hash 可直接认证；中继的 hash 由目标送来，只能实时转发。

## 先有认证送上门：被动钓鱼与强制触发

教材把中继拆成捕获与重放两段，捕获有两条路。

被动钓鱼不要凭据，代价是等对方动：

- 协议层用 Responder / Inveigh 监听并投毒 LLMNR、NBNS、mDNS，把解析引到攻击机。
- 载体层是钓鱼网页（`file://\\<靶机>\x` 一类 UNC 引用）、Office 文档、PDF、SCF、系统图标、快捷方式，或诱使目标执行 `net use \\<靶机>` 这类命令。
- 关键机制：Windows 访问 UNC 时会自动拿本机当前账号密码去比对，认证失败、弹框之前，NetNTLM 数据已被截下。

强制触发解决「对方不动」：printerbug.py（MS-RPRN，Spooler 服务默认开启）、PetitPotam.py（MS-EFSRPC）、DFSCoerce、ShadowCoerce、PrivExchange 都属此类；Coercer 先 `scan -t <靶机>` 探洞，再 `coerce -l <监听地址> -t <靶机> --always-continue` 强制回连。

两处容易混：强制要一组可用的域账号密码，但它只用来「让机器发起访问」，与被抓到的认证数据无关；强制抓到的通常是机器账户（`DC$` 一类），钓鱼抓到的才是用户账户。

## 三个落点：SMB、EWS、LDAP

Relay To SMB 最直接，前提是目标未强制 SMB 签名。`ntlmrelayx.py`（旧脚本 `smbrelayx.py`）用 `-h <靶机>` 指下游、`-c <命令>` 指落地动作；命中后即以被中继身份在目标上执行。这条链的难点是身份对得上：实践中先用 [[密码喷射与 CrackMapExec]] 找同名同密码的主机，打通后再 `copy` 文件、建计划任务（[[计划任务与 WMI 横向]]）。

Relay To EWS 打 Exchange：Exchange 认证同样支持 NTLM SSP，中继到 EWS 接口后可替受害者收发邮件，还能改邮箱的 Homepage 项下发规则，达到命令执行效果（[[Exchange 攻防]]）。前提是 Exchange 没开 EPA。

Relay To LDAP 不直接执行命令，改目录数据，典型两条：

- 改目标机器的 `msDS-AllowedToActOnBehalfOfOtherIdentity`，即 [[Kerberos 委派]] 中的 RBCD：把中继来的机器账户 SID 写进去，再用 getST.py 申请 `cifs/<靶机>` 并导入，拿 C\$。
- 给中继来的账户写 DCSync 权限（`DS-Replication-Get-Changes` 与 `-All`），再 `lsadump::dcsync` 拉全域哈希，直指 [[域控提权]]。

域控默认要求 SMB 签名，故中继到 SMB 多打不通，落点偏 LDAP 与 HTTP 接口。

## 与 RBCD 组合：CVE-2019-1040 那条链

SID 不一致、被控用户又不在 Account Operators 组时的兜底：能建机器账户，且目标开着 Printer 服务。用 printerbug.py 强制目标访问攻击机，攻击机用 ntlmrelayx 把认证中继到 LDAP、改写目标机器的 RBCD 属性，再 getST → 导入票据 → 连 C\$。这条链要 CVE-2019-1040 绕开 NTLM 的 MIC 校验，否则改动过的认证数据会被拒。

教材把 CVE-2019-1040 直接叫「打印机漏洞」；严格说该编号对应 NTLM MIC 校验绕过，打印机强制由 PrinterBug 完成，两者是拼接而非同一漏洞。照教材原话复现，容易把两条链混成一条。

## 实操里最常翻车的几处

- 监听端一条数据都没有：普通通讯本来就不走 NTLM 认证，必须制造「目标访问监听机」的动作。
- 445 被占用：监听或转发工具没退，先退出再起重放。
- 提到 system 反而连不上：认证比对用的是当前用户凭据，与权限高低无关，要从高往低做进程注入或令牌窃取，降到目标机上存在的那个用户（[[Windows 令牌窃取与进程注入]]）。
- Windows 版强制脚本对命令里的引号、密码特殊字符敏感，同样的参数 Kali 版能过、Windows 版报错。
- 抓到了 hash 但命令没执行：多半是账号在目标机上不存在，此时只能转去爆破，这就是「重放失败就爆破」的由来。

来源：第 183、184 天讲义；第 183、184 天视频笔记。相关：[[Kerberos 委派]]、[[Exchange 攻防]]、[[工作组中间人]]、[[哈希传递 PTH]]

[[安全|返回安全]]
