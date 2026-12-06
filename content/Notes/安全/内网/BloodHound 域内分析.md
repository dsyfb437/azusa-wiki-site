---
tags: [安全, 内网, 待核对]
---

# BloodHound 域内分析

BloodHound 把域内对象与权限关系采进图数据库，再用查询算出从已控账号或主机到域管、域控的最短路径；它不发起攻击，只把 ACL、会话、[[Kerberos 委派|委派]]这些散落事实变成可检索的攻击路径。

## 从「列对象」到「算路径」

AdFind 按对象逐行输出，关系靠人脑拼。BloodHound 把用户、组、计算机、域、OU、GPO 存为节点，把各类权限事实存为有向边，整域成为一张图，于是能回答清单答不了的问题：从当前普通账号出发，经哪几个组、哪台机器能摸到 Domain Admins。教材把它定位为 AdFind 的图形化升级版，差别在关系可计算。

## 三段式部署：Neo4j、客户端、采集器

- **Neo4j**：图数据库，默认 Bolt 端口 7687、HTTP 控制台 7474；初始账号 `neo4j/neo4j`，首次登录强制改密。
- **BloodHound 客户端**：EXE，用改后的账号密码连库。
- **SharpHound 采集器**：`SharpHound.exe` 与 `SharpHound.ps1` 均从 Collectors 目录取，`-c all` 全采，PowerShell 版经 `Import-Module` 加载后调 `Invoke-BloodHound`，结果落在当前目录。

导入是「上传 + 刷新」两步，刷新后自动解析。演示统计可作量级参考：users 25、groups 58、computers 7、OUs 2、GPOs 2、域 1 个。

## 采集器必须进域，客户端留在攻击机

- 采集器要读 LDAP、远程注册表、本地管理员组与会话，须持域内凭据且能解析 DC，实践中直接放被控的域成员机；目标机缺 .NET 时 `SharpHound.exe` 起不来，可换 PowerShell 版。
- 客户端与 Neo4j 只处理本地图数据，放攻击机，采集包拉回再导入。
- 若在攻击机跑采集器，其 DNS 不是域内 DNS，解析 `<目标域>` 会落空，须改 `hosts` 钉到 DC 的 IP，与 [[SPN 扫描与域控定位]] 同理：先有 DC 地址，域工具才谈得上跑。
- FScan 这类只走网络的扫描器可留在攻击机经 [[Socks 代理]] 打目标网段；采集器必须落地，先过[免杀](https://attack.mitre.org/tactics/TA0005/)与体积关。

## 图标、Owned 标记与预置查询

- 蓝色为普通节点，白色骷髅为已拿下，红色靶子为目标，钻石为高价值；右键可改图标、加备注、标 `Owned`，标完后从已控出发的查询才以它为起点。
- 预置查询有所有 Domain Admins、到 Domain Admins 的最短路径、Kerberoastable 用户、外部域信任、拥有 DCSync 权限的主体等。演示里到 DC 的提示包括借 Exchange 信任、几个组对 DC 有「不受限制的完全控制权」（列出 7 条）、成员可管理与打印机。

## 边名到手法：图上的箭头对应哪类动作

- `MemberOf` / `AddMember`：组嵌套与加组，塞进高权限组是最短跳板。
- `AdminTo`：对该机有本地管理员权，落到 [[IPC 与 SMB 共享横向]] 或远程服务、计划任务。
- `HasSession`：目标机上有该账号会话，内存里可能留有凭据，是 [[域内凭据获取]] 的入口。
- `GenericAll` / `GenericWrite` / `WriteDacl` / `Owns`：ACL 被完全控制，可改密码、写 `msDS-AllowedToActOnBehalfOfOtherIdentity` 做 RBCD，对应 [[Kerberos 委派]]。
- `ForceChangePassword` 免旧密码重置口令；`AllowedToDelegate` 是约束委派，可换访问指定服务的票。
- `DCSync` 等价全域哈希导出，指向 [[域控提权]]；`CanRDP`、`ExecuteDCOM`、`SQLAdmin` 是横向的具体通道。

Abuse Info 面板给出每条边的思路与命令模板。

## 路径断裂：哪些边天生采不全

图算得快，前提是边齐：`HasSession` 来自采集那一刻的登录状态，关机、注销、过期都会丢边，单次采集天然稀疏，实践中分时段、多机多采几次再合并；本地管理员边靠 SAMR 与注册表读，拦 445/135 或 Remote Registry 停用就会缺；ACL 边要读 `nTSecurityDescriptor`，普通域用户未必有权限；跨域路径依赖 `Trusts` 采集且两边都能读；`-c` 漏采一类（只给 `Session` 就没有 ACL 边）同样断路。所以结论是「理论可行」而非「一定能打」，补丁、服务状态、凭据有效期都要单独验证。

## 与 AdFind、Pillager 的分工

- **AdFind**：`-sc dclist` 定位域控，`-users`、`-f "objectClass=group"`、`-f "objectcategory=computer"` 按类拉对象，`-dn` 只出精简字段；适合脚本核验或查原始属性。
- **Pillager**：后渗透本机[信息收集](https://attack.mitre.org/tactics/TA0007/)，覆盖浏览器密码、SecureCRT 与 Xshell 连接配置、WiFi、截屏，产出本机凭据而非域关系图。
- **FScan**：先摸清网段存活主机、端口与服务，为域内定位提供清单。

常见顺序：扫描定目标 → 拿下一台域成员机 → 采集器取数 → 图查询定路径 → 按边类型选手法。

来源：第 177 天讲义；第 184 天视频笔记。相关：[[Active Directory 域架构]]、[[SPN 扫描与域控定位]]、[[Kerberos 委派]]、[[域控提权]]

[[安全|返回安全]]

![[安全概念索引#目录身份与委派|专题导航]]
