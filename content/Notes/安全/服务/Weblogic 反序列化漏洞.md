---
tags: [安全, 服务, 待核对]
---

# Weblogic 反序列化漏洞

Weblogic [反[序列化](https://docs.oracle.com/javase/tutorial/jndi/objects/serial.html)](https://cheatsheetseries.owasp.org/cheatsheets/Deserialization_Cheat_Sheet.html)漏洞，指 Oracle WebLogic Server 在 T3、IIOP 协议上把对端数据还原成 Java 对象时不做类型校验，攻击者送入现成的 gadget 链即可在服务端执行命令；默认 7001，编号以 CVE 成串出现，实战多靠工具批量打。

## 7001 一个端口同时挂 HTTP、T3 与 IIOP

认目标先认端口。WebLogic 默认监听 7001，访问 `http://<靶机>:7001/` 常返回 404 报错页，讲义把这种「404 加报错内容」当它的典型特征；指纹插件常探不出，就靠端口号加返回页判断，补充手段见 [[Web指纹识别]]、[[端口扫描与协议识别]]。

同端口还挂 T3 与 IIOP。T3 是 Oracle 对 RMI 的私有改造，发一段带版本与请求头的握手，回包以 `HELLO:` 开头并跟版本号，说明 T3 在听。IIOP 走 CORBA，要用 `weblogic.jndi.WLInitialContextFactory` 配 `iiop://<靶机>:7001` 去连，只有 WebLogic 自带 JNDI 客户端认。不少入口只在其中一种协议上通，报「不存在」时先换协议再换编号。

## 序列化入口在 T3 的入站对象流

T3 请求体本身就是 Java 序列化流。服务端用 `ObjectInputStream` 还原 `weblogic.rjvm` 一侧的对象，还原点就在 `InboundMsgAbbrev`、`ServerChannelInputStream` 读对象处。CVE-2015-4852 是这条入口第一例，直接吃 commons-collections 的 `ChainedTransformer` 链；官方按类名封堵后，CVE-2016-0638、CVE-2016-3510 在链外再包一层 `StreamMessageImpl` 或 `MarshalledObject`，让黑名单看不到里面的类。同一入口换层包装就是一条新编号，这是这串 CVE 的主线；[[Java 原生反序列化]] 是同一种机制在普通应用里的形态。

另有一支不走 Java 序列化：CVE-2017-10271 在 `wls-wsat` 组件（`/wls-wsat/CoordinatorPortType`），CVE-2019-2725 在 `wls9_async_response`，均用 XMLDecoder 还原请求体。严格说不是 Java 序列化，但同属无条件还原对端对象，讲义一并收在此名下。

## 三条链分别绕不同的过滤层

- **原生 gadget 链**：classpath 带 commons-collections 时，`InvokerTransformer` 反射到 `Runtime`，直接塞进 T3。构造见 [[原生反序列化与 CC 链]]。
- **JRMP 中转**：链上只用 `java.rmi.server.UnicastRef`、`RemoteObjectInvocationHandler` 这类 JDK 自带类，执行发生在攻击者另起的 JRMP 服务端，目标只按引用回连；讲义在这批编号后都标了 JRMP。这类复现要先在本机起监听，收不到回连说明链没进去。
- **JNDI 引用**：CVE-2023-21839 把请求体换成指向外部 LDAP/RMI 的引用对象，由目标自己 `lookup`。机制与 [[JNDI 注入]] 同源，差别只在入口是 T3/IIOP 而非 HTTP 参数。

选链看目标 classpath，不看 CVE 编号：同一编号换个环境可能就报「不存在」，换条链反而通。

## 讲义清单按入口分组读

| 入口 | 代表编号 | 要点 |
|---|---|---|
| T3 入站对象流 | CVE-2015-4852、CVE-2016-0638、CVE-2016-3510、CVE-2018-3191 | 原生 CC 链；0638 与 3510 靠包装类绕黑名单 |
| T3 加 JRMP | CVE-2017-3248、CVE-2018-2628、2893、3245、3252 | 送 `UnicastRef`，本机起 JRMP 收执行 |
| T3/IIOP 加 JNDI | CVE-2023-21839 | 引用对象指向外部 LDAP/RMI |
| T3 加 Coherence | CVE-2020-2555、CVE-2020-2883 | 组件内 `ChainedExtractor`、`MvelExtractor` |
| 控制台与上传 | CVE-2020-14882、CVE-2018-2894 | 鉴权绕过（需配 14883）、测试页上传 |

讲义把 CVE-2020-2551 标作 JRMP，公告实为 IIOP，按公告为准。

## 图形化工具走完检测到内存马

环境起好后（7001 映射到宿主高位端口），用公开的 WeblogicTool 一类工具：知道编号就直接选，不知道就全量检测；报「存在」后先执行 `whoami` 式命令确认不是误报，再写内存马：填请求地址与密码，客户端测试连接，连上即维持。

两个坑都出在等与版本上：检测长时间无响应像卡死，是单洞检测本身耗时，按编号针对性测或多环境并行；连续几个环境报「不存在」，是版本或补丁不匹配，换编号换环境再测。

教材认为这类老组件编号太多，不必逐个手工复现，能力早已集成进工具；要带走的是知道用哪个工具、哪个编号。

## 补丁封类封不住入口

WebLogic 的修法始终是给反序列化加类黑名单：封一个类，绕一层包装，2015 到 2023 的编号因此没断过。实践中常按这个结论处理——只要 7001 对不可信网段开 T3，就按有洞对待，不必等匹配到具体编号。

收口三件事：别把 7001 暴露到外网，用连接筛选器 `weblogic.security.net.ConnectionFilterImpl` 按来源网段放行、其余 deny；关掉不用的 T3/IIOP 通道，删 `wls-wsat`、`uddiexplorer`、`console` 之类应用并改控制台口令；跟 Oracle 的 CPU 补丁。权限落地后的内存马查杀见 [[内存马]]。

来源：第 80 天讲义；第 80 天视频笔记。相关：[[中间件解析漏洞与弱口令]]、[[Jenkins 与 Jetty 组件漏洞]]、[[JNDI 注入]]、[[原生反序列化与 CC 链]]

[[安全|返回安全]]
