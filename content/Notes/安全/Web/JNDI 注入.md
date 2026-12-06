---
tags: [安全, Web, 待核对]
---

# JNDI 注入

JNDI 注入不是一种独立漏洞，而是 Java 命名与目录接口（JNDI）被滥用后形成的一条利用通道：`InitialContext.lookup()` 的入参一旦外部可控，目标就会按远端 RMI 或 LDAP 服务的指引装载类并执行代码，最终兑现成 [[RCE 代码与命令执行]]。

## lookup 的可控入参才是注入点

[JNDI](https://docs.oracle.com/javase/tutorial/jndi/) 是 Java 为应用查找用户、机器、对象、服务等资源准备的统一接口，底下挂着 [DNS](https://developer.mozilla.org/zh-CN/docs/Glossary/DNS)、[LDAP](https://www.rfc-editor.org/rfc/rfc4511)、CORBA、RMI 等服务，实战只关心 LDAP 与 RMI——只有这两个能把「查找」变成代码执行。

触发点的代码往往短到看不出危险：取 `InitialContext`，把地址拼成字符串，交给 `lookup(<地址>)` 查找。地址形如 `ldap://<靶机>:1099/<后缀>` 或 `rmi://<靶机>:1099/<后缀>`。判断只看一件事：`lookup()` 的入参是否来自请求参数、配置项或反序列化字段。

难认的是间接调用方——它们把 JNDI 藏在反序列化链的末端：

- RMI 方向：`com.sun.rowset.JdbcRowSetImpl.execute()`、`org.springframework.transaction.jta.JtaTransactionManager.readObject()`、`javax.management.remote.rmi.RMIConnector.connect()`、`org.hibernate.jmx.StatisticsService.setSessionFactoryJNDIName(String)`；
- LDAP 方向：`InitialDirContext.lookup()`、Spring 的 `LdapTemplate.lookup()` 与 `lookupContext()`。

教材认为 JNDI 没有黑盒特征，看不出也猜不到，只能白盒全局搜 `lookup`、`InitialContext`、`JndiName` 一类关键字，再沿参数回源。要真正打成 RCE，还得三个条件同时成立：`lookup` 入参可控、目标能访问到监听端、JDK 版本与依赖满足后文条件；缺一条都打不通。

## Naming Reference：从远端取回一个 class

Naming Reference 允许把对象以 `Reference` 形式绑定在命名服务上，查找时由 `ReferenceFactory` 按 `className` 与 `codebase` 还原对象。攻击面就在这两个字段：`codebase` 指向可控的 HTTP 服务，目标 `lookup` 后下载对应 class 并触发其静态块或构造方法，效果等同于远程加载一份代码文件，与 [[文件包含]] 中的远程包含同类。

RMI 与 LDAP 各有一条通往同一效果的路：RMI 由注册表返回 `Reference`，目标按 codebase 远程加载工厂类；LDAP 则在条目属性里指定 `javaClassName` 与 `javaCodeBase` 配合远程工厂，或直接放入 `javaSerializedData` 走本地反序列化。协议列表里的 DNS 只能用于带外确认，CORBA 实践基本不碰。

## JDK 版本是第一条天花板

版本号先换算：`1.8.0_112` 即 8u112，`17.0.5` 即 17u5；判断「高版本」看 u 后面的序号，不是前面的主版本。

| 协议 | 关闭的属性 | 可用区间 |
|---|---|---|
| RMI | `com.sun.jndi.rmi.object.trustURLCodebase`、`com.sun.jndi.cosnaming.object.trustURLCodebase` | 8u113 及以下 |
| LDAP | `com.sun.jndi.ldap.object.trustURLCodebase` | 8u191 及以下 |

属性默认值改为 `false` 后，只禁止从远程 codebase 加载工厂类，本地类加载不受限——这一点是后面所有绕过手法的立足点。失效现象很一致：请求发出去了、监听端也收到连接，命令就是不执行；payload 与代码都没写错，是版本越界。版本界线各处标注并不统一（另有 RMI 8u121、LDAP 8u182 的说法），以目标环境实测为准。

更容易看错的是对象：卡住的常是目标应用打包时自带的 JDK（例如项目内置 1.8.0_36），而不是攻击机或宿主的版本。有案例把项目的 JDK 从 1.8.0_36 换成 1.8.0_112，同一个包立刻打通。

## 三种触发模式：远程引用、本地引用与反序列化

拿到地址之后，触发方式按依赖来源分三类，高版本只剩后两类：

1. **远程引用模式**：靠 JDK 版本，即上一节的 `Reference` 加远程 codebase，版本一过就不成立；
2. **本地引用模式**：靠目标项目里的 jar。依赖自带的类可被反射调出并完成命令执行，Tomcat、Groovy 一类依赖是公开分析文章里最常被点名的；
3. **反序列化模式**：靠 gadget 链。LDAP 条目的 `javaSerializedData` 填一段序列化数据，目标本地存在可用链时反序列化即触发，[[原生反序列化与 CC 链]] 中的 CC 链是最常见的载体。

后两种本质相同，都看依赖包，区别只是一个用包自身特性、一个用包里的链。所以高版本绕过不是找 JDK 的缝，而是找目标依赖的缝（[[Java 组件漏洞与不出网利用]]）。

## 绕过实操与依赖归属的验证

LDAP 侧走链的流程：用反序列化工具生成命令执行 payload，Base64 编码后去掉换行压成一行，写进 LDAP 条目的 `javaSerializedData`；起服务监听 1099，把 `ldap://<靶机>:1099/<后缀>` 填进可控处。RMI 侧多为本地引用，换的是「用哪个依赖包的利用代码」，通常只改其中执行命令的位置。

验证依赖到底在谁身上，最有效的办法是把漏洞代码与利用代码拆成两个工程：A 放漏洞代码，B 放利用代码。A 引入 `commons-collections` 时链能打通，注释掉 A 的依赖后立刻失效，B 里怎么补都没用。同理，目标装了 Tomcat 依赖仍打不通，说明触发模式没对上，而不是依赖不够。

## 组件利用中的模式匹配

JNDI 只解决「通道」，能不能打通还看漏洞成因匹配哪种模式：

- [[FastJson 反序列化与 JNDI 注入]] 与 [[Shiro 反序列化]] 本质上都是反序列化漏洞，只能用链模式，payload 末端那段 `ldap://` 地址就是 JNDI 入口；
- [[Log4j2 日志注入]] 由 `${jndi:ldap://...}` 直接触发，属于 `lookup` 入参可控，与组件版本和是否出网强相关；
- 反序列化漏洞上即使目标装了 Tomcat 依赖也可能不灵，因为依赖包特性调用与反序列化的触发点不同，三种模式不可互换。

因此排查顺序是：先看目标 JDK 是否越过两条线，再翻 `pom.xml` 或 `lib` 目录清点可用依赖，最后按漏洞成因选模式；不出网时退回带外确认与写文件判断（[[不回显带外通信]]）。

来源：第 67、126 天讲义；第 67、126 天视频笔记。

## 关联

- **前置** [[Java 反序列化与 SpringBoot 攻防]]：间接调用方常藏在链末端，如 `JtaTransactionManager.readObject()`；该篇列了 `readObject`、`XMLDecoder` 三类入口与按依赖挑 ysoserial 链的规矩，先确认入口能还原对象，本篇的 `lookup` 才有落点。
- **前置** [[原生反序列化与 CC 链]]：LDAP 条目的 `javaSerializedData` 要落到目标本地现成的链上才触发，该篇把 `InvokerTransformer.transform` 与 `TransformedMap.checkSetValue` 的串法讲透，用前先按依赖包确认链在不在。
- **特例** [[FastJson 反序列化与 JNDI 注入]]：`@type` 指向 `JdbcRowSetImpl` 时，`dataSourceName` 被当作 JNDI 地址、`autoCommit` 一赋值就调到 `lookup`，本篇的通道接到 JSON 入口就是这副骨架，只换远程类名与回连地址两处。
- **特例** [[Log4j2 日志注入]]：`${jndi:ldap://…}` 写进 `logger.error` 的消息里，由 Lookup 在格式化之后对整条消息求值，2.15.0 只关掉消息查找、2.16.0 才移除，正属本篇所说 `lookup` 入参可控。
- **后续** [[Java 组件漏洞与不出网利用]]：JDK 越过 8u113、8u191 两条线后远程 codebase 拉不到类，或目标干脆不出网，就得按该篇换本地 gadget，靠带外、写文件、回显三条信道把结果带出来。

[[安全|返回安全]]

![[安全概念索引#解析器与对象构造|专题导航]]
