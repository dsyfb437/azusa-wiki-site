---
tags: [安全, 蓝队, 待核对]
---

# WebShell 工具流量分析

WebShell 工具流量分析是在抓到的 pcap 里按各管理端自带的请求结构，把菜刀、蚁剑、冰蝎、天蝎、哥斯拉的加密 POST 还原成命令与回显，据此判断谁在什么时间执行了什么；分析止于识别定性，样本逆向与溯源反制不在其内。

## 先分编码派与密钥派，再决定值不值得解

工具虽多，还原难度只有两类。菜刀与蚁剑属于编码派：正文接近明文或只做 base64、rot13 一层编码，不需要密钥，认出编码器就能按相反顺序还原。冰蝎、天蝎、哥斯拉属于密钥派：载荷是 AES 或异或叠加 base64 的密文，密钥默认内置在工具与其生成的后门文件里，改过才失效。前者读流量像读日志，后者必须先拿到密钥。

访问日志通常只留请求行与状态码，POST 体不落盘，确认 WebShell 交互细节只能回到报文层，[[抓包技术与协议分析|抓包]]与 [TLS](https://www.rfc-editor.org/rfc/rfc8446) 解密的前置步骤见[[流量包捕获与解密]]，文件侧对号见[[Webshell 查杀]]。

## 过滤表达式：先框主机，再框到一条会话

Wireshark 的过滤是逐层收窄，先主机后协议再单条请求：

- 地址：`ip.addr==<靶机>` 双向，`ip.src==`、`ip.dst==` 分方向；
- 端口：`tcp.port==<端口>`、`tcp.srcport==`、`tcp.dstport==`；
- 协议：`tcp`、`udp`、`http`、`arp`、`icmp`、`smtp`、`pop`、`telnet`、`ssh`、`rdp` 直接小写输入回车；
- 方法：`http.request.method=="POST"`，字段名与值都大写；
- 内容：`http contains "Content-Type: "` 按字节匹配，`http.request.uri=="<路径>"` 精确到一条会话；
- 组合：`and`、`or`、`&&`、`||`，例如 `ip.src==<靶机> and http`。

列表视图只给摘要，请求体要 Follow → TCP Stream 或导出 HTTP 对象才看得到；`contains` 区分大小写，写错一个字母就得到空结果。

## 蚁剑：UA 带 antSword，正文前缀由编码器决定

蚁剑走 POST，`User-Agent` 固定带 `antSword/v2.1`，这一条比正文好认。正文形态取决于客户端选的编码器，教材记录的是 default 与 rot13 两种：

- default：正文开头是一段 `@ini_set("display_errors", "0");@set_time_limit(0);`，随后才是 base64 数据；教材给的还原顺序是先去掉 base64 串前 2 位，再解码，得到的就是原始命令与输出。
- rot13：只多一层字母替换，先还原再 base64 解码，同样不需要密钥。

判断点：同一路径反复 POST、body 长度始终是 4 的整数倍、响应体也是编码串，这是编码派工具共有的形状。

## 冰蝎：AES 后 base64，请求头是一整套默认值

冰蝎的识别几乎全靠请求头。UA 固定为 `Mozilla/5.0 (Windows NT 6.1; Trident/7.0; rv:11.0) like Gecko`，Accept 与 Accept-Language 也是整串抄来的默认值，一个只发 POST 的路径带着 IE11 的 UA 本身就反常。3.0 以后部分子版本至 4.0 会多出 Referer，并且请求文件名末尾随机大小写——同一文件每次大小写不同，是手工痕迹而非业务行为。

载荷是 AES 加密后再 base64。默认密钥是 `e45e329feb5d925b`，也支持由连接密码派生；还原顺序是 body 先 base64 解码、再 AES 解密，请求与响应各做一遍，就能读到命令与回显。常见题型就是从 pcap 里找出这条对话，分别解出两边明文。

## 天蝎：三件套同时出现才成立

天蝎的判据是三个请求头一起出现：固定携带 `X-Forwarded-For`（值常为空或伪造）、UA 固定为 Chrome 89 与 Edge 89 那串 `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/89.0.4389.90 Safari/537.36 Edg/89.0.774.57`、`Content-Type: application/octet-stream`。单看 UA 会误伤，真有人用这个版本；三者同时落在一条提交请求上才值得往下解。天蝎同样走密钥路线，解开方式与冰蝎同类。

## 哥斯拉：三个包、首包无 Cookie、Cookie 末尾的分号

哥斯拉的特征最结构化，教材给了几条强判据：

- 包数：连接失败（密码或密钥不对）只有 2 个包，成功则为 3 个；
- 首包：请求体很大，携带的是配置信息，请求里没有 [Cookie](https://developer.mozilla.org/zh-CN/docs/Web/HTTP/Cookies)，服务器响应体为空，只生成一个 session；后续每个请求都把该 session 放进 Cookie；
- Cookie：服务端下发的会话值末尾多一个分号，正常框架与浏览器不会这样写；
- 请求头：Accept 为 `text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8`，Accept-Language 停在 `zh-CN,zh;q=0.8,zh-TW;q=0.7,zh-HK;q=0.5,en-US;q=0.3,en;q=0.2` 这组旧默认值上。

PHP_EVAL_XOR_BASE64 这类载荷名直接说明了叠层：异或、base64，以及 `eval(base64_decode(strrev(urldecode('` 这种拆解顺序。文件里能看到这串特征，流量里看到的是 base64 密文与规整长度，两边对上才能确认为哥斯拉。

## 默认密钥能解的只有原版工具

天蝎、冰蝎、哥斯拉都可以离线解密，前提是知道密钥且密钥未被改过；BlueTeamTools 一类蓝队工具集把这几套解密与特征库打包，选工具、贴 body、填密钥即可出明文，省去手工拼脚本。手工路线是 base64 解码 → 按工具算法解密（冰蝎走 AES，哥斯拉走异或加 base64）→ 读明文；解不开先怀疑密钥错、body 不完整或被 URL 编码过一次，而不是算法本身。

密钥的前提一旦不成立，这条路就断。二开改了密钥派生、换了算法、加了随机填充之后，按默认密钥解出来全是乱码，只能退回特征定性：请求头组合、包数与包长序列、Cookie 末尾的分号、固定路径上的高频短 POST。能解出明文写「确认」，只能靠特征写「疑似」，并在报告里注明缺的是密钥还是抓包点。TLS 层的[[Web指纹识别|指纹]]另见[[C2 工具流量与 JA3 指纹]]，加密与编码的基础概念见[[散列与对称非对称加密]]。

来源：第 228 天讲义；本日无视频笔记。相关：[[Webshell 查杀]]、[[流量包捕获与解密]]、[[冰蝎源码魔改与加密协议改造]]、[[C2 工具流量与 JA3 指纹]]

[[安全|返回安全]]

![[安全概念索引#终端行为与证据|专题导航]]
