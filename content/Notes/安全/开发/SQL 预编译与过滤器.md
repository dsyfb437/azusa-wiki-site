---
tags: [安全, 开发, 待核对]
---

# SQL 预编译与过滤器

SQL 预编译与过滤器是 JavaEE 中两条不同层面的防线：预编译用 `?` 占位符把 SQL 结构与参数分开，堵住注入；Filter 与 Listener 挂在 Servlet 之外做拦截与动作监听，后台访问控制就实现在这里。

## 预编译：`?` 占位符先把语句结构钉死

不安全写法是把输入拼进 SQL 文本再交给数据库执行，形如 `"select * from news where id = " + id`。正常输入 `1` 只返回一条记录，输入 `1 or 1=1` 就把整张表拉出来——参数进了语句文本，被当成 SQL 的一部分解析。

预编译只改一处：值的位置写 `?`，执行分三步。

```java
String sql = "select * from news where id = ?";
PreparedStatement ps = connection.prepareStatement(sql);
ps.setString(1, s);
ResultSet rs = ps.executeQuery();
```

`prepareStatement` 先把带占位符的模板交给数据库编译，`setString` / `setInt` 的**下标从 1 开始**，只负责绑定值，不参与语法解析。效果是注入语句照样被程序接收、调试输出里能看到原样的字符串，但真正执行的仍是 `where id = ?`；`1 or 1=1` 查不到额外数据，`and sleep(5)` 也不再产生延迟——时间盲注失效是最直观的验证。

边界要记清：预编译保护「值」，不保护「结构」。`order by` 的列名、表名、`in` 里的元素个数都不能用 `?` 绑定，这些位置只能拼接，靠白名单枚举；模糊查询要写 `like ?` 再 `setString(1, "%" + key + "%")`，把通配符放进值里，而不是写进语句。

教材认为，网上讲的「预编译绕过」都是有条件的绕过，条件在正常业务里大多不满足；按标准写法使用预编译的核心业务，基本等同于不能绕过。更细的审计判据见 [[JDBC 拼接与 SQL 预编译]]。

## 过滤器：init、doFilter、destroy 三段生命周期

Filter 是对 Web 资源做拦截的组件，主要拦 request，也可以对 response 做处理，用途包括权限访问控制、统一编码、压缩响应、过滤敏感词。请求链路是：客户端 → 监听器 → 过滤器 → 业务代码 →（按需）数据库，响应原路返回；应用里没有这两个组件，请求就直接落到代码层。

写法是**实现 `Filter` 接口**（不是继承某个类），三个方法分工固定：

- `init`：服务启动时执行一次，与访问地址无关；
- `doFilter`：访问匹配路径时才触发，过滤逻辑写在这里；
- `destroy`：服务关闭时执行。

注册两种写法等价：类上 `@WebFilter(filterName = "XssFilter", urlPatterns = "/test")`，或在 `web.xml` 里配 `<filter>` 与 `<filter-mapping>` 的 `filter-name`、`filter-class`、`url-pattern`。

放行只有一个出口：`filterChain.doFilter(request, response)`。不写这句，请求就停在过滤器里，页面一片空白，Servlet 根本没执行。顺序也是硬的——**所有过滤判断都要写在放行之前**，先判断、后放行，命中规则直接 `return`，否则等于没拦。

## XSS 过滤落在 getParameter 与放行之间

在 Servlet 里对 `code` 做 `replace` 是「代码层可见」的过滤写法，而实际项目里常常页面看不到任何过滤、功能上却确实有过滤，那就是过滤器干的。

XSS 过滤器的逻辑很短：`request.getParameter("code")` 取值，判断是否含 `script` 这类标签特征，命中就输出提示并 `return`，不命中才调 `chain.doFilter` 放行。验证时 `?code=123` 正常回显，`?code=<script>...` 被拦成空白页——请求在过滤器层就结束了，后面的 servlet 代码一行都没跑。这种关键字式的闸门只能挡住常见写法，变形绕过属于 [[XSS 防御绕过]] 的内容；它的价值在于统一入口，不必每个 Servlet 各写一遍。

## 后台访问控制：Cookie 判断整段放进 AdminFilter

后台页面（`/admin` 的 servlet）只打印一句欢迎语，**代码里没有任何一行身份判断**；判断全部在 `AdminFilter` 的 `doFilter` 里完成：

- `request.getCookies()` 拿到 `Cookie[]`，用 `for` 循环逐个取 `getName()` 与 `getValue()`；
- 存在名为 `User`、值为 `admin` 的 Cookie 才放行，否则提示「非管理员访问」并直接返回。

验证方式是把 Cookie 摘掉、再手工补上：不带 Cookie 访问被拦，浏览器里加一条 `User=admin` 就直接进入后台。这同时说明两件事：一是「源码里看不到过滤，功能上却有过滤」，审计时不能只翻业务代码，见 [[Filter 过滤器与功能入口]]；二是**拿 Cookie 明文当身份判据本身是脆弱的**，值由客户端提交，改包即可伪造，这种写法形同没有验证。同一处判断换成 Session 或 JWT 才谈得上身份验证，见 [[Cookie、Session 与 Token 身份验证]] 与 [[身份验证与鉴权逻辑]]；由此可绕出的后台访问归到 [[越权与未授权访问]]。

## 监听器按动作触发，不按 URL 触发

监听器监听的是域对象上的动作：`ServletContext`、`HttpSession`、`ServletRequest` 的创建与销毁，以及属性的修改。实现 `HttpSessionListener` 就是两个方法 `sessionCreated` 与 `sessionDestroyed`；注册用 `@WebListener`，**不需要配路径**，因为它不由 URL 触发。

演示用两条路由：`/CS` 里 `request.getSession()` 创建 Session，`/DS` 里销毁。现象分三层：

- 服务一启动就打印创建，因为初始化过程本身就会建 Session；
- 访问 `/CS` 先执行 servlet 里的创建动作，监听器随后收到通知；访问 `/DS` 同理；
- 反复访问 `/CS` 不会重复创建，监听器也只响一次，关掉浏览器重开才会重新创建。

开发用途是在线人数统计、启动时加载初始化信息、访问量统计；安全上的价值有两处：读源码时判断哪个动作会牵动监听器里的逻辑，以及 Listener 型[[内存马]]的入口。

## 组件层的马只在内存里，源码和目录都查不到

请求链路图恰好解释了内存马的原理：常规 Web 后门写在代码层，文件落在 Web 目录里；内存马是往过滤器、监听器这一层动态注册一个组件，磁盘上没有对应文件，源码里自然也没有异常。演示时先取一遍过滤器列表（项目自己声明的两个，加 Tomcat 自带的），再执行「添加」，重新获取就会多出一个——运行中凭空多出的组件就是过滤器型内存马。

所以查杀要分层：扫目录只能扫到代码层，组件层的马要到对应的组件层清理；讲义给的顺序是先把加进去的组件删掉、再重启，只重启不清理是否彻底，原演示里并未验证。分类上还有 [Servlet](https://jakarta.ee/specifications/servlet/) 型、Listener 型，以及框架型、中间件型，详见 [[内存马]] 与 [[Web 内存马查杀]]。

## 四处实操坑：空白页、重复日志与端口占用

- 访问页面空白、什么都不输出：`doFilter` 里只写了日志，忘了 `filterChain.doFilter` 放行。
- 一次访问过滤器日志打两次：浏览器插件自动多发了一次请求，换浏览器或关插件即恢复，不是代码问题。
- 新建过滤器类编译报「必须声明为抽象类或实现方法类型」：接口方法没实现，改成实现 `Filter` 接口并补 `doFilter`。
- 服务半天起不来：端口被上一次没关干净的进程占着，换端口或先结束旧进程。

来源：第 33 天讲义；第 33 天视频笔记。相关：[[JDBC 拼接与 SQL 预编译]]、[[Filter 过滤器与功能入口]]、[[Servlet、JDBC 与 MyBatis]]、[[内存马]]

[[安全|返回安全]]

![[安全概念索引#数据库与查询|专题导航]]
