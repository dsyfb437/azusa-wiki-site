---
tags: [安全, 开发, 待核对]
---

# FastJson 反序列化与 JNDI 注入

FastJson `@type` 反序列化与 JNDI `lookup` 串成一条 RCE 链：外部 JSON 决定实例化哪个类，再经 RMI/LDAP 拉取 class 执行（[[FastJson 反序列化]]、[[JNDI 注入]]）。

## `@type` 是入口：带类名序列化，按类名反序列化

FastJson 是阿里开源的 JSON 与对象互转库：`JSON.toJSONString(u)` 把对象写成 JSON，`parseObject(exp, User.class)` 反向还原。开关是 `JSON.toJSONString(u, SerializerFeature.WriteClassName)`，输出多一个 `@type` 字段，值是完整类名；反序列化读到它就去实例化那个类，而非调用方声明的 `User`。`WriteClassName` 并不是攻击开关，它只是把组件本来就认的 `@type` 能力显示出来，危险在于服务端解析时同样认这个字段。造对象走反射，字符串相当于 `Class.forName` 的入参（[[Java 反射机制]]）。类名来自报文，等于「跑哪段代码」由提交者决定：把 `@type` 换成测试工程自己写的类，`parseObject` 一跑就进了该类的构造与 setter。

## `autoType` 的校验强度决定版本能不能打

`@type` 能否落地取决于 autoType。1.2.24 几乎没有校验，任意类名都能实例化；之后加了 `ParserConfig` 黑白名单、`autoTypeSupport` 默认关闭，1.2.68 起又有 `safeMode`。教材的说法是 1.2.80 附近仍有链、1.2.83 之后公开绕过基本收敛——复现挑老版本，评估资产先看依赖版本。要注意只关 `autoType` 并不够，黑名单历史上被绕过多次，升版本比留开关可靠。

## JNDI 是出口：`lookup` 把远程 class 拉进本地

JNDI 是 Java 自带的命名与目录接口，把 RMI、LDAP、CORBA、DNS 统一到一套客户端 API 下。被利用的是远程加载能力：`new InitialContext().lookup("ldap://<靶机>:1389/Test")` 或 `rmi://<靶机>:1099/Test`，服务端返回 `Reference`，客户端按 `classFactoryLocation` 下载并实例化 class；内容由搭服务的人决定，等于远程执行代码。教材演示的 LDAP 端口是 1389，常规为 389。

`Reference` 三个参数决定链路：`className` 是远程加载用的类名，`classFactory` 是加载后要实例化的类名，`classFactoryLocation` 提供 class 地址（http/file/ftp）。服务端先在 1099 起注册表（`createRegistry`），把名称 `bind` 到包装后的 `Reference`，客户端 `lookup` 该名称即可取回。手工路线固定为：写类 → `javac` 编译 → class 放进网站目录 → 生成指向该地址的 RMI/LDAP 服务 → 客户端触发，地址末尾写类名、不带 `.class`。工具只做自动化：`-C` 指定命令、`-A` 绑定回连地址；`marshalsec` 的 `LDAPRefServer`、`RMIRefServer` 用 `#类名` 指加载哪个类。

这条出口要求目标能主动访问攻击者的 [HTTP](https://www.rfc-editor.org/rfc/rfc9110) 服务与 RMI/[LDAP](https://www.rfc-editor.org/rfc/rfc4511) 端口，class 才拉得回来；不出网的环境里 [JNDI](https://docs.oracle.com/javase/tutorial/jndi/) 走不通，只能换成本地已有的 gadget（[[Java 组件漏洞与不出网利用]]）。

## payload 为什么认准 `JdbcRowSetImpl`

反序列化只负责「调哪个类」，要落到 `lookup` 还得找自身就调 `lookup` 的类：RMI 侧有 `com.sun.rowset.JdbcRowSetImpl`，LDAP 侧有 `InitialDirContext.lookup()`、Spring 的 `LdapTemplate.lookup()`。其中 `JdbcRowSetImpl` 最直白：`dataSourceName` 被当成 JNDI 地址，`autoCommit` 一旦赋值就触发 `connect()`，等于替你调了一次 `lookup`。骨架因此固定为「`@type` 指向该类 + `dataSourceName` 填 `rmi://<靶机>:1099/xxx` + `autoCommit` 置真」。这些类名是固定的一批——攻击者写不进目标代码，只能挑目标 classpath 里确实存在的类，payload 随组件与版本调整。

## JDK 的版本闸门与实测边界

| 门槛 | 改动 | 后果 |
|---|---|---|
| 6u45、7u21 | `java.rmi.server.useCodebaseOnly` 默认 `true` | 禁远程 codebase，只走 CLASSPATH 与 JVM 指定路径 |
| 6u141、7u131、8u121 | `com.sun.jndi.rmi.object.trustURLCodebase` 默认 `false` | RMI、CORBA 失效，只剩 LDAP |
| 6u211、7u201、8u191 | `com.sun.jndi.ldap.object.trustURLCodebase` 默认 `false` | LDAP 的远程 codebase 也被关 |

实测与方向吻合：同一条 payload 在 8u112 稳定成功，8u362 只剩报错；JDK 11、17 上 RMI 已不通，LDAP 部分组合仍能弹。带绕过模块的工具能过 LDAP 却过不了 RMI，换干净工具才复现出版本边界。同一份 FastJson payload 换到 8u362 后连带绕过的地址也失效：教材认为入口不同，FastJson 链的绕过与原生 `lookup` 写法不通用。高版本绕过的方向也不再依赖远程 codebase，而是让服务端返回本地已有的类或数据，借目标自己的类库落地。

## 判断、踩坑与收敛

- 黑盒：提交畸形或带 `@type` 的 JSON，看报错页是否露出 `com.alibaba.fastjson`，再用 DNS 出网检测确认解析真的发生。
- 白盒：先看 `pom.xml` 的 fastjson 版本，再全局搜 `parseObject`、`JSON.parse` 的调用点，顺参数来源找可控位置。
- 环境敏感：请求到了、class 也能下载，客户端就是不执行、进程卡住不报错，换工程即通；工具重生成地址后旧 payload 必然无反应。
- 排查线索：请求参数或日志里出现 `jndi:`、`ldap://`、`rmi://`，或 JVM 抛出远程加载 class 相关的异常，基本可以按这条链回溯。
- 收敛：升到 1.2.83 以上或迁 fastjson2，开 `safeMode`；JVM 保持 `trustURLCodebase=false`，网络侧禁止业务机主动外连 RMI/LDAP 端口。

来源：第 36、37 天讲义；第 36、37 天视频笔记。相关：[[FastJson 反序列化]]、[[JNDI 注入]]、[[Java 反射机制]]、[[Log4j2 日志注入]]

[[安全|返回安全]]

![[安全概念索引#解析器与对象构造|专题导航]]
