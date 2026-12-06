---
tags: [安全, 蓝队, 待核对]
---

# NIDS 入侵检测

NIDS（网络入侵检测系统）是挂在链路侧、对原始流量做协议解析后按规则匹配可疑行为并告警的检测手段，与看主机进程和文件的 [[HIDS 主机入侵检测]] 互为补位；入门要落地的是三件事——探针放在哪、规则怎么写、告警怎么读。

## 探针放哪儿，决定规则能看见什么

部署先定镜像点。交换机 SPAN 口、分光 TAP 看到的是南北向流量；放在防火墙外侧看得见扫描与打点，放在内侧看得见横向移动与回连，两侧都放才算合围。探针网卡要开混杂模式，网卡带宽、ring buffer 与 `af-packet` 线程数决定丢包率，`stats.log` 里的 drop 计数比告警数量更该优先看。

两条最小启动命令：

```
snort -i eth0 -c /etc/snort/snort.conf -A fast -l /var/log/snort
suricata -c /etc/suricata/suricata.yaml -i eth0 -S /etc/suricata/rules/my.rules
```

Snort 的 `-A fast` 只写一行摘要，`-l` 指定日志目录；Suricata 的 `-S` 覆盖默认规则文件、`-s` 追加、`-T` 只做语法自检。`suricata.yaml` 里必须先改 `HOME_NET`、`EXTERNAL_NET` 与抓包网卡，否则所有 `$HOME_NET` 类规则全部落空。旁路镜像只能告警，要做阻断得把 Suricata 跑成 inline 模式。

## Snort 规则 = 规则头框流量 + 选项定特征

规则头写作 `<action> <protocol> <src_ip> <src_port> -> <dst_ip> <dst_port>`，动作取 `alert`（告警）、`log`（只记录）、`pass`（白名单放行）；地址支持 `any`、CIDR 与 `$HOME_NET` 变量。端口写对是降低[[安全检测的误报与漏报|误报]]的第一步，HTTP 就限定 `tcp` 与 80/443，不要图省事留 `any`。

```
alert tcp any any -> any <端口> (msg:"reverse tcp port hit"; sid:1000001; rev:1;)
alert icmp any any -> any any (msg:"icmp test"; sid:1000002; rev:1;)
```

选项是一串键值对，分号分隔：

- `msg`、`sid`、`rev` 必备，`sid` 建议取 1000000 以上避开自带规则集，规则改动要递增 `rev`；
- `content` 配 `nocase`、`offset`、`depth`、`distance`、`within` 约束匹配位置，`fast_pattern` 指定主串以加速匹配；
- `classtype` 与 `priority` 给事件分级，例如 `classtype:attempted-recon; priority:2;`；
- `flow` 与 `flowbits` 表达会话方向与跨包状态，`http_uri`、`http_header` 把匹配收进具体字段而不是整包乱找。

`content` 越短越容易误报，单写 `content:"select"` 会在正常查询里刷屏，必须叠加 URI 路径、参数名等锚点才可用。

## 特征提取：二进制头、URI 与证书字段

三类样本对应三种提法：

- **二进制协议**：用 `|00 00 00 31 ff|` 这类十六进制串锚定头部固定字节，再以 `depth:16` 限定范围、`distance:0` 约束后续串紧随其后，需要跨包判断时用 `flowbits:set` 打标记。永恒之蓝一类 SMB 漏洞规则就是这么构成的：先认 SMB 头与事务长度，再认协商数据块，只盯某个明文字符串必然漏报。
- **Web 攻击**：锚定 URI 与参数名，例如某 OA 的 `share/handle.php` 叠加注入关键字，先写 `content:"share/handle.php"; http_uri;` 再串 `select`、`and`；`Transfer-Encoding: chunked` 与 URL 编码会把明文拆散，规则要落在引擎归一化后的字段上，不要自己拼正则绕。
- **加密外联**：拿不到明文就看 TLS 握手。`tls.fingerprint` 比对证书 SHA1（冒号分隔的十六进制串），`tls.cert_subject` 配 `bsize` 与 `endswith` 抓「空字段证书」这种 C2 自签特征；JA3 与 SNI 的用法见 [[C2 工具流量与 JA3 指纹]]，隧道类特征见 [[内网隧道流量特征]]。

提取的原则是从样本里挑**不随会话变化**的字节：固定 URI、固定参数顺序、固定头部组合、固定证书字段；随机 token、时间戳、用户名一律不能进规则。

## 规则从样本回放里长出来

不要凭空写规则，流程是「抓样本 → 回放 → 提特征 → 写规则 → 自检 → 灰度」：

1. 在隔离环境复现一次工具行为（冰蝎或哥斯拉连接、sqlmap 扫描、隧道建链），用 `tcpdump` 存 pcap；
2. 用 `tcpreplay` 把 pcap 打给探针，先确认规则命中，再挂到真实链路上灰度观察；
3. 写完跑 `snort -T -c ...` 或 `suricata -T -c ...` 过语法，一条错规则会拖垮整份规则集；
4. 盯 `fast.log` 与 `eve.json`，按误报来源回头收紧 `content`。

规则集不必全部自写：`suricata-update` 拉 ET Open，公开规则仓库（如 al0ne/suricata-rules、ptresearch/AttackDetection）与 C2 证书黑名单可直接引用；自写规则单独放 `my.rules`，Snort 侧在 `snort.conf` 里加 `include $RULE_PATH/my.rules` 挂载。

## 告警在 fast.log，追证据要进 eve.json

Suricata 的几份日志各有分工：`suricata.log` 记启动、规则加载与报错，规则加载失败先看它；`stats.log` 记流量与匹配计数、内核丢包，用来调性能；`fast.log` 是一行一条告警，值班只看这个；`eve.json` 是 JSON 事件流，含协议解析、五元组与 app_proto，取证和对接 [[日志采集与 ELK 分析]] 都从它取。Snort 侧 `-A fast` 输出一行式告警到 `-l` 目录，要接 SIEM 走 unified2 加 Barnyard2。

告警本身不构成结论：一条 `alert http` 只能说明某次请求命中了特征，仍要回到 [[流量包捕获与解密]] 看会话全貌，或用 [[WebShell 工具流量分析]] 的方法确认是不是后门交互。

## Snort 与 Suricata 怎么选

| | Snort | Suricata |
|---|---|---|
| 引擎 | 以逐包匹配为主，Snort 3 起支持多线程 | 多线程，带流重组 |
| 规则 | 规则头 + 选项，语法直接 | 兼容 Snort 语法，另有 `http_*`、`tls.*`、`filemagic` 等关键字 |
| 输出 | fast/full、unified2 | `eve.json` 结构化输出 |
| 定位 | 理解规则模型的起点 | 生产环境主力 |

教材认为国内多数厂商的流量 IDS 正是在 Snort 的抓包、协议解析与检测引擎上改写扩展的，所以先读 Snort 规则能看懂商业设备的规则界面；工程落地则多直接上 Suricata，靠 `eve.json` 把检测接进 [[日志采集与 ELK 分析#ELK：把多机日志收成可检索的索引|ELK]]。想省掉拼装可以看 Security Onion 这类打包发行版，它把 Snort/Suricata、Zeek、ELK、OSSEC 装在一起。

## 检测边界：密文、分片与规避

NIDS 的盲区写在三处：全站 HTTPS 后只剩握手与元数据；分片、TCP 分段与 chunked 编码把特征拆到多个包，依赖引擎的流重组，关掉重组就全漏；攻击者改大小写、插空字节、换编码即可绕过只做明文匹配的规则。因此规则要写在归一化后的字段上，关键业务再叠一层应用层拦截，见 [[雷池 WAF 防护部署]]。误报则来自把业务正常关键字当特征，收敛手段是叠加锚点、用 `threshold` 限频、对已知业务源 `suppress`，而不是直接删规则。

## 上线后按周维护

规则库要跟版本：每周跑 `suricata-update`，自写规则登记 sid 段与 `rev`，改动留 diff；每月看一次 `stats.log` 的丢包率与最热规则，长期零命中的规则要么失效要么写错；某条规则告警量突变，先查误报来源再决定调阈值。检测能力最终体现在「攻击链每一步都留得下一条可解释的告警」，不在规则条数。

来源：第 225 天讲义；本日无视频笔记。相关：[[Suricata 规则开发]]、[[HIDS 主机入侵检测]]、[[C2 工具流量与 JA3 指纹]]、[[内网隧道流量特征]]

[[安全|返回安全]]

![[安全#安全监测与事件记录|专题导航]]
