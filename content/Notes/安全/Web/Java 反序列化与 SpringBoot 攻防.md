---
tags: [安全, Web, 待核对]
---

# Java 反序列化与 SpringBoot 攻防

Java 反序列化漏洞是 `readObject` 一类原生接口把外部字节流还原成对象时，沿着攻击者拼好的类链一路走到命令执行；SpringBoot 攻防则是 Actuator 端点被 `*` 全放行后带来的配置泄露、heapdump 内存提取与框架自身 CVE，两者的入手点分别是「选链」和「端点清单」。

## `ACED0005` 与 `rO0AB` 是同一截流量的两种样子

序列化是把 Java 对象转成字节流，反序列化是把字节流还原成对象。原生序列化数据以 `ACED0005` 开头，对整串再做一次 base64，在流量里就成了 `rO0AB` 开头。黑盒读不到源码，只能靠这两个特征在请求里认；白盒则直接看接口、函数和依赖有没有对输入做限制。凡是「拿到字节就还原对象」的位置都算入口，参数、cookie、上传文件的内容都可能是载体，所以这类漏洞在黑盒眼里常常等于不存在。更多接口与类的对应关系见 [[Java 原生反序列化]]。

## 三类原生入口各对应一个函数

- **Object**：`ObjectInputStream.readObject()` 读入即反序列化，`writeObject()` 写入即序列化；要还原的类必须实现 `java.io.Serializable`。本地靶场的入口参数是 `content`，服务端先 base64 解码再交给 `readObject`。
- **XML**：`XMLDecoder.readObject()`，payload 是 XML 文本，前面写对象结构、后面跟要执行的动作，换目标时只改动作那一段。
- **YAML**：`SnakeYaml` 的 `load()`，支持完整的 YAML 1.1 规范，能把文档直接映射成 Java 对象。

对 [JSON](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Global_Objects/JSON) 做[反[序列化](https://docs.oracle.com/javase/tutorial/jndi/objects/serial.html)](https://cheatsheetseries.owasp.org/cheatsheets/Deserialization_Cheat_Sheet.html)不算原生，走 fastjson、jackson 这类组件，用公开 POC 对版本去打（见 [[FastJson 反序列化]]）。两条线的区别很实际：原生要自己用工具生成 payload，组件是照版本挑 EXP。

## 选链只取决于项目里有没有这个库

生成工具是 ysoserial 及其图形化封装（在线生成平台、YAKIT 的 `YsoJava` 模块），生成时会列出每条链依赖的库与版本。链能不能用，只看目标 `pom.xml` 里的依赖：

- 项目里是 `commons-collections 3.2.1`，同族的链能打通；换一个不匹配的编号，提交后毫无反应，也没有报错；
- 选到项目里不存在的库，目标直接报 `ClassNotFoundException`，提示类名或 `serialVersionUID` 找不到；
- 依赖栏空白的 URLDNS 对任何项目都能用，但它只发起一次 [DNS](https://developer.mozilla.org/zh-CN/docs/Glossary/DNS) 请求，用来证明入口确实触发了反序列化，执行不了命令——这类只能带外取证的场景见 [[不回显带外通信]]。

Windows 下让 ysoserial 顺带自动 base64 会报错，只能先生成再自己编码；图形化工具本质是同一套代码换了个界面。

## JNDI 的版本规则会一票否决整条链

YAML 链常借 JNDI 完成远程加载（远程 class 文件或 LDAP 引用）。同一条 payload 在 JDK 1.8.0_112 上能弹计算器，把靶场换成 1.8.0_362 重启后毫无反应——不是工具坏了，而是 JNDI 的版本限制在起作用（见 [[JNDI 注入]]）。做法是本地 LDAP/RMI 服务的 JDK 版本与 `<靶机>` 保持一致，再逐条往下试；前几条失败、后一条成功是常态。

## Actuator 的暴露面里只有两个端点值钱

引入 `spring-boot-starter-actuator` 后，端点能否访问由配置决定：`management.endpoints.web.exposure.include=*` 就是全部暴露。检查清单上的条目很多，实操只盯两个：

- `env`：能搜到 `dataSource` 之类配置项和密码关键字，但页面上显示的常被截断；
- `heapdump`：可以直接下载整个堆内存文件，离线分析才拿得全。

白盒两步：全局搜 `actuator` 确认依赖，再看配置里的暴露项是不是 `*`；修复就是把 `env`、`heapdump` 设为 `false`。即使没扫到泄露，也可以按固定路径直接盲测端点（见 [[Actuator 与 Swagger 泄漏]]）。

## heapdump 有自动化与全量索引两条路

两个工具都要用 JDK 1.8 运行，其他版本可能起不来。

- **自动化提取**：JDumpSpider 一类，按内置规则直接吐出数据源、Redis、AK/SK、模糊的用户信息。快，但规则写死，漏了什么不会提醒。
- **自定义提取**：heapdump_tool 一类，先选全量索引把内容都过一遍，再搜 `password`、`accessKey`、`getFile`、`getIP`、`getUser` 这类关键字，从内存里捞出 JDBC 串、接口地址和遗留 IP。

捞到的凭据既是横向入口，也常反过来决定后面该选哪条链。

## 泄露反哺利用，框架 CVE 检测是另一条腿

- **基于泄露的利用**：工具读取 `env` 或 heapdump 里暴露的类，判断这些类上出现过哪些已知漏洞；命中 JNDI 类接口后要自建 LDAP 服务，逐条试链，成功的落点是内存马（见 [[内存马]]），再用冰蝎 4.0 连上去管文件——写明版本是因为 3.0 连不上。
- **框架 CVE 检测**：SpringBoot-Scan 一类，`-u` 扫地址、`-f` 对单个漏洞做利用；内置的多是 Spring Cloud Gateway 相关 CVE，目标没有这个微服务组件时一律报「不存在」。两条腿都得走，一条不通不代表没洞。

## 黑盒先认框架，再用流量补全路由

黑盒识别看两处：favicon 图标是不是 SpringBoot 默认的，默认错误页的样式与关键字对不对。确认框架之后，Actuator 的路径是固定的，直接扫就行。更省事的是 Burp 插件 APIKit：流量过一遍，它自动列出接口、SpringBoot 路由和 Actuator 路径。抓不全多半是证书或代理没配好，不是插件失灵。

来源：第 68 天讲义；第 71 天视频笔记。相关：[[Java 原生反序列化]]、[[JNDI 注入]]、[[Actuator 与 Swagger 泄漏]]、[[内存马]]

[[安全|返回安全]]
