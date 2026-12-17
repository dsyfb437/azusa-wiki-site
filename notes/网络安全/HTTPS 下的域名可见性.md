---
title: HTTPS 下的域名可见性
aliases: [HTTPS 与浏览隐私, 加密 DNS, ECH, Encrypted Client Hello]
tags: [网络安全]
---

# HTTPS 下的域名可见性

[网络安全](../网络安全.md)

HTTPS 使用传输层安全协议（TLS）保护 HTTP 请求和响应的内容。浏览器访问网站时，目标域名还可能出现在域名系统（DNS）的查询报文和 TLS 握手消息中。网络运营商等位于通信路径上的观察者即使无法解密 HTTP 请求，也可能从这些报文中获知目标域名。

## 域名与请求路径

以 `https://wiki.azusaaa.com/article/123?from=blog` 为例，主机名为 `wiki.azusaaa.com`，路径为 `/article/123`，查询字符串为 `from=blog`。下表以浏览器直接连接网站、使用明文 DNS 和未启用 ECH 的 TLS 1.3 握手为例。

| 阶段 | 通信内容 | 沿途可直接观察的信息 |
| --- | --- | --- |
| DNS 解析 | 查询 `wiki.azusaaa.com` 的地址 | 查询名和解析结果 |
| 建立连接 | 向服务器发送数据包 | 目标 IP 地址及端口 |
| TLS 握手 | 通过[服务器名称指示（SNI）](服务器名称指示.md)提供主机名 | 明文 SNI 中的 `wiki.azusaaa.com` |
| HTTP 通信 | 请求文章并接收网页 | 加密数据的长度、传输时间和方向等 |

HTTP 请求中的主机名、路径、查询字符串和 Cookie 均受 TLS 保护。观察者从 SNI 中读到主机名，并不能据此获知文章编号 `123` 或参数 `from=blog`。

一次 DNS 查询与一次页面浏览之间没有固定的对应关系。浏览器可以预先解析域名而不访问网站，也可以使用缓存的解析结果。若多次请求复用同一条 HTTPS 连接，后续请求还可省去新的 TLS 握手。

## 加密 DNS 与 ECH

**加密 DNS** 保护客户端与 DNS 解析服务之间的通信。例如，DNS over HTTPS（DoH）通过 HTTPS 传输 DNS 查询和响应。解析服务本身仍可读取查询内容。若运营商同时提供用户所使用的解析服务，便可能以解析服务提供者的身份获知查询名。

**Encrypted Client Hello**（简称 **ECH**）是用于加密 TLS 客户端握手信息的扩展。客户端将包含真实主机名的内层 `ClientHello` 加密后，封装在外层 `ClientHello` 中。外层仍可携带一个由多个站点共用的公开名称。

下表仅列出被动观察者从 DNS 查询和 TLS 握手中直接获取真实主机名的途径。假设解析服务由独立的第三方提供，浏览器需要查询域名并建立新连接，且启用 ECH 时协商成功、外层使用共享名称。

| DNS 查询方式 | 明文 SNI | 使用 ECH |
| --- | --- | --- |
| 明文 DNS | DNS 查询和 SNI | DNS 查询 |
| 加密 DNS | SNI | 两处均未直接披露真实主机名 |

## 基于流量的推断

加密 DNS 与 ECH 均不隐藏通信的目标 IP 地址。若某一地址仅供一个网站使用，观察者可能根据已知的域名与地址对应关系推断目标站点。采用[基于名称的虚拟主机](基于名称的虚拟主机.md)时，多个域名可共用同一地址，单凭 IP 地址通常无法唯一确定站点。

数据包的长度、方向和时间分布也可用于流量分析。由这些特征推断出的访问行为具有不确定性。

## 通信端点与统计服务

浏览器和负责解密 HTTPS 请求的服务器均可读取请求路径。若网站在反向代理上终止 TLS，代理也能读取解密后的 HTTP 请求。

网页脚本可读取当前网址，并通过另一次 HTTPS 请求将其发送给统计服务。例如，[Umami 页面浏览统计](Umami%20页面浏览统计.md)将页面地址作为上报数据的一部分。统计服务器接收的是浏览器另行发送的数据，无须参与原网页请求的解密。

## 参考资料

- [RFC 9849 §1，TLS Encrypted Client Hello](https://www.rfc-editor.org/rfc/rfc9849.html#section-1)
- [RFC 8484 §8，DNS over HTTPS 的隐私问题](https://www.rfc-editor.org/rfc/rfc8484.html#section-8)
- [RFC 8446 附录 E.3，TLS 流量分析](https://www.rfc-editor.org/rfc/rfc8446.html#appendix-E.3)
