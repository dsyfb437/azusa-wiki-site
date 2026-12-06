---
tags: [安全, 开发, 待核对]
---

# Actuator 与 Swagger 泄漏

Actuator 与 Swagger 泄漏指 Spring Boot 应用把两组「给运维和开发看」的组件随业务一起发布到外网：前者交出配置、凭据与路由，后者交出全部接口清单；两者都属安全配置不当，而不是组件代码漏洞。

## 默认最小暴露与 include=* 之间差着整套监控面

引入 `spring-boot-starter-actuator` 后不加任何配置，访问 `/actuator` 只返回 `health` 等少数几个端点，`status` 是 `UP`，这是默认的最小暴露状态。危险来自为了运维方便把暴露项放开：properties 或 yml 里把 `management.endpoints.web.exposure.include` 配成 `*`，星号表示包含全部端点。

放开后端点变多：`env` 打印环境变量与配置项原文，`heapdump` 给出 JVM 堆快照，`mappings` 列出全部路由，`beans` 暴露类结构，`loggers` 与 `caches` 反映日志级别和缓存状态。

## heapdump 是内存快照，配置文件里的明文都在里面

`/actuator/heapdump` 访问即触发下载，样本动辄二三十 MB。它是 JVM 的堆存储，即运行时内存快照——类、配置、日志、源码线索都在里面。

分析有两条路：

- JDK 自带的分析工具，按堆文件类型打开，自己写 OQL（语法近似 SQL）按需查询；
- 自动化提取工具（如 JDumpSpider），把文件放到工具目录后执行 `java -jar <提取工具>.jar heapdump`，直接输出数据源、Redis、Shiro key、配置文件等敏感项。

效果取决于配置写了什么：实验项目只写了一行 [JDBC](https://docs.oracle.com/javase/tutorial/jdbc/) 连接串和账号密码，提取结果就是这行明文。判断口径要记清：**能下载 heapdump 不算漏洞**，是配置把凭据交了出去，由此衍生的问题才算漏洞；若项目本就不放敏感配置，堆文件给了别人也无用——隐患不等于一定有洞。

修复就是在配置里把端点关掉：`management.endpoint.heapdump.enabled=false`、`management.endpoint.env.enabled=false`，重启后这两个地址直接不可访问。

## mappings 与 beans 把路由和类结构摊开

`mappings` 列出项目里所有访问地址，看到 `/hello`、`/user` 这类路径就能反推 controller 在做什么；`beans` 与类清单则能看出项目用过哪些类、引了哪些组件。若堆里出现 `Runtime` 这类命令执行常用类，或组件版本落在已知漏洞区间，信息泄漏就接上了后续利用链，展开见 [[Java 组件漏洞与不出网利用]] 与 [[第三方组件依赖挖掘]]。

## Swagger 的版本决定依赖、注解与访问路径

Swagger（springfox 实现）是实时接口文档生成工具，前后端分离项目靠它对齐接口。它随应用启动扫描 controller，把接口、参数、提交方式渲染成一个可交互页面。

| 版本 | 依赖 | 启动类注解 | 访问路径 |
|---|---|---|---|
| 2.x（2.9.2） | `springfox-swagger2` + `springfox-swagger-ui` | `@EnableSwagger2` | `/swagger-ui.html` |
| 3.x（3.0.0） | `springfox-boot-starter` | 不需要（写则为 `@EnableOpenApi`） | `/swagger-ui/index.html` |

Spring Boot 高版本还要配 `spring.mvc.pathmatch.matching-strategy=ant_path_matcher`，否则启动即报路径匹配错误。版本混用最典型的翻车是拿 2.x 的 `/swagger-ui.html` 去访问 3.x，页面必然打不开——先认版本，再谈路径。

## 接口清单就是测试清单：Try it out 与 Postman 批量跑

页面价值在于**把不知道存在的接口摆出来**：上传、查用户信息这类接口平时只能靠目录扫描去猜，Swagger 却把路径、参数名、请求方法、提交格式一并列出。

单个接口用页面上的 Try it out 直接提交，返回值与代码逻辑对照即可确认；接口上百上千时改用 Postman：Import → 粘贴文档地址（形如 `http://<靶机>/v2/api-docs`）→ 生成集合，再用 Runner 勾选批量发送，直接看返回摘要。批量结果分别落到未授权访问、文件上传、注入等测试点上，见 [[Swagger 接口文档泄露]] 与 [[API 接口安全与分类特征]]。

## 固定路径可被指纹识别，收敛只能靠访问控制

两套组件的路径基本不改：`/actuator`、`/swagger-ui.html`、`/swagger-ui/index.html`，扫描器命中即说明启用了对应组件，属 [[开发框架与组件指纹]] 的一部分。因此判断顺序是：先确认组件存在，再看是否鉴权，最后评估泄漏内容的利用价值。

教材认为，这两样都不是漏洞，修复归开发和运维：Actuator 收敛暴露列表、监控走独立端口并加认证；Swagger 在生产环境关闭或加访问控制，至少不能匿名可达。同类的信息泄漏还有 Druid 监控页，见 [[Swagger 与 Druid 泄漏]]；若泄漏出的接口本身没有鉴权，问题就转成 [[未授权访问]]。

## 实操踩坑

- 启动报端口占用：8080 被上个进程占着，换端口即可。
- 实验项目报 JDBC 连接错误：本地库没开，实验只看配置明文会不会进堆，不必真连。
- 下载 heapdump 返回 404：路径拼写错误。
- 提取工具一无所获：分析的是改配置前下载的旧堆文件，换新文件重跑。
- Swagger 页面打不开：先查端口与地址，再查版本对应的路径。

来源：第 39 天讲义；第 39 天视频笔记。相关：[[Swagger 与 Druid 泄漏]]、[[SpringBoot、MyBatis 与 Thymeleaf 注入]]、[[开发框架与组件指纹]]、[[未授权访问]]

[[安全|返回安全]]

![[安全概念索引#服务资产与责任归属|专题导航]]
