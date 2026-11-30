---
tags: [安全, 蓝队, 待核对]
---

# C2 工具流量与 JA3 指纹

[C2](https://attack.mitre.org/tactics/TA0011/) 工具流量与 JA3 指纹是从被控主机的回连报文中辨认远控框架的一套判据：[HTTP](https://www.rfc-editor.org/rfc/rfc9110) 明文看路径、UA 与包体模板，到了 HTTPS 只剩 [TLS](https://www.rfc-editor.org/rfc/rfc8446) 握手参数，需要把 Client Hello 与 Server Hello 压成 JA3、JA3S 两个 MD5 值来比对。

## HTTP 回连先比请求行、UA 与包体模板

C2 的 HTTP 通道不像 [[WebShell 工具流量分析]] 那样一次请求完成一次动作，而是心跳加指令下发。可比的点有四类：

- 请求方法与路径：固定路径、固定参数名，或路径段随机但长度与字符集受限；
- UA 与头字段组合：UA 前缀固定、`Connection: Keep-Alive` 与 `Cache-Control: no-cache` 同现这类不常见的搭配；
- 包体模板：请求与响应格式逐次一致，长度随指令变化；
- 时间维度：心跳间隔稳定到秒级，空闲期也有规律的小包。

先用 `tcp.port==` 与 `http.request.method=="POST"` 缩小候选会话，再 Follow TCP Stream 比对模板，语法见 [[抓包技术与协议分析]]。

## CS 的 checksum8 路径与 .store 证书

CS 的 beacon 路径常是看似随机的四个字符，实际要满足 `checksum8`：去掉 `/` 后按字符 ASCII 累加，再对 256 取模，得 92 对应 64 位 beacon、93 对应 32 位，即常说的 92L、93L。老版本另有 `/submit.php?id=`、`/cx` 一类固定路径和固定 UA 可对。

HTTPS 监听器默认用自签的 `.store` 证书（Java keystore），老版本内置证书能被 `1768.py` 直接认出来；换成自签新证书这条路就断，只能回到握手指纹。二开通常优先改这里，见 [[CS 二开与流量特征消除]]。

## MSF 的 payload 决定还能看到多少

按载荷分三档，可见面逐级收窄：

- `windows/x64/shell/reverse_tcp`：不加密，命令与回显在包体里明文可读，能直接看出执行了什么；
- `windows/meterpreter/reverse_http`：走 HTTP，UA 以 `Mozilla/5.0 (` 开头、后缀随版本变化，请求固定带 `Connection: Keep-Alive`、`Cache-Control: no-cache`，响应为 `Content-Type: application/octet-stream`、`Server: Apache`、`Content-Length` 不定；请求与响应共用同一套模板。stage 若开 `enablestageencoding` 并用 `stageencoder` 选 `x86/shikata_ga_nai`，包体首部仍是 `MZ` 的 DOS 头，可作为落地文件判断；
- `windows/meterpreter_reverse_https`：全程 TLS，HTTP 层无内容可看，只能比对 JA3/JA3S 与服务端证书。

## Sliver 的路径与 Cookie 由源码数组拼出

Sliver 的 HTTP 通道外形由源码 `server/configs/http-c2.go` 决定：URL 路径、参数名、参数值长度、sessionID 与 Cookie 的交换，都是其中字符串数组与随机组合逻辑的产物。所以现场不是找固定路径，而是统计同一会话的参数名集合、参数值长度分布、Cookie 名的生成方式与长度，再回源码数组对照。HTTPS 通道同样落到握手指纹上，Sliver 用 Go 编写，TLS 握手参数随 Go 版本、证书与监听参数变化，见 [[Sliver 多平台 C2]]。

## JA3 与 JA3S 把握手参数压成 MD5

JA3 取 Client Hello 的五个字段——TLS 版本、Cipher Suites、Extensions、Elliptic Curves、EC Point Formats——按 `version,ciphers,extensions,curves,formats` 拼接，十进制值用 `-` 连接、字段之间用 `,`，再取 MD5；JA3S 只取 Server Hello 的版本、套件与扩展三项，字段少、比 JA3 稳定。提取用 salesforce/ja3 的 `ja3.py`、`ja3s.py`，如 `python ja3.py -a https.pcapng`，批量比对可用 `ja3box`。讲义给出的参考值：

| 工具 | Client Hello（JA3） | Server Hello（JA3S） |
| --- | --- | --- |
| CS（HTTPS） | `4d5efa96609dc906f796e63cff009c2a` | `15af977ce25de452b96affa2addb1036` |
| MSF（reverse_https） | `4d93395b1c1b9ad28122fb4d09f28c5e` | 与上一行相同 |
| Sliver（HTTPS） | `19e29534fd49dd27d09234e639c4057e` | `f4febc55ea12b31ae17cfb7e614afda8` |

讲义对 CS 与 MSF 各记了两个 Client Hello 值，实践中多按版本或位数差异解释，比对时按候选集合处理；两家的 JA3S 又完全相同，单看 Server Hello 分不开，只能以 JA3 为主、JA3S 作参考。

## 从 pcap 到结论的四步

1. **列会话**：按 `ip.addr==<靶机>` 加 `tcp.port==443`、`tcp.port==80` 过滤，按包数与持续时间排序，优先看空闲时段仍在跑的小包会话；
2. **分清明密**：能解出 `http.request` 的直接读头和包体；只剩 `tls.handshake` 的转去提取 Client Hello，不要硬解内容；
3. **提指纹**：`ja3.py`、`ja3s.py` 对同一 pcap 逐会话输出，按目的地址聚合，一个 C2 地址通常对应一组固定 JA3 加一个 JA3S；
4. **回主机验证**：拿同一时间段的进程、外连、落地文件对上，再决定封锁 IP、域名还是进程。

## 指纹命中只算「像」，要主机侧互证

JA3 是工具默认编译与默认配置的产物，不是人的行为特征：

- 命中已知值只说明「像」，需主机侧证据互证：进程树、落地文件哈希、服务与计划任务、[DNS](https://developer.mozilla.org/zh-CN/docs/Glossary/DNS) 缓存、外连端口与心跳周期；
- 未命中不能排除，二开、改库、用 uTLS 伪装都能改指纹；
- 经过 CDN、反向代理或 TLS 终结设备时，看到的是中间设备的 JA3S，不是 C2 的；
- TLS 1.3 的扩展集合与 GREASE 值会让同一工具产出多个 JA3，比对要按候选集合而非单值。

教材把指纹定位为初筛与告警富化，定性仍要回到 [[C2 后门排查与封锁]] 这条链上的主机与日志证据。

来源：第 229 天讲义；无对应视频笔记。相关：[[C2 后门排查与封锁]]、[[CS 二开与流量特征消除]]、[[Sliver 多平台 C2]]、[[WebShell 工具流量分析]]

[[安全|返回安全]]
