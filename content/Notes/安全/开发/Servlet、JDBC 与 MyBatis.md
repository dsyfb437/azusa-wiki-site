---
tags: [安全, 开发, 待核对]
---

# Servlet、JDBC 与 MyBatis

[Servlet](https://jakarta.ee/specifications/servlet/) 是 JavaEE 中承担 [HTTP](https://www.rfc-editor.org/rfc/rfc9110) 路由分发与请求回显的组件，[JDBC](https://docs.oracle.com/javase/tutorial/jdbc/) 与 MyBatis 是它背后访问数据库的两种方式，三者串起来就是「浏览器参数经路由进入 doGet/doPost，再被拼成 SQL 送进数据库」的完整链路。

## 路由分发：web.xml 声明与 @WebServlet 注解等价

Servlet 必须先挂上访问路径才会被容器执行，两种配法效果相同，真实源码里都会出现：

- `web.xml` 成对写两段：`<servlet>` 里给 `servlet-name` 与 `servlet-class`（类的全限定名），`<servlet-mapping>` 用同一个 `servlet-name` 配 `url-pattern`。
- 类上直接写注解 `@WebServlet("/index")`，路径可带 `*` 做通配。

排错现象只跟配置有关：`url-pattern` 多写一个斜杠会整段标红；路径对不上就是 404，把配置注释掉后台也不再打印。部署层还有一层路径要算——Tomcat 部署项里的项目访问路径（`demo-WAR` 改成 `demo`）与实际 `url-pattern` 拼起来才是最终地址，war 包由部署自动落进 Tomcat 目录。审计时先把这两处的路由列全，等于拿到全部入口清单。

## 生命周期：init 与 destroy 各一次，service 每请求都走

容器对每个 Servlet 只创建一个实例，顺序是实例化 → `init` → `service` → `destroy`。

- `init`：首次请求时执行，只执行一次；`destroy`：服务器关闭时执行，也只执行一次。
- `service`：每次请求都执行，负责判断本次是什么请求方法、有没有带数据，再往下分发。
- `doGet`、`doPost` 不是自动调用的，只有请求方法匹配才进入；同类还有 `doPut`、`doDelete`、`doHead`。

记不住这个顺序，看源码时就判断不出哪段代码在参数进入之前执行。安全上还有一条直接后果：实例只有一份，成员变量被所有请求线程共享，把 request 参数写进成员字段就会串数据；`init` 里初始化连接池只跑一次是合理用法，在 `doGet` 里改同一个静态对象则是竞态。

## 收参与回显：getParameter 拿值，getWriter 写回

`HttpServletRequest` 是 `ServletRequest` 的子接口，`HttpServletResponse` 是 `ServletResponse` 的子接口。

- `getParameter(name)` 返回 `String`；同名多值用 `getParameterValues(name)` 返回 `String[]`。
- 回显走 `response.getWriter()` 得到 `PrintWriter`，再 `print` 输出；`setContentType` 定解析方式，`setCharacterEncoding` 定编码。

编码是高频坑：项目用 GBK 而响应编码没设对，页面就是一串乱码改半天。验证 `doPost` 要用抓包工具自己构造 POST 请求；同一地址改用 GET 访问时 `doPost` 里的代码一行都不跑，页面自然是空的。

## JDBC 五步：驱动、连接、Statement、ResultSet

JDBC 是 Java 提供的数据库访问统一接口规范，驱动 jar 是各数据库厂商按这套接口写的具体实现，所以两者要分开装：

1. 驱动 jar 放进项目 `lib/` 目录，再右键 `Add as Library` 挂到模块上，否则运行时找不到驱动类。
2. `Class.forName("com.mysql.jdbc.Driver")` 注册驱动。
3. `DriverManager.getConnection("jdbc:mysql://<靶机>:3306/demo01", user, pass)` 建连接，URL 由协议、IP、端口、库名四段组成。
4. `connection.createStatement()` 建执行对象；查询用 `executeQuery(sql)` 返回 `ResultSet`，增删改用 `executeUpdate(sql)` 返回影响行数，两个方法不能混用。
5. `while (rs.next())` 逐行取，`rs.getInt("id")`、`rs.getString("title")` 按列名读。

验证连通性就先把连接对象打印出来，再故意改错一个字符的密码，看异常抛在哪一步——能对上说明前面几步确实连上了。

## 注入只出在拼接，预编译不是过滤

把外部值拼进 SQL 文本，就是 [[JDBC 拼接与 SQL 预编译]] 描述的形态：`"select * from news where id = " + id`，输入 `1 or 1=1` 会改变原语句语义，整张表被拉出来。换成占位符 `"select * from news where id = ?"` 后用 `PreparedStatement.setString(1, id)` 绑定（下标从 1 开始），语句结构在执行前已编译固定，后面输入的 `and`、`or` 只作为值代入，不再参与语法解析。

教材认为这一点最容易被误解：预编译不是在过滤危险字符，而是让注入内容无论怎么写都改不了原有逻辑。边界也要记清——`order by` 的列名、表名这类结构位置不能用 `?` 绑定，只能拼接后走白名单枚举，这部分展开在 [[SQL 预编译与过滤器]]。

## MyBatis：`#{}` 是占位符，`${}` 是字符串替换

MyBatis 是持久层框架，把「建连接、设参数、遍历 ResultSet」这套模板代码收进全局配置与 mapper 文件，业务代码里只剩一个接口调用。两种取值写法的安全含义完全不同：

- `#{}` 生成 `PreparedStatement` 的 `?`，由框架绑定参数，等价于预编译；
- `${}` 直接把值替换进 SQL 文本，等价于上面的字符串拼接，可控时即可注入。

所以审计的第一判据就是 `#{}` 与 `${}` 的混用，`order by ${col}`、`like '%${key}%'` 都属于后者；更细的写法差异与 Hibernate 的对照归 [[MyBatis 与 Hibernate 持久层注入]] 与 [[Java 持久层注入]]。框架不会替你判断参数来源，注解式与 XML mapper 两处都要看。

## 对象生命周期：Connection 与 SqlSession 都该短命

Servlet 是长命单例，数据库对象反过来必须短命，两者不要混。

- `Connection`、`Statement`、`ResultSet` 在方法内创建、方法内关闭。把连接存成 Servlet 成员变量复用，既会因多线程共享读写而出错，也会因不关闭而耗尽连接池。
- `SqlSession` 由 `SqlSessionFactory.openSession()` 打开，非线程安全，用完即 `close()`；`SqlSessionFactory` 本身可以全局一份。

这条约束既是稳定性要求也是安全要求：长连接不释放是可以被打成的资源耗尽点，缓存在静态字段里的 `ResultSet` 则会读到过期数据。

## 审计落点：从路由表走到 SQL 汇点

链路固定三步：先从 `web.xml` 的 `url-pattern` 或类上的 `@WebServlet` 列出入口；再在对应 `doGet`、`doPost` 里找 `getParameter` 一类取值点；最后顺着变量追到 `executeQuery` 的实参或 mapper 语句。入口若被 [[Filter 过滤器与功能入口]] 拦在前头，判断逻辑就不在 Servlet 里而在过滤器里；身份判断本身怎么写得看 [[身份验证与鉴权逻辑]]。

来源：第 32 天讲义；第 32 天视频笔记。相关：[[JDBC 拼接与 SQL 预编译]]、[[MyBatis 与 Hibernate 持久层注入]]、[[SQL 预编译与过滤器]]、[[Filter 过滤器与功能入口]]

[[安全|返回安全]]

![[安全概念索引#Web 请求的处理路径|专题导航]]
