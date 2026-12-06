---
tags: [安全, 内网, 待核对]
---

# Kerberos 委派

[Kerberos](https://www.rfc-editor.org/rfc/rfc4120) 委派是域内把「以某个用户身份访问后端服务」这件事交给服务账户代办的机制；三类委派在 TGT 交接方式与配置权归属上的差别，决定了三条独立利用链。

## 三类委派的分界：TGT 落在谁手里、谁有权配置

| 类型 | 配置位置 | 票据流转 | 收益 |
|---|---|---|---|
| 非约束 UD | 「委派」页勾「信任此计算机来委派任何服务」，即 `userAccountControl` 的 524288 位 | TGT 随转发票据交给服务，服务存进 lsass 备用 | 冒充任何访问过该机器的用户 |
| 约束 CD | 勾「仅信任此计算机来委派指定的服务」，目标写入 `msDS-AllowedToDelegateTo` | S4U2Self 代用户取 ST1，S4U2Proxy 换成目标服务的 ST | 以任意用户身份访问属性里那一个服务，多为域控 CIFS |
| RBCD | 机器自身属性编辑器里的 `msDS-AllowedToActOnBehalfOfOtherIdentity`，值是 SID | 同样走 S4U2Self / S4U2Proxy，委派关系由目标机器自己声明 | 拿下「能写这条属性」的那台机器，无需域管 |

前两类在 DC 上配置，配置权即高权限；RBCD 是 2012 之后新增，把「谁可委派控制我」下放到机器自身，攻击面从「谁被配置过」变成「谁能写这条属性」。

## 非约束委派：让 DC 的 TGT 落进本机 lsass

三个条件缺一不可：机器被设为委派任何服务、域管或 DC 真的访问过它、本机有管理员权限读 lsass；配了没人访问也没用。

发现用 AdFind 按 `userAccountControl:1.2.840.113556.1.4.803:=524288` 查服务账户（`samAccountType=805306368`）与机器账户（`805306369`），返回只剩 DC 自带一条即是没配。用户账户要先 `setspn -A` 注册 SPN，才有委派页。

取票：`klist purge` 清旧票 → `sekurlsa::tickets /export` 导出 → `kerberos::ptt` 导入 → `dir \\<靶机>\c$`。旧票不清会混进本机账户的票，文件名相近，容易拿错。

触发有两条路。被动的是钓鱼页面：用 file:// 指向攻击机 UNC，页面必须放进网站根目录并改名成首页，否则文件名不可预知、无法保证触发。主动的是 Spooler 强制回连：管理员权限跑 Rubeus `monitor`（`/interval`、`/filteruser:dc$`，结果落盘），再用 SpoolSample 传 DC 名与攻击机名逼 DC 回连；取回文件格式与 mimikatz 不同，需用工具自带导入或先转换。

最容易翻车的是版本：实践中要求 DC 系统在 2012 以上，2008 上程序一执行就报错、落盘文件 0 字节；低于 2012 只能退到打印机加 NTLM 重放（[[NTLM 中继]]）。拿到票据后 `lsadump::dcsync /all /csv` 导出全域哈希，再哈希横向（[[哈希传递 PTH]]）。

## 约束委派：用 S4U 换出一张域控 CIFS 票

非约束等于把 TGT 白送出去，2003 起用 S4U2Self 与 S4U2Proxy 把「能访问谁」钉死：先以任意用户身份拿到访问自己的 ST1，再换访问指定服务的 ST。

配置选「仅信任此计算机来委派指定的服务」→ 添加域控计算机 → 服务选 CIFS，即 `\\` 访问共享的协议；机器账户与用户账户两边都要设。发现要换成 `msds-allowedtodelegateto=*` 查询，用查非约束那条命令只会剩 DC 自带项，这是最常见的误判。

条件是拿到被配置委派账户的[[域内凭据获取|哈希或明文]]。链路：Kekeo `tgt::ask` 换 TGT → `tgs::s4u` 带 `/user:<域管>` 与 `/service:cifs/<靶机>`，S4U2Self 拿到域管访问本服务的 ST1，S4U2Proxy 换成 cifs/<靶机> 的 ST → `kerberos::ptt` 导入 → `dir \\<靶机>\c$`。导入前后各连一次，拒绝访问变可读即生效。getST.py 与 Rubeus 等价：前者本地跑不愁免杀但要走代理，后者要上传、免代理但要过免杀。

## RBCD：委派配置权下放到机器自身

属性不在委派页，在目标机器对象的属性编辑器里（先勾「查看 → 高级功能」）：空表示无委派，填了 SID 表示该账户可对它发起委派，设置不需要域管，所以攻击条件就是「谁能写这条属性」。三条路径：

- **一个域用户加入多台机器**：机器账户 SID 与加域用户同后缀，SID 相同即同一账号加入；用 AdFind 按 `mS-DS-CreatorSID` 与 `objectsid` 反查，确认凭据在手。收益是该用户加入过的每台机器，不是 DC。
- **被控用户属于 Account Operators 组**：成员可改域内任意主机（DC 除外）这条属性，SID 不一致也能打。
- **都不满足**：打印机强制认证把 DC 的认证引到攻击机，再用 CVE-2019-1040 绕 [NTLM](https://learn.microsoft.com/en-us/windows/win32/secauthn/microsoft-ntlm) MIC 校验做[[NTLM 中继|中继]]。

流程：新建机器账户（addcomputer.py、bloodyAD、Powermad 均可，优先不要明文的）→ 取 SID → 用 PowerView 的 RawSecurityDescriptor 把 SID 写进目标机属性 → getST.py 申请 `cifs/<靶机>` 并 `-impersonate <域管>` → `kerberos::ptc` 导入 → 连 C\$ 建服务上线。

两个坑：退域重加只改机器名不换加域账号，SID 不会变；新建账户而不用被控用户，是因为申请[[Kerberos 票据攻击|票据]]要明文，而 2012 以上默认抓不到明文。

## 落到一台机器上的判断顺序

先查 524288 位看非约束，再查 `msds-allowedtodelegateto` 看约束（两条语句不同），再看机器 SID 与 Account Operators 组判断 RBCD，都不满足才走中继。

来源：第 182、183 天讲义；第 190、191 天视频笔记。

## 关联

- **前置** [[域内凭据获取]]：约束委派卡在「手里得有被委派账户的哈希或明文」，RBCD 也要先拿下能写属性的那个账户，凭据在内存、浏览器、配置文件里怎么收、收完怎么标形态都在那篇。
- **对比** [[Kerberos 票据攻击]]：那篇解决「票从哪来、怎么导进 lsass 用」，票是现成的或凭已有哈希换的；本篇是让 KDC 按 S4U 替指定用户现场签一张访问某服务的票，两条路最后都落在 `kerberos::ptt` 导入才生效。
- **并用** [[NTLM 中继]]：RBCD 的「同后缀域用户加入多台机器」与「被控用户在 Account Operators 组」都不成立时，用中继篇的 printerbug 强制回连加 ntlmrelayx 把中继来的机器账户 SID 写进 `msDS-AllowedToActOnBehalfOfOtherIdentity`，再回本篇 getST 收尾。
- **并用** [[Impacket 套件]]：本篇用到的 addcomputer.py 与 getST.py 都是这套脚本里的，`<域>/<用户>:<口令>@<靶机>` 的账号段、`-hashes` 写法与「脚本不上传、经 Socks 节点本地跑」的规矩照套件篇来。

[[安全|返回安全]]

![[安全概念索引#目录身份与委派|专题导航]]
