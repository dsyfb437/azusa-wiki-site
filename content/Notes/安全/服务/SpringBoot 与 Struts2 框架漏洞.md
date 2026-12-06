---
tags: [安全, 服务, 待核对]
---

# SpringBoot 与 Struts2 框架漏洞

SpringBoot 与 Struts2 框架漏洞指 J2EE 侧两条最常见的框架层攻击面：Struts2 的 OGNL 表达式注入，与 SpringBoot 生态里配置不当、第三方组件和框架本体带出的 CVE。

## 用 `.action` 后缀与 `%{#…}` 流量认出 Struts2

Apache Struts2 是 JavaEE 的 MVC 框架，漏洞从 2013 年报起，主线一直是 OGNL 表达式注入：用户输入被交给 OGNL 求值，表达式里即可触达 Java 运行时，形成远程代码执行。认资产看 URL 是否以 `.action` 结尾，测绘按 `.action` 检索能捞出一批界面停在早期的老系统；认攻击流量看 `%{#...}` 形态——百分号开头、内含 `#`、再嵌 Java 类名与括号。前者是告警与面试常问的特征，后者判断这一发是否真被求值。

## 两个 Struts2 洞的区间与手改包流程

CVE-2020-17530（S2-061）影响 2.0.0~2.5.25，CVE-2021-31805（S2-062）影响 2.0.0~2.5.29。2020 年那个工具只提示「存在但暂未提供利用」，只能换独立 PoC 脚本，`-u` 给目标、`-cmd` 给命令；翻源码看，本质是一个 `%{#...}` 的 OGNL 请求，只是被脚本包了一层。2021 年那个工具与现成 EXP 全失效，要搜 CVE 找别人贴的请求包手改：漏洞参数是 `name`，原请求没这个参数，GET 加上没反应，得改成 POST；命令在 payload 内层是 Base64，先 URL 解码再 Base64 解码拿原文，换成本地监听地址后反向 Base64 + URL 编码替回去，本地 `nc` 监听即收回连，目标一律写 `<靶机>`。

## SpringBoot 的三层攻击面：配置、组件、框架本体

配置层是 Actuator 端点暴露，heapdump 一类可以直接下载内存、从中翻配置与凭据，属部署问题，见 [[Actuator 与 Swagger 泄漏]]。组件层看 `pom.xml` 里引的包版本是否落在受影响区间；黑盒看不到依赖树，只能确认「这是 SpringBoot」再用工具盲打，白盒直接对号。框架层则是 Spring Framework 与 Spring Cloud Gateway 自身的洞。

## 组件引用即攻击面：logview 与 Spring Cloud Function

`spring-boot-actuator-logview` 的 CVE-2021-21234 是任意文件读取，影响 0.2.13 之前。请求 `/manage/log/view`，`filename` 给目标文件、`base` 给一串 `../` 上跳前缀，拼接后跳出日志目录，Linux 读 `/etc/passwd`、Windows 读 `C:\Windows\win.ini`。修复就是把依赖从 0.2.12 改成 0.2.13，Maven 重拉包后复测失效。

Spring Cloud Function 的 CVE-2022-22963 影响 3.0.0.RELEASE~3.2.2，函数路由端点把 `spring.cloud.function.routing-expression` 请求头当 SpEL 求值，写 `T(java.lang.Runtime).getRuntime().exec(...)` 即执行，机理见 [[SPEL 表达式注入]]。典型翻车是改 POST 后 body 为空，换多少端口都不回连；补一段提交数据就通。

## 改 Tomcat 日志写 JSP 与 Gateway 路由注入

CVE-2022-22965（Spring Framework，< 5.3.18 与 < 5.2.20）条件苛刻：JDK 9 及以上、Spring MVC、Tomcat war 部署。思路是改 Tomcat 的 access log 配置——`class.module.classLoader.resources.context.parent.pipeline.first.pattern` 与 `suffix`、`directory`、`prefix`、`fileDateFormat`——把 JSP 模板写进 `webapps/ROOT` 下的新文件再访问传参执行，访问形式为 `xxx.jsp?<口令参数>=<口令>&cmd=id` 这类结构。手工打常见文件写不进、GET 一发就没响应；可行路径是换自动化工具，再抓包对比 POST 与 body 结构。

CVE-2022-22947（Spring Cloud Gateway 3.1.x < 3.1.1、3.0.x < 3.0.7）三步：POST 创建路由，`Content-Type` 必须 `application/json`、body 里 SpEL 写 `Runtime.exec`；访问刷新路由的端点；GET 新路由取回显。照抄 POC 的包常卡住，按自己原始包重造、类型对才返 201。

## 黑盒盲打与白盒对号的分工

黑盒是确认框架后用综合工具按 CVE 逐个盲打，有回显即有洞；同一目标可能同时挂两个洞（实测 22963 与 22947 并存），换端口结果也会变，一个端口报「不存在」不代表干净。白盒是看依赖树里的包与版本直接锁 CVE，路径同 [[Java 反序列化与 SpringBoot 攻防]]；认框架的图标、响应头、报错页可复用到 [[开发框架与组件指纹]]。

来源：第 81 天讲义；第 81 天视频笔记。相关：[[SPEL 表达式注入]]、[[Actuator 与 Swagger 泄漏]]、[[Java 反序列化与 SpringBoot 攻防]]、[[开发框架与组件指纹]]

[[安全|返回安全]]

![[安全概念索引#组件与版本管理|专题导航]]
