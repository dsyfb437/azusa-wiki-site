---
tags: [安全, 开发, 待核对]
---

# JS 原生开发与 Ajax

原生 JS 开发指不借助框架、直接用 DOM 事件与 `XMLHttpRequest`（或 jQuery 的 `$.ajax`）把数据发给后端接口的写法；它的安全要点只有一条——验证逻辑在哪一端执行，决定能不能被绕过。

## 三份文件的分工：html 取数、js 校验、php 落地

三个最小应用都是「页面 + 脚本 + 数据目录」：上传 `upload.html` / `upload.php` / `upload/`，登录 `login.html` / `logincheck.php`，购买 `shop.html` / `shop.php`。前端取数据、发请求、弹提示，后端收文件、判定、返回 `code`。

判断写在哪一端就是分界：上传例子里 JS 只拦截、PHP 只保存；登录与购买例子里 PHP 只给结果，跳转与提示写在前端回调。

## 上传校验：onchange 取文件名，substr 截后缀

- 白名单是数组：`var ext = ["jpg", "png", "gif"];`，能不能传全看这张表。
- `onchange="checkFile(this)"` 在选中文件时触发，`this` 就是文件框。
- `lastIndexOf(".")` 取最后一个点，`substr(index + 1)` 从点后一位开始截；不 `+1` 会把点带上。取最后一个点，`1.php.jpg` 只认成 `jpg`——双后缀靠这点混过白名单。
- `for` 遍历 `ext`，命中就 `alert("文件后缀正确")` 并 `break`；`flag` 默认 `false`，命中置 `true`，循环后仍为 `false` 就 `alert("文件后缀错误")` 再 `location.reload()`。
- 这段只校验不保存；落盘在 `upload.php`，用 `$_FILES` 把临时文件移进 `upload/`（对照 [[PHP 文件上传与类型过滤]]）。

这些判断只比对后缀字符串，与内容、MIME 无关，只能挡住改扩展名的门外汉。

## 过滤代码在浏览器里，可见即可删

换成 PHP 判 MIME，源码里只见表单；JS 版的过滤函数、白名单、分支在开发者工具里一读俱全。教材把这当分水岭：前端代码在对方浏览器里跑，能被读、被删、被禁用。

实测两条路：直接删 `onchange`，已加载的页面往往照旧弹提示（改的是运行中的 DOM），重载后才失效，且只对这一次有效；把源码另存为 `up.html`、删掉事件与校验函数，怎么选都不再提示。此时提交报 404：`action` 是相对路径，改成指向 `<靶机>` 上 `upload.php` 的完整 URL 后任意后缀都能传。绕过不靠隐藏参数，而靠判断不在服务端；禁用 JS、改返回包同属一族。

## jQuery + Ajax：四个参数与 success 回调

原生 `XMLHttpRequest` 要 `open`、`send`、监听 `readyState`；jQuery 封成几行，但必须引入 `<script src="jquery/jquery-1.12.4.min.js"></script>`，缺这行报 `$ is not defined`。

1. 去掉 `form` 的 `action`，提交换成 `<input type="button" class="login">`——带 `action` 的表单会自己提交，JS 管不住。
2. `$(".login").click(function(){ ... })` 绑登录事件。
3. `$.ajax` 四个部分：`type: "post"`、`url: "logincheck.php"`、`data: { myuser: $(".user").val(), mypass: $(".pass").val() }`、`success: function(res) {...}`。按 `class` 定位元素，不是 `name`。
4. 回调按返回的 `code` 判断：等于 1 就提示成功并跳 `index.php`，否则提示失败（讲义里写作 `res.info.code`）。

后端把判定结果装进数组（`code` 置 1/0、`msg` 置 ok），用 `json_encode` 输出；PHP 不 `echo` 就没有响应体，`success` 永远不执行。

## 判定留在 PHP：改包只骗到一个弹窗

第一版把 `code == 1` 与跳后台都写在 JS：拦下响应、把 `code` 从 0 改成 1 再放行，前端就认为登录成功并进首页。把跳转改写进 `logincheck.php`、前端只弹提示后再改同一个包，只剩提示、页面不跳——这是整节的落点。

购买同理：`shop.php` 用 `888 * number < 10000` 置 `code`，改包后买十几件也「成功」；金额与数量都是参数，负数、小数能让阈值判断失效，归 [[支付金额篡改]]。APP 找回密码也一样：错误验证码返回 `code = 260`，用成功响应覆盖放行就进重置页。教材的判断：不是 JS 不安全，是逻辑顺序不安全，判定与后续流程都该在后端。

## 调试时最容易卡住的几处

| 现象 | 原因 | 处理 |
|---|---|---|
| 上传成功但页面空白 | PHP 只移动文件、没有输出 | 补 `echo` 提示 |
| 点登录或购买无反应 | JS 缺括号整段不执行；或后端无输出、回调不触发 | 看控制台，补齐输出 |
| 改包后仍按旧逻辑走 | 页面没刷新，跑的还是旧代码 | 刷新后重测 |

来源：第 28 天讲义；第 28 天视频笔记。相关：[[PHP 文件上传与类型过滤]]、[[文件上传校验绕过]]、[[业务机制验证绕过]]、[[支付金额篡改]]

[[安全|返回安全]]

![[安全概念索引#浏览器与页面|专题导航]]
