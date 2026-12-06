---
tags: [安全, 内网, 待核对]
---

# Kerberos 票据攻击

[Kerberos](https://www.rfc-editor.org/rfc/rfc4120) 票据攻击（Pass-the-Ticket，PTT）是拿不到明文密码时，把导出或伪造的 Kerberos 票据导入本机 lsass、以票面身份访问域内资源的[横向移动](https://attack.mitre.org/tactics/TA0008/)手法。

## 一张 TGT 加一张 TGS，就是能搬走的门票

域内认证走 KDC 两步：凭据先换 **TGT**（由 krbtgt 哈希加密），再用 TGT 换访问具体服务的 **TGS**；TGT 是入场券，TGS 是某个馆的票。票据在内存中以 `.kirbi`、`.ccache` 文件形态存在，可导出、可复制、可重新导入，这就是 PTT 的前提：不用知道密码，只要票在有效期内。有效期以域控配置为准（8~10 小时只是经验值），主机重启后原登录会话的票据即失效。改票据内容伪造 TGT/TGS 属于权限维持（[[Kerberos 票据后门]]），不在横向移动这一段。

## 四条拿票渠道，成立条件互不相同

- **MS14-068 漏洞**：KDC 校验缺陷（`kdcsvc.dll`），已认证用户能往自己 TGT 的 PAC 里塞任意权限。工具只吃明文密码不吃哈希，所以先 `whoami /user` 取 SID，再带用户名、明文、域名与 `-d <域控>` 生成票据。
- **哈希换票**：kekeo 的 `tgt::ask /user: /domain: /ntlm:` 现场签一张 TGT，把 [[哈希传递 PTH]] 转成 PTT，再用 `kerberos::ptt` 导入。价值在防火墙：PTH 走 SMB/WMI 需要 135、445，被墙封就断，Kerberos 流量域内一般放行。kekeo 命令末尾必须补 `exit`，否则进程卡住。
- **历史遗留票据**：域管在本机登录或远程连过来操作过（改网卡、装软件等），就会留下域管票据。`sekurlsa::tickets /export` 导出后按「域用户名+计算机名」找文件，先试 40 开头那张，不行再换 60 开头；重启即失效。
- **加密类型爆破**：服务票据若用 RC4_HMAC_MD5 加密，可离线跑出服务账号明文，见下节。

## 导入前后用 klist 对账，连接时写计算机名

顺序固定：`klist` 记下现有票据数量与时间 → `klist purge` 清空（旧票混着最容易拿错）→ 导入（`.ccache` 用 `kerberos::ptc`，`.kirbi` 用 `kerberos::ptt`）→ 再 `klist` 确认多出目标票。连接写 `\\<靶机>\c$` 而不是 IP：写 IP 会退回 NTLM，刚导进去的 Kerberos 票据用不上。

成败看两次连接对照：导入前拒绝访问，导入后能列目录即生效；删票立刻恢复拒绝，说明通的确实是票。之后 `copy` 文件、`sc create` 起服务即可上线，提示服务已存在就换名。

## Kerberoast：SPN 扫描到 TGS 离线爆破

原理是任何域用户都能为自己申请任意已注册 SPN 的服务票据，发起前需要一张任意域用户的 TGT，所以它通常接在 [[域内凭据获取]] 之后。DC 用服务账号的 [NTLM](https://learn.microsoft.com/en-us/windows/win32/secauthn/microsoft-ntlm) 哈希（RC4_HMAC_MD5）加密 TGS 的一段，票据到手就能离线跑字典，破出的是服务账号明文，而这类账号往往是数据库、Web 等高价值主机的运行账号。

四步：SPN 发现（`setspn -T <目标域> -q */*`，细节见 [[SPN 扫描与域控定位]]）→ 请求票据（`Rubeus kerberoast`、`GetUserSPNs.py -request`；手工用 `New-Object System.IdentityModel.Tokens.KerberosRequestorSecurityToken` 指定 `MSSQLSvc/<主机>:1433`，或 `kerberos::ask /target:`）→ 导出（`kerberos::list /export`）→ 破解（`tgsrepcrack.py` 配字典，或 hashcat `-m 13100`）。

判据只有加密类型：RC4 能破，AES256 破不了。`klist` 看会话密钥类型就能定，工具报 `no user found` 基本说明当前被控机没有 RC4 的服务票据，不必硬试。加密类型在域控「本地安全策略 → 安全选项 → Kerberos 加密类型」里配置。

## NTLM 哈希的另一条出路是爆破

2012 之后默认关闭 WDigest，内存抓不到明文，只剩哈希。hashcat 两种跑法：字典 `-a 0 -m 1000 <哈希文件> <字典>`，掩码 `-a 3 -m 1000 <哈希> ?l?l?l?l?d?d`；`?l` 小写、`?u` 大写、`?d` 数字、`?s` 符号，不知密码规则就从纯数字、纯字母起步逐位加长。LM 与 NTLM 以 2003 为界，mimikatz 输出两段都有，取下面那段 NTLM。破不破得出来只取决于密码复杂度与本机算力。

## 顺序是先明文、再哈希、后票据、最后密钥

教材给的降级顺序是明文 → 哈希（PTH / 爆破）→ 票据（PTT）→ 密钥（PTK）；PTK 要求目标打了 KB2871997 且禁用 NTLM，很少同时成立，通常排最后。每一步先验前提：域控补丁、防火墙策略、票据加密类型与有效期；实验做多了状态会乱，重置虚拟机再复现通常更快。

来源：第 181 天讲义；第 189 天视频笔记。相关：[[哈希传递 PTH]]、[[SPN 扫描与域控定位]]、[[Kerberos 委派]]、[[Kerberos 票据后门]]

[[安全|返回安全]]

![[安全概念索引#目录身份与委派|专题导航]]
