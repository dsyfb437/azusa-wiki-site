---
tags: [安全, 开发, 待核对]
---

# ThinkPHP 路由与 MVC 开发

ThinkPHP 5 把 PHP 建站重复的动作收成四条约定——站点入口固定在 `public`、URL 按「模块/控制器/操作」三段解析、数据库用链式方法而不是拼 SQL、页面交给模板渲染；按这套约定写出来的功能默认受框架内置过滤保护，读懂它也是判断一个 TP 站能否被打穿的前提。

## 站点根必须指向 public，入口文件定义应用目录

源码复制进项目目录后，网站根**不能**指到项目根，必须指到 `public`，否则首页直接打不开。原因在 `public/index.php`：入口文件把应用目录定义为上一级的 `application`，`index` 又被当作默认首页，请求于是落进 index 模块的控制器。验证办法是把该控制器 `index` 方法的输出改成返回值 `123`，刷新显示 123 即说明入口生效。`application` 下三个固定目录分工：`controller` 放核心逻辑，`view` 放页面，`model` 放模型。

## 路由是模块 / 控制器 / 操作三段，参数往后加

路径 = 模块 + 控制器 + 操作 + 参数。`application` 下的子目录名是模块；模块内 `controller` 目录下的文件名是控制器，**首字母大写**；文件里的方法名是操作；方法声明的形参名就是接参名。index 模块、index 控制器、index 操作对应 `index.php/index/index/index`。

新建模块要三处同步：建 `application/t/controller/Tst.php`，命名空间改成 `app\t\controller`，访问地址换成 `index.php/t/tst/index`；命名空间忘了跟模块改，页面照样报找不到。

## request 对象统一取参，参数名必须对齐

原生取参写 `$_GET['x']`；框架写法是 `Request::instance()->param('name')`，只收 GET 用 `->get('id')`、只收 POST 用 `->post('id')`，不写就全收。使用前必须 `use think\Request`，少了会报未定义。关键在参数名对齐：接收端取 `name` 时传 `?x=1` 什么也不输出，传 `?name=1` 才有值——request 只是把原生取参函数封进一个对象，不会自动映射参数名。

## 数据库操作：Db 链式方法替代手工拼串

连接参数写在 `application/database.php`：`type` 填 mysql、`database` 填库名、`username` / `password` / `hostport` 填账号与 3306。查询用 `Db::name('user')->where('id', 1)->find()`，等价于 `select * from user where id = 1`；`name()` 指定表、`where()` 给条件、`find()` 取一条，新增 / 更新 / 删除换成 `insert()` / `update()` / `delete()`。结果集是数组，不能直接 `echo`，用 `return json($d);` 打印；只报一句含糊错误时，先去 `config.php` 打开调试模式。

## 上传走 request()->file()，验证写进规则

页面放 `public/upload.html`，字段名 `image`，`action` 指向 `index.php/t/tst/upload`；控制器里 `request()->file('image')` 拿到文件，再打印格式、保存文件名、原文件名。验证做两项：`ext` 白名单只留 jpg / png / gif，`size` 按**字节**限制大小，都过才落盘，保存目录一般在 `application` 下另建 `uploads`。

两个现象要记住：框架按时间自动重命名、不保留原文件名，按原名找不到；后缀白名单突不破，提示「后缀不允许」，图片被拦提示「文件大小不符合」，得先放宽 size。

## 视图渲染：assign 传值，fetch 定模板

模板路径规则：`模块/view/控制器名小写/操作名小写.html`，如 `application/index/view/index/index.html`。控制器里 `$this->assign('name', $name)` 交值给模板，`return $this->fetch()` 渲染默认模板，`fetch('edit')` 指定页面，传空回落 index。MVC 的分工即：V 管页面，C 管逻辑（一个文件大致一个功能），M 是模型。

## 写法与版本一起决定安全边界

同一处传参，按规矩用 `where('username', $username)` 时后面追加什么都不起作用；换成 `Db::query()` 执行自己拼的字符串，追加 `and 1=1` 之类的片段就会改变结果。差别在于规矩写法把表名、条件、查询方法都交给框架，过滤定义在 `where` 内部；原生写法只调最后的执行函数，把过滤整个绕开。据此分三种写法：完全按规范（受保护）、半框架混写（有隐患）、纯原生（同原生开发一样无过滤）。

但规范写法不是绝对安全。TP 5 历史上出过 SQL 注入、反序列化、代码执行：注入那条影响 5.0.13~5.0.15，5.0.22 不在区间所以测不出来；代码执行那条在 5.0.22 上仍能打通，访问构造好的路由即回显命令结果。换 5.0.14 复现时，把同一段规范写法搬过去、对 `<靶机>` 发同一个参数，就爆出数据库账号与库名——版本落在公开漏洞区间时，写法再规范也拦不住。判断流程是先看写法，不规矩的两种直接记隐患；写法没问题再看版本，拿公开漏洞区间比对版本号。这条线索在 [[ThinkPHP 框架安全]] 与 [[ThinkPHP 框架审计]] 里继续展开；上传侧的白名单绕过对照 [[PHP 文件上传与类型过滤]]，原生拼串的老问题见 [[原生开发 SQL 注入审计]]。

## 拿真实源码练目录感

读源码的顺序固定：入口文件 → `application` 的模块划分 → `view` 看页面 → `controller` 看逻辑；`admin`、`home`、`mobile` 这类模块里的列表、删除、`input` 判 POST 都与上面写法对得上。把「入口 + 模块 + 控制器 + 方法」拼起来，就是任一功能的访问地址。

来源：第 27 天讲义；第 27 天视频笔记。相关：[[ThinkPHP 框架安全]]、[[ThinkPHP 框架审计]]、[[PHP 文件上传与类型过滤]]、[[Smarty 模板引用与 MVC]]

[[安全|返回安全]]

![[安全概念索引#Web 请求的处理路径|专题导航]]
