---
tags: [安全, 开发, 待核对]
---

# NodeJS 与 Express 开发

Node.js 是把 JavaScript 搬到服务端执行的运行时，Express 是它上面最常用的轻量 Web 框架；两者组合几十行即可实现登录、查库、列目录、执行命令，也因此把 [SQL 注入](https://portswigger.net/web-security/sql-injection)、[目录遍历](https://owasp.org/www-community/attacks/Path_Traversal)、RCE 原样带到 JS 技术栈。

## 运行位置决定源码是否可见

同一段 JavaScript 放在浏览器与 Node.js 里，暴露面完全不同。浏览器端的原生开发，用户「查看网页源代码」就能拿到全部逻辑，问题集中在 [[DOM 树操作与元素属性]]、XSS 与前端校验；Node.js 脚本跑在服务器上，客户端只收到执行结果，看不到 `require`、路由和 SQL 语句，与 PHP、Java 后端一致。因此评估 Node.js 站点只有两条路：黑盒改参数去测，白盒读源码审。判断站点是否 Node.js，除指纹插件外，可看响应头里 Express 默认带出的 `X-Powered-By`。

## Express 骨架的四步

一个最小应用只需四步：`require('express')` 引入库 → `const app = express()` 创建应用 → `app.get('/login', function(req, res){…})` 定义路由 → `app.listen(3000, function(){…})` 监听端口。Node.js 自己就是 Web 服务器，不需要 Apache、IIS 中间件。`req` 承载请求数据，`res` 负责回显：`res.send()` 直接输出内容，`res.sendFile()` 渲染 HTML 文件。`sendFile` 必须用 `__dirname + '/index.html'` 拼绝对路径，写相对路径会直接报路径错误。

## GET 与 POST 的取参不是一套

- GET：参数在 URL 上，用 `req.query.username`、`req.query.password` 取。
- POST：表单以 `application/x-www-form-urlencoded` 提交，必须先 `npm i body-parser` 并注册 `bodyParser.urlencoded({ extended: false })` 中间件，再用 `req.body.username` 取。
- 路由方法与表单 `method` 要对齐：表单改成 POST 而后端仍写 `app.get`，请求直接落空。

最典型的低级错误是用 `req.query` 去取 POST 数据，取到 `undefined`，正确口令也判成错误。

## 接 MySQL：回调、判错与结果行

`npm i mysql` 后用 `mysql.createConnection({…})` 建连接，`connection.query('select * from admin', function(err, results){…})` 执行查询。回调里先判 `err`，写成 `if (!err)` 才算连接成功；判反了会静默无输出。`results` 是行数组，`results[0].username` 取第一行的字段，下标即行号。

## 拼接字符串就是注入点

把用户输入拼进 SQL：写成 `where username='" + U + "' and password='" + P + "'`，注入点就成立了。字符串值两侧的引号若漏写，语句本身语法错误，会误报成「数据库连接失败」；查询无结果仍强行判断，缺少 `try/catch` 还会把页面打崩。此时在用户名处填永真条件并用 `#` 注释掉后半句（`or 1=1`），查询恒有结果即可绕过。但能否真进后台取决于代码判的是「取出的值等于输入值」还是「返回行数大于 0」：前者拿不到匹配值，后者才会放行。安全写法是预编译占位符 `?` 与白名单，详见 [[原生开发 SQL 注入审计]]。

## fs.readdir 与目录遍历

文件操作走内置 `fs` 模块：`fs.readdir(dir, function(err, files){…})` 列目录，`mkdir`、`rmdir` 建删目录。当路由写成 `app.get('/file')` 并把 `req.query.dir` 原样传给 `fs.readdir` 时，`dir` 传 `../` 就是上一级、传盘符根就是整盘，目录遍历成立；这是权限控制缺失里最简单的一类，与 [[目录遍历与文件读取]] 同类。读文件、删文件只要同样把参数直传进路径，危害随之升级。

## child_process 与 eval：命令执行和代码执行

RCE 分两种形态：

- 命令执行：`child_process` 模块的 `exec`、`execSync`，`exec('calc')` 这类调用直接起系统命令。
- 代码执行：`eval` 把字符串当 JavaScript 解析执行。

两者可以串联，`eval` 里放执行命令的字符串，即代码执行再落到命令执行。审计时把 `exec`、`execSync`、`spawnSync`、`eval`、`Function` 出现在参数可控位置的路由标出来即可，见 [[RCE 代码与命令执行]]。

## 原型链污染：改 __proto__ 影响同类对象

JavaScript 的继承靠原型链，`__proto__` 指向父级原型。若用户输入能写到某个对象的 `__proto__` 上，之后同类对象都会继承到这个被污染的值——包括从未赋过值的变量；把污染值换成命令执行参数，就落到 RCE。教材认为它基本只在 CTF 里出现，因为要同时满足三点：目标代码用到该对象、声明新变量、并调用危险函数，实战凑齐很难，见 [[原型链污染]]。

## 审计时先看这几类写法

Node.js 侧按危险函数反推最快：SQL 拼接、`fs` 路径参数直传、`child_process` 与 `eval` 可达、`__proto__` 可控；再看第三方库版本，Node.js 生态的漏洞很大一部分来自库与打包链路，见 [[WebPack 打包与第三方库安全]]。白盒拿到源码后，从 `app.get`/`app.post` 路由逐个反推参数流向，比通读全文高效。

来源：第 30 天讲义；第 30 天视频笔记。相关：[[原型链污染]]、[[原生开发 SQL 注入审计]]、[[目录遍历与文件读取]]、[[RCE 代码与命令执行]]

[[安全|返回安全]]

![[安全概念索引#Web 请求的处理路径|专题导航]]
