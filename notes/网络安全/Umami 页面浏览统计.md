---
title: Umami 页面浏览统计
aliases: [Umami, 网页访问统计]
tags: [网络安全]
---

# Umami 页面浏览统计

[网络安全](../网络安全.md)

**Umami** 是一种支持自行部署的网站分析工具。其客户端统计脚本在访客的浏览器中运行，将页面地址、标题和来源等信息发送给统计服务器。提供网页的服务器与接收统计数据的服务器可以分别部署。

## 数据采集

以博客[《朝西的窗》](https://azusaaa.com/)为例，博客的静态页面托管于 GitHub Pages，Umami 部署在另一台虚拟专用服务器（VPS）上。浏览器首次加载博客首页时，与页面浏览统计有关的请求主要有以下三项。

| 目标主机 | 路径 | 用途 |
| --- | --- | --- |
| `azusaaa.com` | `/` | 获取含有统计脚本引用的首页 |
| `stats.azusaaa.com` | `/script.js` | 下载 Umami 客户端脚本 |
| `stats.azusaaa.com` | `/api/send` | 向 Umami 提交浏览数据 |

脚本由 `stats.azusaaa.com` 提供，在引入脚本的博客页面中执行，因此可以读取该页面的网址和标题。上述请求均由 [HTTPS](HTTPS%20下的域名可见性.md) 加密传输。统计服务器从发往 `/api/send` 的请求体中获取页面地址。

## 上报请求示例

2026 年 12 月 17 日，使用 Chrome 访问博客首页时，浏览器向 `https://stats.azusaaa.com/api/send` 发送了一次请求，服务器返回 `200 OK`。下表摘录了该请求体中 `payload` 对象的部分字段。

| 字段 | 记录值 | 含义 |
| --- | --- | --- |
| `hostname` | `azusaaa.com` | 被访问页面的主机名 |
| `url` | `https://azusaaa.com/` | 被访问页面的网址 |
| `title` | 朝西的窗 | 页面标题 |
| `referrer` | 空字符串 | 本次上报未提供来源网址 |

请求网址中的 `stats.azusaaa.com` 是接收数据的主机，`payload.hostname` 中的 `azusaaa.com` 是被统计的主机。前者由统计服务的部署位置决定，后者取决于访客打开的页面。

<details>
<summary>Chrome 开发者工具中的查看方法</summary>

1. 在博客页面按 `F12`，打开「网络」（Network）面板，选择「全部」（All），在录制状态下刷新页面。
2. 在过滤框中输入 `domain:stats.azusaaa.com`，选择名为 `send` 的请求。
3. 「标头」（Headers）中的「请求网址」显示上报地址。「载荷」（Payload）中的「请求载荷」包含 `payload` 对象。

若列表为空，可先清除过滤条件，检查刷新时是否记录了网页请求。若仅有 `script.js`，可查看其加载状态及浏览器的拦截提示。脚本下载成功只能说明浏览器取得了脚本，无法据此确认上报请求已经发出。

</details>

## 页面地址与片段标识符

同一篇文章中的不同小节可以有各自的链接。例如，[《我为什么还要做一个 Wiki？》](https://azusaaa.com/posts/why-a-wiki/)与其中的[「关于学习」一节](https://azusaaa.com/posts/why-a-wiki/#关于学习)指向同一份文档，后一个地址多了片段标识符 `#关于学习`。

浏览器请求文档时不向服务器发送片段标识符。页面脚本仍可通过 `location.hash` 读取该值，因此统计服务能否区分同一页面中的不同小节，取决于脚本采集地址的方式。

<details>
<summary>《朝西的窗》的页面地址生成与重复上报处理</summary>

博客关闭了 Umami 的自动页面浏览上报，改由页面脚本调用 `track` 方法。以下代码生成被统计页面的地址（`payload.url`）。

```js
const url = location.origin + location.pathname + location.search;
```

三项依次表示源（协议、主机及端口）、路径和查询字符串。脚本将生成的地址与上一次记录的地址比较，二者相同时直接返回。首次加载页面或地址发生变化时，脚本将页面地址、标题和来源交给 Umami。接收数据的接口始终为 `https://stats.azusaaa.com/api/send`。

按此实现，在同一文档内跳转到「关于学习」一节只会改变片段标识符，因而不会产生新的页面浏览上报。重新加载带片段标识符的网址时，脚本会重新执行，`payload.url` 仍不含片段标识符。

这两种情形均依据博客源码分析。前述网络请求记录仅涉及博客首页。

</details>

## 与服务器访问日志的区别

在上述部署中，Nginx 根据[主机名](基于名称的虚拟主机.md)接收发往 `stats.azusaaa.com` 的请求，并作为[反向代理](反向代理.md)将请求转发给 Umami。博客文章本身的请求由 GitHub Pages 处理，不经过这台反向代理。

Nginx 预定义的 `combined` 日志格式记录请求行、响应状态码、来源等信息。对于上报请求，日志中的请求路径为 `/api/send`，请求体中的 `payload.url` 不在此格式的记录范围内。日志中的 `Referer` 来自 HTTP 请求头，Umami 的 `payload.referrer` 则由页面脚本填写。

当浏览器禁用 JavaScript 或统计脚本被拦截时，访客仍可能正常取得文章。此时提供网页的服务器可以记录访问请求，Umami 则收不到相应的客户端上报。因此，服务器访问日志中的请求数与 Umami 统计的页面浏览量可能不同。

## 参考资料

- [Umami，页面浏览与事件上报](https://docs.umami.is/docs/tracker-functions#pageviews)
- [Chrome 开发者工具，网络面板](https://developer.chrome.com/docs/devtools/network/reference)
- [MDN，URI 片段标识符](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Fragment)
- [Nginx，访问日志与 combined 格式](https://nginx.org/en/docs/http/ngx_http_log_module.html)
