---
tags: [安全, 代码审计, 待核对]
---

# 原生反序列化与 CC 链

原生反序列化与 CC 链，指 Java 原生反序列化中借 Commons-Collections 的 `Transformer` 与装饰 Map 把反射调用串成链，最终执行命令或加载字节码的利用方式；CB 链与 ysoserial 各链同属一套模型。

## 先定执行点，再往上找 readObject 入口

一条链拆成三个角色：

- **执行点（sink）**：负责执行命令、代码或文件操作，决定危害，CC 链里是 `InvokerTransformer.transform`。
- **调用链（gadget）**：入口与执行点之间互相调用的方法，负责承上启下，如 `TransformedMap.checkSetValue`、`MapEntry.setValue`。
- **入口点（source）**：重写了 `readObject(ObjectInputStream)` 的类，反序列化读对象时由 JVM 自动调用。

分析时从前到后读，挖链时从后往前推。找入口的判据很干脆：一直「查找用法」往上走，某个方法一旦出现在某个类的 `readObject` 里，入口就找到了，链到此为止。先找执行点而不是先找入口，是因为没有危险动作的链跟到底也没意义。跟链要同步记录每步的前置条件——参数是否取自可控属性、字段是否 protected、对象能否序列化——不记就会越跟越乱。

## CB 链收在 TemplatesImpl 的字节码加载

CB 链靠 commons-beanutils 把执行点接到 TemplatesImpl：`BeanComparator.compare` 经 `PropertyUtils.getProperty` 读到 `outputProperties`，进入 `TemplatesImpl.getOutputProperties()`，再转入 `newTransformer()` → `getTransletInstance()` → `defineTransletClasses()` → `TransletClassLoader#defineClass()`。`defineClass` 加载的是塞进私有字段 `_bytecodes` 的字节流，`_name` 必须非空，`_tfactory` 也要通过反射赋好。链尾传进去的其实是一个 `.class` 文件：自己写类、编译、读成字节流再编码替换进去，就是一次字节码加载，这也是它与 [[FastJson 反序列化]] 复用同一落点的原因。加载本身不是漏洞，危害来自字节流可控。

## InvokerTransformer 把一行反射拆成可序列化字段

执行点的核心方法签名是 `transform(Object input)`，内部等价于 `input.getClass().getMethod(iMethodName, iParamTypes).invoke(input, iArgs)`。原本一行 `Runtime.getRuntime().exec(...)` 被拆成拿类、取方法、传参三步，`iMethodName`、`iParamTypes`、`iArgs` 都是普通字段，能跟着对象一起序列化——这一点是关键，`Runtime.getRuntime()` 的返回值不可序列化，直接写进链里不行，反射却允许把方法名与参数当字符串传。断点里可见 `input` 是 `Runtime` 实例、`iMethodName` 是 `exec`、`cls` 是 `Runtime.class`；`input` 为空会直接抛异常。

## 从 checkSetValue 上溯：MapEntry 与 TransformedMap 的父子关系

`TransformedMap.checkSetValue` 拿成员变量 `valueTransformer` 做 transform，该字段是 protected，只能用 `TransformedMap.decorate(map, null, transformer)` 赋值。两个常见卡点：只写 `decorate` 不会执行，它只是存字段，`checkSetValue` 没人调；`MapEntry` 的构造器是 protected，不能直接 new，只能 `map.entrySet().iterator().next().setValue(...)`，此时 `parent` 已被赋成 TransformedMap，`setValue` 里才会调到 `parent.checkSetValue`。

继续往上，找到实现 `Serializable` 且重写 `readObject` 的类（TransformedMap 版 CC1 是 JDK 的 `AnnotationInvocationHandler`），让它的成员变量指向构造好的 `TransformedMap`，链就闭合。IDEA 里「查找用法」搜不到 `readObject` 里的调用，多半是该 jar 源码没下载，不是链不存在。

## 用 Transformer 数组拼出能序列化的完整链

要让整条链能序列化，执行点就不能直接把 `Runtime.getRuntime()` 的返回值当 `input`，改成把反射拆进 `ChainedTransformer` 的数组，前一步输出即后一步的 `input`：`ConstantTransformer(Runtime.class)` → `InvokerTransformer("getMethod", ...)` 取 `getRuntime` → `InvokerTransformer("invoke", ...)` → `InvokerTransformer("exec", ...)`。选 `getMethod` 与 `exec` 是因为参数形态简单：前者收方法名加参数类型，后者只收一个字符串。动态调试逐步观察 `input` 从 `Runtime.class` 变成实例、方法名换成 `invoke`、参数落成命令；序列化再反序列化读回仍能复现，这条链才算验证完成。

## LazyMap 与 ysoserial 七条链的差别

ysoserial 的 CC 链有七条，第一条与手写链几乎一致，唯一差别是中间走 `LazyMap.get` 而非 `checkSetValue`：`readObject()` → `Map(Proxy).entrySet()` → `AnnotationInvocationHandler.invoke()` → `LazyMap.get()` → `factory.transform()`。`get` 里对 `factory` 调 `transform`，与 `checkSetValue` 里对 `valueTransformer` 调 `transform` 属同一类落点。第 2、3、5、6、7 条执行点相同，差异在入口点与中间某个类（如第 5 条经过 `TiedMapEntry` 的 `get`）。依赖只需 commons-collections（3.1 或 3.2.1），commons-beanutils 1.8.3 常被一起引入但非必需。工具生成是把「选链编号 + 命令」固化成二进制序列化体，投喂给真正走到 `readObject` 的入口才算验证，构造过程仍是上面几步。

## 入口形态决定链的适用范围

同一执行点在不同框架里入口不同：Shiro 仍走原生 `readObject`，见 [[Shiro 反序列化利用链]]；FastJson、Jackson 的入口在 JSON 解析流程里，不经过 `readObject`。入口还受 JDK 版本约束：`AnnotationInvocationHandler.readObject` 从 8u71 起被改写，依赖它的 CC1 在更高版本上失效，要换走 `TiedMapEntry`、`HashSet` 一类入口的链。审计顺序是先确认依赖包与版本是否存在，再确认入口能否把外部数据还原成对象，最后才谈这条链能不能接上——反过来容易把「环境没这个包」误判成「链写错了」。反射基础见 [[Java 反射机制]]，原生入口的完整说明见 [[Java 原生反序列化]]，PHP 侧的同类思路见 [[原生反序列化与 POP 链]]。

来源：第 125 天讲义；第 125 天视频笔记。相关：[[Java 原生反序列化]]、[[Java 反射机制]]、[[FastJson 反序列化]]、[[Shiro 反序列化利用链]]

[[安全|返回安全]]

![[安全概念索引#解析器与对象构造|专题导航]]
