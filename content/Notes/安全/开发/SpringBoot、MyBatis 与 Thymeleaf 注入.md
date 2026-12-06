---
tags: [安全, 开发, 待核对]
---

# SpringBoot、MyBatis 与 Thymeleaf 注入

Spring Boot 项目里的两条注入线：MyBatis 的 `${}` 把请求参数拼进 SQL 文本，Thymeleaf 让请求参数参与视图名拼接；前者是持久层注入，后者是模板注入，成立与否都由写法与依赖版本决定。

## 注解先决定返回值是数据还是视图名

路由用 `@RequestMapping`、`@GetMapping`、`@PostMapping` 声明，参数用 `@RequestParam` 或同名形参接收，三种映射注解只是请求方法上的简写关系。真正影响后面两条线的是返回值的去处：

- `@RestController` 等价于 `@Controller` 加 `@ResponseBody`，方法返回的字符串直接写进响应体，框架顺带把对象序列化成 JSON；
- `@Controller` 返回字符串时按**视图名**处理，交给模板引擎到 `templates` 目录下找同名页面。

同一句 `return "index"`，前一种输出字面量 `index`，后一种渲染 `index.html`。这个差别是后文 Thymeleaf 排查的起点，也是最常见的误配。依赖上 `spring-boot-starter-web` 自带 JSON 处理与内置 Tomcat，端口在配置文件里改，不必单独部署容器；浏览器直接访问只收 POST 的路由会落到默认错误页，那是方法不对，不是代码错。

## 接库五步：依赖、数据源、实体、Mapper、控制器

MyBatis 的接入是固定五步：

1. 建库建表、准备演示数据；
2. `pom.xml` 加 `mybatis-spring-boot-starter`（示例为 2.2.2）与 MySQL 驱动 `mysql-connector-j`；
3. `application.yml` 写 `spring.datasource` 的 `url`（`jdbc:mysql://localhost:3306/<库名>`）、`username`、`password`、`driver-class-name`，驱动类指向 `com.mysql.cj.jdbc.Driver`；
4. `entity` 包建实体类，字段配 getter/setter；`mapper` 包建接口，类上 `@Mapper`，方法上 `@Select` 写 SQL，返回 `List<User>`；
5. 控制器用 `@Autowired` 注入 Mapper，接参数、调用、把 `List` 交给框架输出。

分层的意义在审计：`entity` 只装数据，SQL 全在 `mapper`，入口在 `controller`；判断一条链能否打通，就是看这三层里值有没有被改过形状。常见的编译期错误也出在这：查询方法返回 `List`，控制器却声明成 `String` 去接，直接报类型不匹配。

## 注入面只有三类语句，还要同时用 `${}`

MyBatis 的取值有两条路径，性质完全不同：

- `#{}` 走预编译，参数最终是 `PreparedStatement` 的 `?`，由 `setString`、`setInt` 绑值，不进语法解析；
- `${}` 是纯文本替换，参数在 SQL 交给数据库之前就拼进了语句，可以改结构。

所以「MyBatis 有注入」这个说法不成立，**语句类型与写法必须同时踩中**：`like` 模糊查询、`in` 范围查询、`order by` 排序这三类位置放不进 `?`，只能用 `${}`，开发者是不得不拼，不是不懂安全。规范写法各有替代：模糊查询用 `like concat('%', #{key}, '%')`，`in` 用 `<foreach>` 展开成 `in (?,?,?)`，排序列名靠 `<choose>` 或代码白名单枚举。

```
select * from admin where id like '%${id}%'
```

这一句就是本条要盯的原型：`%` 写在语句里，参数只占中间的值位。审计时全文搜 `${`，XML 的 `namespace`、`id` 与注解 `@Select` 都要过一遍，再沿 Mapper 接口追到 Service、Controller。判据细节见 [[MyBatis 与 Hibernate 持久层注入]]，预编译原理见 [[JDBC 拼接与 SQL 预编译]] 与 [[SQL 预编译与过滤器]]。

## LIKE 复现：先看参数类型，再补引号与注释

以 `<靶机>` 上的 `/getdata` 为例，`?id=1` 正常回显一条。直接发 `or 1=1` 既没有变化也不报错，原因是控制器把 `id` 声明成整型，字符串 payload 进不到 SQL 语法——这与持久层审计里「参数类型先排除」是同一条。

改成字符串参数后仍然失败，因为 LIKE 语句自身带着 `%'` 收尾，payload 必须先闭合前面那个单引号，再用 `#` 把尾部注释掉，形如 `%' or 1=1#`。这里有两个反复踩的坑：

- 浏览器会把地址里的 `%` 当成编码引导符自动转义，语句发出去已经变形，重开地址栏、按编码后的形式重写才能对上；
- 符号顺序错一位就是语法错误，页面上只显示报错，看不出是闭合问题。

注入打通的表现是页面回显整表数据。三种易注入写法中讲义只实操了 LIKE，`in` 与 `order by` 停在文章层面，没有现场验证。

## Thymeleaf：`index` 从字符串变成视图名

引入 `spring-boot-starter-thymeleaf` 后，`application.properties` 里的 `spring.thymeleaf.prefix=classpath:/templates/` 与 `spring.thymeleaf.suffix=.html` 决定了视图名怎么解析：控制器返回 `index`，引擎就去 `templates` 下找 `index.html` 渲染；没有这个依赖时，同一句只是把 `index` 写给浏览器。

页面用 `th:text` 一类属性绑定变量，控制器用 `Model` 的 `addAttribute` 传值。第一次不渲染的排查顺序是：先怀疑缓存配置，再怀疑复制代码缺内容，最后才落到注解——`@RestController` 把返回值当响应体，换成 `@Controller` 就正常。这一步的教训是**注解决定去向，不看你写的业务逻辑**。

## SSTI：`lang` 拼进视图名之后

语言切换、主题更换这类功能，常见写法是 `return "index" + lang`，`lang` 直接来自请求参数。业务初衷只是「参数值对应一个页面文件」，但参数完全可控，视图名就成了模板内容的入口。

关键在版本。讲义引用文章的说法是 Thymeleaf 3.0 到 3.11 受影响、3.0.12 之后修复；实操里把 Spring Boot 固定在 2.6.13 时打不动，只报错，把 `pom.xml` 换到 2.2.0.RELEASE 重新拉依赖、重启服务后，同一个入口成功。两处说的不是同一层版本（框架版本与模板引擎版本），对应关系原文没有讲清，具体区间按 [[SSTI 模板注入]] 的引擎版本口径核对。

利用形态是把 `lang` 换成一段模板表达式，用 `T(java.lang.Runtime)` 取到 `Runtime` 再 `.exec(<命令>)`；表达式本身不给成品，验证以弹计算器一类无害动作为界，不写文件、不回连。指令能执行就说明模板被当代码编译了，此时视图名与模板变量都能成为入口。

## 两条线共用一套定位口径

- 有源码：搜 `${` 定 MyBatis 注入，搜 `return` 后接字符串的语句定视图名拼接，排除常量返回，只留能追到请求参数的。
- 无源码：只能按参数名（`id`、`lang`、`sort`、`theme`）盲猜，命中率低；`order by` 与 `lang` 这类参数名本身就是线索。
- 版本先行：两条线都受依赖版本约束，脚手架默认值与镜像仓库推荐值往往落在已修复区间，能打出洞的常常是旧项目。

来源：第 38 天讲义；第 38 天视频笔记。相关：[[MyBatis 与 Hibernate 持久层注入]]、[[SSTI 模板注入]]、[[Servlet、JDBC 与 MyBatis]]、[[SpringBoot 与 Struts2 框架漏洞]]

[[安全|返回安全]]

![[安全概念索引#数据库与查询|专题导航]]
