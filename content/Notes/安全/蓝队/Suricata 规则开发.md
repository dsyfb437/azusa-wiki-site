---
tags: [安全, 蓝队, 待核对]
---

# Suricata 规则开发

Suricata 规则开发是把 [C2](https://attack.mitre.org/tactics/TA0011/) 回连、WebShell 交互与隧道代理流量里稳定不变的特征，写成「规则头 + 选项」交给引擎逐包匹配并告警的工作，落点是三件事：选对匹配缓冲、写准特征串、把单包特征串成会话状态。

## 规则头定方向，选项定特征

一条规则由 `alert tcp any any -> $HOME_NET any (...)` 这样的规则头加括号中的选项组成。动作常用 `alert`，协议按流量取 `tcp`、`udp`、`dns`、`http`、`tls`；方向要和 `flow:to_server,established`、`flow:to_client` 配合，同一条特征在请求与响应两个方向上含义不同，写反就再也命中不了。

选项里 `msg`、`sid`、`rev`、`classtype` 是骨架：自写规则 `sid` 从 1000000 起按用途分段，改动后 `rev` 递增，`classtype:trojan-activity` 决定告警级别。匹配靠 `content` 与 `pcre`，缓冲用 `http_uri`、`http_method`、`http_header`、`http.request_body`，新版写法是 `http.uri`、`http.user_agent`、`http.accept` 这类 sticky buffer——讲义里新旧两种写法混用，落地前按引擎版本统一。规则集中放在 `my.rules`，用 `suricata -T -c suricata.yaml -S my.rules` 先过语法，一条写错的规则会让整份规则集加载失败。

## WebShell：默认请求头组合比包体好认

管理端工具的请求头是整串照抄的默认值，比加密包体好写规则：

- 蚁剑：`User-Agent` 固定带 `antSword/v2.1`，规则写 `content:"User-Agent|3a| antSword/v2.1"; http_header;`，`|3a|` 是冒号的十六进制写法；
- 冰蝎：`Accept` 含 `image/apng` 与 `application/signed-exchange`，`Accept-Language` 为 `zh-CN,zh;q=0.9,en-US;q=0.8,en;q=0.7`，UA 停在 IE11 的 `Trident/7.0`；
- 哥斯拉：`Accept` 到 `image/webp,*/*;q=0.8` 就收尾，没有 `image/apng` 与 `signed-exchange`，这正是与冰蝎的分界；首包不带 Cookie、服务端下发的 Cookie 值末尾多一个分号。

`content:"Accept:"` 单写一条会刷屏，教材的做法是把整套 `Accept` 拆成多条 `content` 依次落在 `http_header` 缓冲上，再叠 UA 或包体长度收敛。请求头都能改，命中只算「像」，要回到 [[WebShell 工具流量分析]] 的包体解密或 [[Webshell 查杀]] 的文件证据确认。

## CS：checksum8 路径交给 Lua，回传包看模板

CS 的 beacon 路径看着随机，实则满足 `checksum8`：URI 去掉 `/` 后逐字符取 ASCII 求和，对 256 取余，得 92 对应 64 位 beacon、93 对应 32 位，即常说的 92L、93L。这条判据用 `content` 表达不了，讲义用 Lua 脚本 `checksum8_check.lua` 配 `luajit:` 关键字，先用 `urilen:4<>6` 把候选缩到 4~6 字节路径。

上线、心跳与回传三段各有特征：GET 请求落在 `/cx`、`/dpixel`、`/__utm.gif`、`/ga.js`、`/updates.rss` 一类路径上，UA 以 `Mozilla/5.0 (compatible` 开头并带 `Accept: */*`；数据回传是 `POST /submit.php?id=`，`Content-Type: application/octet-stream`、`Connection: keep-alive`，请求体以 `|00 00 00|` 起始。候选路径写成 `pcre:"/\/ca|\/dpixel|\/__utm.gif/"; http.uri;`，斜杠在正则里要转义成 `\/`。

## DNS beacon：指令藏在 A 记录的末字节

DNS 通道没有明文命令，服务端把下一步动作编码成应答地址的低位：应答 `0.0.0.0` 表示存活，`0.0.0.241` 表示后续改走 A 记录取指令，`0.0.0.243` 切 TXT，`0.0.0.245` 切 AAAA，`0.0.0.80` 与 `0.0.0.64` 对应 payload 下载。规则用 `content:"|00 00 00 f1|"; endswith;` 锚定应答包最后四个字节，配 `alert dns`（部分场景是 `alert udp`）与 `flow:to_client`。这种「用地址当状态机」的写法，按字节尾锚比写正则稳，缺点是只对默认配置成立。

## HTTPS 只剩握手与证书字段

TLS 加密后看不到路径，能写的是 `ja3.hash`、`ja3s.hash` 与证书字段：`tls.cert_subject`、`tls.cert_issuer` 匹配内置 `.store` 证书的空字段串 `C=, ST=, L=, O=, OU=, CN=`，再叠 `tls_cert_notbefore`/`tls_cert_notafter` 的有效期、`tls.cert_fingerprint` 的 SHA1（冒号分隔十六进制）与 `tls.cert_serial`。多个 JA3 候选值用 `|` 并列写进一条 `pcre`，比一条规则一个值好维护；值的来源与版本差异见 [[C2 工具流量与 JA3 指纹]]。

## Sliver：路径由源码数组拼出，用正则锁形状

Sliver 的 HTTP 通道外形由 `server/configs/http-c2.go` 决定，路径段与文件名是源码里字符串数组随机组合的结果，固定不下来，能写的是「目录 + 文件名 + 短查询」的形状：请求 URI 常以 `.woff`、`.js`、`.php`、`.png` 收尾，后面带 `?x=y` 形式的一到两位参数名与十个以内的参数值。规则先 `content:".woff"; http_uri;` 定点，再用 `pcre:"/\/(static|assets|fonts|locales)(.*?)(ZillaSlab-Regular|Inter-Regular)\.woff\?[a-z_]{1,2}=[a-z0-9_]{1,10}/i"` 收口。

响应侧靠 `Set-Cookie` 配对：`pcre:"/^Set-Cookie:\s*(PHPSESSID|SID|SSID|APISID|AWSALBCORS)=[a-z0-9]{32};\s*HttpOnly$/i"`，并且必须与前面那条请求规则用 `flowbits:set,name;` 加 `flowbits:noalert;` 串起来，响应规则写 `flow:to_client` 与 `flowbits:isset,name`。这样单看一个包不告警，一次「请求 + 下发会话」成立才告警，误报能压下一大截。

## 隧道：明文协议里的固定字符串最好写

隧道工具的特征多在明文握手或配置里：frp 未开 TLS 时首包是 `{"version":"0.xx.0",...}`，规则写 `content:"{\"version\":\"";` 配 `pcre:"/\"version\":\"0\.\d{2}\.\d{1}\"/i"`，另一条盯 `{"run_id":"`；nps 认证成功时服务端回 `sucs`、客户端回 `main`，`content:"sucs"; nocase;` 就是一条；Venom 的 `global.go` 写明数据包带 `ABCDEFGH`、`VCMD`；Neo-reGeorg 则是 HTML 注释串加上「首包无 Cookie、后续统一带 Cookie」的会话形状，后者同样要靠 `flowbits` 记状态。

`frpc.ini` 里 `tls_enable = true` 之后，版本号与会话信息都消失，只剩建链时首字节 `0x17` 与 `Gryphon` 字样这类弱线索，规则要按可见面收窄来写，别指望一条规则覆盖加密前后。分类判据见 [[内网隧道流量特征]]。

## 正则要短，锚点要实

`pcre` 在规则里写成 `pcre:"/表达式/i"`，`i` 是大小写不敏感修饰，引号内的反斜杠要保证引擎收到的是单层转义。能用 `content` 定位就不要只写 `pcre`——纯正则规则给不了 `fast_pattern`，大流量下丢包比漏报更早发生。正则本身要避开 `.*?` 反复回溯和过宽的 `.`，把长度写死成 `[a-z0-9]{32}` 这种量词；`^`、`$` 锚的是整个缓冲还是行首，取决于有没有开 `m` 修饰，抓 `Set-Cookie` 这类逐行字段时先用 `content` 定位字段名更稳。

## 从回放到灰度，规则才算写完

流程是「抓样本 → 回放 → 提特征 → 写规则 → 自检 → 灰度」：隔离环境复现一次工具行为并存 pcap，用 `tcpreplay` 打给探针确认命中，`suricata -T` 过语法，再挂到链路灰度看 `eve.json` 的误报。规则只对默认版本的工具有效，二开换算法、改证书、加填充后随即失效；命中一条告警只能说「疑似」，定性仍要回 [[C2 后门排查与封锁]] 与主机侧证据。部署与日志见 [[NIDS 入侵检测]]。

来源：第 231 天讲义；本日无视频笔记。相关：[[NIDS 入侵检测]]、[[C2 工具流量与 JA3 指纹]]、[[WebShell 工具流量分析]]、[[内网隧道流量特征]]

[[安全|返回安全]]

![[安全概念索引#检测规则与评估|专题导航]]
