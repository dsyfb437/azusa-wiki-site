---
tags: [安全, 开发, 待核对]
---

# JWT 鉴权与 JAR、WAR 打包

JWT 是服务端用密钥对 header、payload 签名、把身份交给客户端携带的无状态凭据；JAR 与 WAR 是 Spring Boot 的两种交付形态，前者内置 Tomcat 用 `java -jar` 跑，后者装进外部 Tomcat，二者共同决定鉴权逻辑以什么形态落到服务器上，也决定审计时能看到什么。

## 三段结构与「能解开就认」

JWT 是 `AAA.BBB.CCC` 的两点三段：header 声明算法与类型（不设默认 HS256），payload 放 `uid`、`username`、`password` 这类字段，signature 由算法与密钥生成、保证前两段没被改。前两段只是 Base64URL 编码，不是加密，谁都能解开看内容，所以 payload 里写密码本身就不该出现——实验这样写只是为了演示取值的方便。

与 [[Cookie、Session 与 Token 身份验证]] 的差别全在存储位置：[Cookie](https://developer.mozilla.org/zh-CN/docs/Web/[HTTP](https://www.rfc-editor.org/rfc/rfc9110)/Cookies) 的值在浏览器，拿到值即可冒充；Session 在服务端落文件，登录一次产生一个会话文件，用户一多就吃存储与效率；JWT 不在服务端落任何文件，服务端只做「创建」与「验证」两件事。

实验里的校验接口只判 `username` 是否等于 `admin`，密码不参与比对——判定口径于是变成「能解开就认」：签名验过，payload 里写谁就是谁。

## 签发与校验：两套库的等价写法

讲义用 `java-jwt:3.4.0`，三步拼起来：`JWT.create().withHeader(map)` 填头部，`.withClaim("userid", id)`、`.withClaim("username", user)`、`.withClaim("password", pass)` 填载荷，`.sign(Algorithm.HMAC256("<密钥>"))` 出签名。视频里用 jjwt 的等价写法：`Jwts.builder().claim("uid", 1).signWith(SignatureAlgorithm.HS256, 密钥).compact()`。

校验侧先 `JWT.require(Algorithm.HMAC256(密钥)).build()` 构建验证器，再 `jwt.verify(jwtdata)` 得 `DecodedJWT`，取字段用 `getClaim("userid").asInt()`；jjwt 对应 `Jwts.parser().setSigningKey(密钥).build().parseClaimsJws(token).getBody()`，随后 `get("uid")`、`get("username")` 逐项取。

类型必须与签发时一致：当初写的是数字 1，取出就得按 int，否则运行期报错。两套库都要求签发与校验用同一把密钥；`setExpiration` 不设就没有过期时间，密钥则硬编码在源码或配置里，谁拿到产物谁就拿到密钥。

## 改 payload 与重签实验

把 admin 的 token 在在线解析页里只改 `username`、签名段原样不动，再提交给校验接口：业务代码没跑到就抛出签名验证错误。原因是解析页会按第一段声明的算法重新算一遍签名，与服务端算出的值对不上。反过来，用正确的密钥把改过的 payload 重新签一遍再提交，接口正常执行并返回 admin 页面。

可信度因此全押在密钥上，而密钥的来源无非源码泄露或爆破。教材列的攻击面有四类：密钥爆破、把 `alg` 改成 `none`（没有算法就没有密钥，第三段失效）、jjwt 一类包自身的 CVE、以及代码逻辑问题。前两类属开发配置与密钥管理问题，不是协议本身的漏洞。具体手法见 [[JWT 攻防]] 与 [[JWT 安全测试]]。

## JAR：内置 Tomcat 与「没有主清单属性」

打包插件会把 Tomcat 的 jar 一并塞进产物，服务器装好 JDK 后 `java -jar <包名>.jar` 即可，不需要外部容器，进程一关网页立刻打不开——线上跑的就是它。代价是容器版本被钉死在依赖里，实践中出 CVE 只能重新打包。

Maven 生命周期先 `clean` 清掉上次编译的 class，避免打进去的还是旧逻辑，再 `package`。最常见的翻车是启动报「没有主清单属性」，两个原因：pom 里缺插件的 `mainClass` 主类配置，或插件 `skip` 被设成 true 跳过了主类（IDE 生成的 pom 常见后者）。删掉后 clean 重打，产物旁多出 `.original` 即成功。

用压缩包打开 JAR：`BOOT-INF/classes` 是业务代码（`.class` 而非 `.java`），`BOOT-INF/lib` 是依赖，根下还有 `application.properties` 与 `static`。类文件版本号 `52.0` 对应 Java 8、`55.0` 对应 Java 11，jjwt 要求 55.0 而项目是 52.0 就报「无法访问类文件」，要改的是项目结构里的 JDK 而不是运行配置。

## WAR：排除内置 Tomcat、继承 SpringBootServletInitializer

WAR 必须跑在外部 Tomcat 里，改三处：pom 写成 `<packaging>war</packaging>`；引入 `spring-boot-starter-tomcat` 并把 scope 设为 `provided`，打包时把内置容器排掉；启动类 `extends SpringBootServletInitializer` 并重写 `configure(SpringApplicationBuilder builder)`，返回 `builder.sources(<启动类>.class)`。

之后 clean 打包，把 war 丢进 Tomcat 的 `webapps` 目录，执行 `startup.bat`，容器按包名展开出同名目录，访问路径要带上目录名（`http://<靶机>:8080/<包名>/`）且区分大小写。教材认为 JAR 更省事，WAR 只留给必须走外部容器的环境。

## 产物只有 .class，源码泄露手法失效

JAR/WAR 里没有 `.java`，URL 后接 `.zip`、`.git`、备份文件这类 [[源码泄漏与备份文件]] 的手法全部无效——应用只解析代码里定义过的路由，运行目录既没有目录列表也没有下载入口。

要看逻辑只能反编译：解压后用 IDE 打开该目录，点开 `.class` 即可还原源码，代价是注释与换行全丢；加壳加密的场景才轮到 JD-GUI 一类工具。所以审计重心从「找源码文件」移到「反编译 + 版本比对」，与 [[第三方组件依赖挖掘]]、[[Java 组件漏洞与不出网利用]] 是同一条线。

看这类站点先查密钥是否硬编码在 `application.properties` 或常量类里，若能从 [[Actuator 与 Swagger 泄漏]] 拿到配置，签名这一关等于没有；再看签发与校验接口是否被 Filter、Interceptor 统一覆盖，漏掉的接口就是 [[身份验证与鉴权逻辑]] 里的未授权面，只判字段、不校验 `exp` 的写法则归入 [[脆弱鉴权与错误逻辑]]。

来源：第 40 天讲义；第 40 天视频笔记。相关：[[JWT 攻防]]、[[Cookie、Session 与 Token 身份验证]]、[[源码泄漏与备份文件]]、[[身份验证与鉴权逻辑]]

[[安全|返回安全]]
