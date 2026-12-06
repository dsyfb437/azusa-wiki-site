---
tags: [安全, 内网, 待核对]
---

# Shiro 反序列化

Shiro 反序列化是 Shiro 把 `rememberMe` cookie 解密后直接交给 `readObject`、因而可被外部序列化数据触发命令执行的漏洞；内网里它负责拿到第一台 Web 机器，heapdump 则负责补 key 和回收凭据。

## key 不明时先分清默认 key 与改过的 key

Shiro 1.2.4 及之前把 AES key 写死在 `AbstractRememberMeManager` 的常量 `DEFAULT_CIPHER_KEY_BYTES` 里，Base64 之后就是公开默认 key `kPH+bIxk5D2deZiIxcaaaA==`。判断目标吃不吃这一套，抓一次登录响应看有没有 `rememberMe`，再用 `shiro-attack` 的密钥检测跑内置 key 清单：候选 key 能被目标接受时，响应与拒绝时有可观察的差异。

检测一路无反应，无非三种情况：版本已到 1.2.5 以上、开发者在 `application.yml` 或自定义 `RememberMeManager` 里换了 `cipherKey`、站点压根没启用 rememberMe。前两种必须先拿到真实 key，第三条则说明该换入口。教材认为改 key 在 RuoYi 一类国产脚手架里很常见，所以「默认 key 打不动」不等于没有漏洞。另外还有 Shiro-721 的 padding oracle 分支，不需要 key，但前提是手上已有一段合法密文，不属于这里的链路。

## heapdump 是拿真实 key 最省事的一步

RuoYi 这类 Spring Boot 应用一旦把 Actuator 端点全放行，`/actuator/heapdump` 就能直接下载整个堆的 `.hprof` 文件；这一步不依赖 CVE，也不要登录态，属于配置泄露反哺漏洞利用。堆里的 Shiro key 至少两种存法：

- 配置形态：`shiro.rememberMe.cipherKey` 一类配置项，或 `MapPropertySource` 里的字符串，常以 16 字节 Base64 的样子留在内存。
- 运行时形态：`CookieRememberMeManager` 实例的 `decryptionCipherKey`、`encryptionCipherKey` 两个 `byte[]` 字段，`Base64.decode` 后是 16 字节，对应 AES-128。

JDumpSpider 内置了 `CookieRememberMeManager` 的提取规则，能直接吐出 Shiro Key，顺带列出 `HikariDataSource`、`RedisStandaloneConfiguration` 这类数据源与 Redis 配置；不放心自动化结果时，用 MAT 打开 `*.hprof`，按 `Histogram` 找到 `CookieRememberMeManager` 再看字段，或用 `heapdump_tool` 全文搜 `cipherKey`、`rememberMe`，两条路互为兜底。

拿到候选 key 别急着上链，先回 `shiro-attack` 做一次检测：能解开目标发出的 `rememberMe` 才算真 key，否则后面每条链都会「发送成功但无回显」，把 key 错判成链不可用。

## 包装顺序反着来，链按目标依赖选

服务端写 cookie 的顺序是序列化、AES（CBC 加 `PKCS5Padding`）、Base64，攻击侧完全反着走：先造序列化数据，再用真实 key 加密、Base64 编码，替换 `rememberMe` 发出；路径只要落在 Shiro filter 覆盖范围内即可，不必先登录。链只按目标依赖选：`commons-beanutils` 是 Shiro 自带 jar，CB 链最稳；CC 链常因版本差异打不动。链本身的构造与条件见 [[Shiro 反序列化利用链]]，这里只记内网侧的取舍——带外验证用 URLDNS，要 shell 就用能执行命令的那条，成功后优先写内存马，少落文件就少一分被查杀与巡检发现的概率（[[内存马]]）。

## 打进之后再把 heapdump 当凭据仓库

RCE 只是起点。同一台机器上通常能翻到 `application.yml`、解包后的 `ruoyi-admin.jar` 和数据库连接串，而 heapdump 给的是运行时完整的一份：数据源账号口令、Redis 地址、OSS 的 AK/SK，甚至旧请求里遗留的内网地址。用它连上数据库或跳板，战果就从一台 Web 服务器扩到数据库与内网主机，之后的口令横向、票据利用分别归 [[哈希传递 PTH]]、[[Kerberos 票据攻击]]。

这条路上有两个反复出现的卡点。一是出网方向：Web 服务器多半只出不进，拿到的权限要先架反向连接或代理（[[正反向连接]]、[[Socks 代理]]）。二是杀软：目标装企业级杀软时，落地文件和计划任务都会被拦，常见做法是先 `net use \\<靶机>\ipc$` 建共享连接，把文件 `copy` 到 `c$`，再用 `schtasks /create /s <靶机> /ru SYSTEM` 起任务执行，保留任务名和 `SYSTEM` 身份，方便用完 `delete` 清掉；这套动作属于 [[实战中的免杀落地]] 的范畴，成不成取决于免杀是否过关。

## 两个方向都要控制动静

heapdump 少则几百 MB、多则数 GB，整堆转储会带来一次停顿，反复拉取既慢又会把带宽和日志弄得很显眼；分析放本地做，别把文件再传回目标。key 和凭据都要记来源主机、来源文件、账号所属域与凭据形态，报告里只留验证结论，不抄全量口令和 hash。教材对这个靶场的判断很直接：Shiro 加 heapdump 是低成本入口，真正决定能走多远的是落地后的[免杀](https://attack.mitre.org/tactics/TA0005/)与隧道，而不是链本身。

来源：第 200 天讲义；本日无视频笔记。相关：[[Shiro 反序列化利用链]]、[[Java 反序列化与 SpringBoot 攻防]]、[[域内凭据获取]]、[[实战中的免杀落地]]

[[安全|返回安全]]

![[安全概念索引#解析器与对象构造|专题导航]]
