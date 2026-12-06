---
tags: [安全, 开发, 待核对]
---

# PHP 留言板与超全局变量

PHP 原生留言板是不依赖框架、直接用 `mysqli` 函数组操作 MySQL 的一组页面：表单提交、超全局变量取参、SQL 拼接与 HTML 回显都在同一份脚本里完成，是理解 [[原生开发 SQL 注入审计]] 与 [[XSS 跨站脚本]] 成因的最小对照程序。

## 留言板的四步数据流与六步落地

数据流四步：浏览器提交昵称与内容 → 服务器接收并写入数据库 → 数据库把写入成功或失败的结果回给服务器 → 服务器回给浏览器，页面据此显示或提示。三者分工是数据库存数据、服务器跑脚本、浏览器访问。

落地拆成六步：设计库表结构、写前端表单、服务器接收、插入数据库、接执行返回值、返回浏览器做提示。

库表按三层名字记：库名 `demo01`、表名 `gbook`、列名 `username` / `content` / `ipaddr` / `uagent`，拼 SQL 全靠这三层名字。其中 `ipaddr` 与 `uagent` 不由用户填写，而是程序从请求里自己取——这一步同时说明「能接收的数据不止表单那两项」。

## 表单 name 与 \$_POST 的键必须对齐

- `action` 留空就提交给自身，写 `x.php` 就提交给该文件；`method="post"` 对应 `$_POST`，改成 `get` 就必须用 `$_GET`，两条取值通道不能串。
- 输入项的 `name` 就是传参的键：`name="username"` 对应 `$_POST['username']`，`name="content"` 对应 `$_POST['content']`；键名不一致只能取到空值。
- 直接打开页面（未提交表单）会报 undefined index，因为 `$_POST` 里还没有这个键。教材的做法是在变量前加 `@` 抑制提示；实践中更应写成 `if(isset($_POST['username']))` 再取值——`@` 只盖住报错，并不改变「没有数据」这个事实。
- PHP 与 HTML 混编：`<?php ?>` 之外的内容原样输出，PHP 里 `echo` 出的字符串会进入页面；输出的是 `<script>` 就会被浏览器当代码执行。

## mysqli 五步与 insert 语句的引号规则

环境按 PHP 7.0 配置，连库用带 `i` 的 `mysqli` 系列（旧的 `mysql_*` 在 PHP 7 已移除）。函数链是：`mysqli_connect($dbip,$dbuser,$dbpass,$dbname)` 建连接 → `mysqli_select_db()` 切换默认库（连接时已传库名可省）→ `mysqli_query($conn,$sql)` 执行语句 → `mysqli_fetch_row($res)` 从结果集取行 → `mysqli_close($conn)` 关闭连接。操作完主动关闭，避免连接长期占用。

- 连接四要素先存成变量：`$dbip`、`$dbuser`、`$dbpass`、`$dbname`；连接地址按环境填 `<靶机>` 或本机，账号密码不写死在每个页面里，后文抽到 `config.php`。
- 连接结果用变量接住再判断，连不上就报错退出，不要带着空连接继续拼语句。
- 插入语句固定结构：`insert into gbook(username,content,ipaddr,uagent) values('$u','$c','$ip','$ua')`。两条硬规矩——外层用双引号，双引号里才解析变量；字符型值用单引号包住，数字型包上也能正常入库。
- `mysqli_query($conn,$sql)` 必须带连接变量，程序里有多个连接时才知道用哪条执行。
- 插入没反应时，把拼好的 `$sql` `echo` 出来逐段核对；最常见错因是表名写错——语句没插进去，页面也没有明显提示。
- 增删改查四类语句：`insert into`、`delete from`、`update ... set`、`select`，条件都写成「列名 = 值」。本程序实现插入、删除、查询三类，`update 表名 set 列名 = 数据 where 列名 = '条件'` 是同族写法。

## \$_SERVER 取 IP 与 UA：先取值再拼语句

```
$ip = $_SERVER['REMOTE_ADDR'];
$ua = $_SERVER['HTTP_USER_AGENT'];
```

这两行必须写在拼 SQL 之前：变量后取、语句先拼，语句里的 `$ip`、`$ua` 还是空的。另外只刷新不提交时，IP 与 UA 照样被获取并插入，库里就多出空白记录；插入前加 `isset($_POST['username'])` 判断，没有提交就不执行。

各超全局变量按「数据从哪来」分工：

| 变量 | 取数通道 |
|---|---|
| `$_GET` | URL 查询串、`method="get"` 的表单 |
| `$_POST` | `method="post"` 的表单体 |
| `$_REQUEST` | 合并多种来源（默认含 Cookie），来源难以分辨 |
| `$_SERVER` | 请求头、路径、脚本位置，如 `REMOTE_ADDR`、`HTTP_USER_AGENT` |
| `$_FILES` | POST 方式上传的文件 |
| `$_COOKIE` / `$_SESSION` | 客户端 Cookie、服务端会话 |
| `$_ENV` / `$GLOBALS` | 环境变量、脚本内全局变量 |

## select 取行、后台删除与执行顺序

- 查询用 `select * from gbook`，结果集交给 `mysqli_fetch_row()`，返回枚举数组：`$row[0]`~`$row[3]` 依次是 `username`、`content`、`ipaddr`、`uagent`。输出用 `<hr>`、`<br>` 分隔，否则所有留言挤成一行。
- 后台页放在 `admin/gbook.php`，每行末尾输出 `<a href="gbook.php?del=值">删除</a>`，点它就是一次 GET 请求；接收端用 `$_GET['del']` 取值，拼 `delete from gbook where username = '$del';`——SQL 自身一个分号，PHP 语句再一个。
- 删除后列表仍留着一条，是执行顺序问题：页面先查库显示、后执行删除。把插入与显示拆成 `add_gbook()` / `show_gbook()` 两个函数，只在 `del` 有值时删除，并让删除排在显示之前。
- 连接配置抽到 `config.php`：同目录页面 `include "config.php";`，子目录页面 `include "../config.php";`，改数据库只改一处。
- 按 `del` 参数决定是否输出删除按钮：前台把该参数置成约定值（如 `X`）就不输出，后台传正常值就带按钮——同一个显示函数因此能同时服务前台与后台。

## 第三方编辑器接入后暴露的漏洞位置

接入三步：把编辑器目录整体复制到站点目录、页面里引入它的两个 `script` 文件、把原文本区域换成编辑器并实例化 `UE.getEditor('content')`。编辑器本身是 JS 对象，挂在 `content` 上之后，表单提交的就是编辑器里的 HTML 内容。这背后就是 JS 的对象与函数调用：插件文件里声明好对象和方法，页面调一次方法（`obj.increment()` 式的写法）就完成实例化。

用 IP 加目录路径访问时编辑器显示不全，需在 PHPStudy 里建站、把站点根指向 `demo01`、用绑定地址访问才正常——插件的相对路径依赖站点根。

这段接入顺带指出几处后续要盯的位置：图片上传逻辑由插件自己实现，属第三方组件安全（对照 [[PHP 文件上传与类型过滤]]）；`admin` 页没有任何登录校验，直接访问就能看列表、删数据，是典型的 [[未授权访问]]；`username` 与 `content` 原样输出到页面，对应 [[XSS 跨站脚本]]；参数直接拼进 SQL 则落在 [[原生开发 SQL 注入审计]] 的范围。把常见功能自己实现一遍的目的正在于此：先有可运行的正常功能，后面才能对着它指认漏洞位置。

来源：第 22 天讲义；第 22 天视频笔记。相关：[[XSS 跨站脚本]]、[[未授权访问]]、[[原生开发 SQL 注入审计]]、[[PHP 文件上传与类型过滤]]

[[安全|返回安全]]

![[安全概念索引#Web 请求的处理路径|专题导航]]
