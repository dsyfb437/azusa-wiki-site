---
tags: [安全, 代码审计, 待核对]
---

# FastJson 反序列化

FastJson 反序列化指 fastjson 解析 JSON 时，`@type` 会把指定类载入并调用它的 get/set，让外部输入一路接到 JNDI `lookup` 上，最终兑现为命令执行。

## `@type` 把解析变成「载类 + 调 get/set」

1.2.24 及以前对 `@type` 指向的类不做任何校验，写什么就载什么。先用自定义类做对照实验：JSON 里有几个字段，就执行几组 get/set；没赋值的字段只执行 get。这条规则是后面所有链的立足点——链本身不制造调用，只是让目标类自己的方法去干活。

由此可推出两条硬约束：

- **键名不能改**。`dataSourceName`、`autoCommit` 对应的是目标类里现成的方法，改一个字就接不上，链当场断。
- **类必须已在 classpath 中**。`@type` 不是远程加载，只能挑项目依赖与 JDK 自带的类；这也是「不出网」利用的出发点，见 [[Java 组件漏洞与不出网利用]]。

实验里另有一个自定义类例子：写一个字段 `cmd`、在 set 方法里调 `Runtime.exec` 的类，`@type` 指过去就能带起命令。它证明的是「set 里有什么就能干什么」，不是通用打法——真实目标不会自带这种类，所以 1.2.24 的记录里用的是 JDK 自带的类。

## JdbcRowSetImpl：从 setAutoCommit 走到 JNDI lookup

初代 POC 只用三个键：

| 键 | 取值 | 落到的方法 |
|---|---|---|
| `@type` | `com.sun.rowset.JdbcRowSetImpl` | `TypeUtils.loadClass` 载类 |
| `dataSourceName` | `ldap://<靶机>:1389/<后缀>` | `setDataSourceName` 存进字段 |
| `autoCommit` | `true` | `setAutoCommit` 触发 `connect` |

链的走向是：`JSON.parseObject` → `parse` → key 与 `@type` 常量比对（相等才进分支）→ `loadClass` → 反序列化处理类 `ObjectDeserializer` → `setDataSourceName` → `setAutoCommit` → `connect()` → `lookup(getDataSourceName())`。`lookup` 的参数正是 `dataSourceName` 的值，[[JNDI 注入]] 因此成立，危害止于远端类加载后的命令执行。

这条链常被记作 CC 链，但实际用的是 JDK 自带的 `com.sun.rowset` 类，与 CommonsCollections 无关；真正的 CC 链另见 [[原生反序列化与 CC 链]]。

## 1.2.25 起：autoType 开关、黑白名单与 L/; 绕过

1.2.25-1.2.41 加了 denyList 黑名单（约 21 条，`com.sun.rowset` 在列）与 acceptList 白名单，并把 `autoTypeSupport` 默认置为关闭。旧 POC 会在 `checkAutoType` 里命中黑名单直接抛异常。

要打通得同时凑两个条件：

1. 代码里打开开关：`ParserConfig.getGlobalInstance().setAutoTypeSupport(true)`；
2. 类名写成 `L` 开头、`;` 结尾，例如 `Lcom.sun.rowset.JdbcRowSetImpl;`。

原因是校验与加载分两步：黑名单比的是带 `L`、`;` 的字符串，自然比不中；随后 `loadClass` 按「`L` 开头、`;` 结尾」的规则做 substring，把这两个字符去掉，类名还原成原样，链继续往下走。只加字符不开开关也不行——黑名单过后还要过白名单，直接抛 `autoType is not support`。

后续几个小版本是在同一处打补丁、又在同一处被绕：

- 1.2.42 改成先剥掉 `L`/`;` 再比黑名单，于是双写 `L`、双写 `;` 又还原成原样；
- 1.2.43 加了「以 `LL` 开头即抛异常」的判断，但 `loadClass` 对 `[` 也有特殊处理，前面加 `[` 仍能过；
- 1.2.44 把「`[` 开头或 `;` 结尾一律抛异常」写死，这条路才封上。

## 1.2.47 通杀：先用 java.lang.Class 把类塞进缓存

1.2.25-1.2.47 有一条不依赖开关的写法：JSON 里放两个键，`a` 的 `@type` 是 `java.lang.Class`、`val` 指向要用的目标类，`b` 才是真正的目标类。原理是全局缓存 `mappings`（`ConcurrentMap`）：`addBaseClassMappings()` 与 `loadClass()` 会把类写进 map，而 `java.lang.Class` 由 `MiscCodec` 处理，能把任意类加载进 `mappings`；第二段解析同名类时 `checkAutoType` 直接从 map 取，不再比黑名单，所以开关开着、关着都能打。

再往上：1.2.62-1.2.67 不再把恶意类写进缓存；1.2.68 改用期望类 `AutoCloseable` 绕过；1.2.72-1.2.80 换成 `Throwable` 的子类；1.2.68 起另有 `safeMode` 作兜底。

## 动态调试：断点下在解析入口，别点「跳出」

环境是 IDEA + Maven，`pom.xml` 引 `com.alibaba:fastjson:1.2.24`，刷新后 External Libraries 里能看到该版本；JDK 选 1.8.0_112，版本太高后面 JNDI 那一步会失败。解析入口有 `JSON.parse` 与 `JSON.parseObject` 两个，写哪个都能触发，因为其中一个内部会调到另一个。跟链前先把问题定成三个：为什么触发反序列化、POC 为什么必须这样写、最后为什么能执行命令。

- 断点下在解析入口，用 Debug 启动；直接 Run 会一跑而过，断点等于没下。
- 单步跟，不要点「跳出」——跳出去等于放行后面全部代码，整条链一次跑完，只能重开一遍。
- 跟到 `connect` 里的 `lookup` 时，把那两行单独抄进一个类执行，可以确认触发点就在 `lookup`；地址写 `ldap://<靶机>:1389/<后缀>`。
- 源码对不上是常事：搜不到方法，多半是下成了高版本源码，或者在 1.2.24 的工程里找 1.2.28 的代码。

## 审计顺序：先定版本，再找可控的解析点

白盒顺序固定：先从 `pom.xml` 或依赖树确认 fastjson 版本，再搜 `JSON.parseObject`、`JSON.parse` 找解析点，然后判断参数是否来自请求（请求体原样透传的 JSON 字符串最典型）。版本落在影响范围内、输入可控、又没有开 `safeMode`，三条齐了才算可能。黑盒特征很弱，只能凭请求体是 JSON、报错里带 fastjson 字样去猜，教材认为这类组件漏洞主要靠白盒确认。

加固落在两处：升到 1.2.83 以上或开启 `safeMode`；不把外部 JSON 直接解析成 `Object`，需要多态时用 `ParserConfig` 的 `addAccept` 加显式白名单。

来源：第 122 天讲义；第 129 天视频笔记。相关：[[JNDI 注入]]、[[原生反序列化与 CC 链]]、[[第三方组件依赖挖掘]]、[[Java 组件漏洞与不出网利用]]

[[安全|返回安全]]

![[安全概念索引#解析器与对象构造|专题导航]]
