---
tags: [安全, 开发, 待核对]
---

# DOM 树操作与元素属性

DOM 是浏览器把 HTML 解析成的一棵节点树，JavaScript 用选择器定位节点、读改其内容与属性，从而在运行时改写页面；被改写的值若来自用户输入，就构成 [[XSS 跨站脚本]] 中的 DOM 型分支。

## 用选择器定位节点：标签、#id 与 .class

`document.querySelector()` 接收一个 CSS 选择器，返回第一个匹配的节点。三种常用写法：

- 按标签：`document.querySelector('img')`
- 按 id：`document.querySelector('#myHeader')`
- 按 class：`document.querySelector('.item')`

记法以 CSS 选择器为准：`#` 对应 id，`.` 对应 class（讲义口述有一处说反，照写取不到元素）。

取到节点只是拿到标签本身。要判断图片实际加载地址，得再取属性 `.src`；直接 `console.log` 打印出来是元素对象而非属性值（输出在 F12 控制台），演示里第一次取值为空即此原因。

要让代码在点击时才执行，需把语句包进函数（如 `update()`），再由按钮的 `onclick` 或 `addEventListener('click', ...)` 调用；没有绑定事件的元素怎么点都没反应。

## innerHTML 与 innerText：是否解析 HTML 就是分界线

取标题文字用 `innerHTML`，给它赋新值页面文字立刻改变。两者的差别只在解析行为：

| 属性 | 是否解析 HTML | 现象 |
|---|---|---|
| `innerHTML` | 解析后插入 | 放 `<br>` 换行，放 `<h1>` 变成标题 |
| `innerText` | 不解析，整体作文本 | 标签原样显示 |

这条差异是后面所有问题的根：只要把可控字符串交给 `innerHTML`、`outerHTML`、`document.write`，等于把 HTML 解析权交出去，标签与事件属性都会被还原成真实节点。

## 改写元素属性：src、className、id 与事件触发

属性可直接读写：`document.querySelector('img').src = 'huawei.png'` 换图立即生效，`className`、`id`、`href`、`width` 同理；刷新后在 Elements 面板可见 `src` 已从 `iphone.jpg` 变为 `huawei.png`，页面源码被运行时改写。

这里有个常被忽略的边界：赋值写进的是属性值本身（引号内部），突破不了属性上下文。往 `src` 里塞 `javascript:` 伪协议或拼接事件代码，高版本 Chromium 不执行，Firefox 等实现可能有差异；拼在后面的内容也只是属性值的一部分，不会被当成新标签解析。能否绕过属于 XSS 专题，这里只记录现象。

改写通常挂在事件上：单击、鼠标移过、获得焦点等，事件一到就执行改值逻辑。所以 DOM 型 [XSS](https://owasp.org/www-community/attacks/xss/) 常靠悬停、点击触发，而不是打开链接就弹。

## DOM 型 XSS：可控数据流进改写点

一句话描述成因：前端通过 DOM 更新修改页面，若修改所用的数据可由用户指定，就形成 DOM 型 XSS。本地对照最能说明问题——`src = 'huawei.png'` 写死时只是换图功能，把等号右边换成用户输入，同一行代码就成了注入点。

与反射型、存储型的差别在数据路径：payload 不进服务端响应体，浏览器端脚本直接从 URL、输入框、`document.referrer`、`postMessage` 等处取值写入 DOM，服务端日志和流量设备可能完全看不到。

一个真实站点的验证可拆成五步：

1. 确认是否存在 DOM 改写：输入即翻译、左右双向联动，Elements 里未输入时目标 div 是空的，一输入就出现内容，说明是事件触发后由脚本写入的。
2. 用 DNSLog 域名构造 `<img src=...>` 形式的内容投入输入框，看能否带出请求。
3. Network 确认请求真的发出；Sources 看加载的 JS，按文件名挑与功能对应的那个（文本翻译、VR、[文件上传](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)三类）。
4. 用 Ctrl+Shift+F 全局搜表单字段名，命中 19 处；代码里能看到 id、href、class 的操作，作用是监听事件后改写这块数据。
5. Elements 看尖括号是否被转成实体（`&lt;`），判断过滤落在哪一侧。

结果：正向（原文→译文）做了实体化，直接写标签不出图；鼠标悬停译文时图片立刻加载，说明反向路径没过滤。设计意图是双向对照翻译、悬停看对应词，安全上恰好漏掉回填链路。教材将其归为 DOM 型 XSS；换成读 `document.cookie` 属同类思路，但直接写并不生效。

## 排查顺序：先找 source，再找 sink

实践中常按「先定 source、再定 sink」排查。常见 source 有 `location.hash`、`location.search`、`document.referrer`、`window.name`、`postMessage` 消息体、表单值；常见 sink 是 `innerHTML`、`outerHTML`、`document.write`、`eval`、`setTimeout` 字符串参数及 `src`/`href` 赋值。两端连成不经过滤的路径才可利用；只在中间做黑名单替换（例如过滤 `script`）通常挡不住事件属性与伪协议。

来源：第 29 天讲义；第 29 天视频笔记。相关：[[XSS 跨站脚本]]、[[JS 原生开发与 Ajax]]、[[前端加密编码与断点调试]]、[[XSS 防御绕过]]

[[安全|返回安全]]

![[安全概念索引#浏览器与页面|专题导航]]
