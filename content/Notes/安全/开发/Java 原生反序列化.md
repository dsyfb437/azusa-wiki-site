---
tags: [安全, 开发, 待核对]
---

# Java 原生反序列化

Java 原生反序列化指用 JDK 自带的 `ObjectOutputStream` / `ObjectInputStream` 把内存对象写成字节流、再由字节流还原成对象；漏洞不在还原本身，而在还原过程中 JVM 会自动调用目标类里的某些方法，方法体一旦被外部数据左右，就成了远程执行。

## `writeObject` 出字节流，`readObject` 还原对象

[序列化](https://docs.oracle.com/javase/tutorial/jndi/objects/serial.html)把内存中的对象压成字节流，[反序列化](https://cheatsheetseries.owasp.org/cheatsheets/Deserialization_Cheat_Sheet.html)把字节流还原成对象，一正一反，与加密解密同构。设计目的是传输与持久化：进程间通信（套接字、RMI）没法直接搬对象，对象里带空格和各种符号，必须封装成一个整体再交给对方解析；也可以落成文件、存进数据库。

- 前提是类 `implements Serializable`，否则 `writeObject` 直接抛 `NotSerializableException`。
- 序列化端三步：`FileOutputStream` 指向 `ser.txt`，套一层 `ObjectOutputStream`，调 `writeObject(obj)`；产物是二进制，文本编辑器打开是乱码，中间能认出类名字符串。
- 反序列化端把 `FileOutputStream` 换成 `FileInputStream`，`ObjectInputStream` 的 `readObject()` 返回 `Object`，打印字段即可；文件名做成方法参数更便于复用。
- 原生之外还有别的实现：`XMLDecoder`/`XMLEncoder`、`XStream`、`SnakeYaml`、`Fastjson`、`Jackson`，写法与方法名各不相同，本词条只讨论原生这一套。

## 反序列化执行的是类里那份 `readObject`，不是 JDK 的

`readObject` 本来是 JDK `ObjectInputStream` 的方法：读流、按流里的类描述造对象、填字段。但序列化时类的信息已一并写进字节流，反序列化按文件里的类定义走，于是只要目标类自己声明了 `private void readObject(ObjectInputStream in)`，被调用的就是这一份。

验证办法很直接：在 `readObject()` 调用行下断点，确认 `fname` 是 `ser.txt`，步入后会跳进自己类的 `readObject`，而不是 `ObjectInputStream.readObject`——不是调试器出错，正是成因所在。方法写成 `private` 也拦不住，JVM 在反序列化时按协议直接调，与访问修饰符无关；签名必须一字不差，方法名、参数类型、空格差一处就不生效，手写抄错是常见翻车点，实践中复制原方法再改方法体。

方法体第一行要写 `in.defaultReadObject()`，让字段按原生路径读回来。省掉它，后面的危险动作照样执行，但还原出的字段全是空值——数据没读回，链条后半段一旦要用真实字段值就会断。

这类叫「入口类自己重写危险方法」，最好理解，真实目标里却最少见：几乎没有业务代码会往 `readObject` 里写 `Runtime.getRuntime().exec(...)`。

## `toString` 不必等 `readObject`，被输出就触发

把危险动作从 `readObject` 挪进 `toString`，反序列化本身不报错也不执行；只要这个对象被打印、拼接、写日志（`System.out.println(u)`、字符串相加、模板输出），`toString` 就被自动调用，代码随之执行。

这是 PHP 魔术方法的 Java 对应物：对象被创建、销毁、转成字符串时自动触发。但 Java 里这类自动触发点比 PHP 少，所以分析时不能只看「方法能不能重写」，先列清「哪些内置方法会被自动调用」——`readObject`、`toString`、`hashCode`、`equals`、`compareTo`、`readResolve` 都在候选里——再看方法体内有没有可用动作。

## 触发类：危险动作写在别人的类里，链条才成立

真实环境里入口类往往干净，能利用的是它的字段：字段类型是 JDK 或第三方库里的类，那个类在反序列化流程中被调用，而它的方法里恰好有危险动作。教材把这条思路拆成三层递进：

1. 入口类 `readObject` 里直接调危险方法，即上一节那种；
2. 入口类的字段是可序列化的可控类，该类有危险方法，反序列化时被调用；
3. 入口类字段里的可控类又去调另一个有危险方法的类。

最经典的例子只用 JDK 自带类：往 `HashMap`（`HashSet` 内部也走它）里 `put` 一个 `java.net.URL` 对象，把整个集合序列化再反序列化，DNS 侧就能看到解析记录，而代码里没有任何网络访问语句。链条逐层是 `readObject` → `put`/`putVal` → `hashCode` → `URL.hashCode` → 域名解析；把末端换掉就是另一个执行点。这也是「用带外通道证明对方确实在反序列化」的常用手法（[[不回显带外通信]]）：`new URL(...)` 里的地址换成自己控制的域名（记作 `<靶机>`），ysoserial 的 `URLDNS` 就是这个原理，只用于探测，危害停留在发一次 DNS 请求。

分析时记住两条前提：反序列化确实会走到 `readObject` 这类方法；被序列化的对象里有能继续往下走的调用。自己写的类与 JDK 自带类性质完全不同，前者靠开发者写错，后者靠调用关系天然存在。

## 类加载与 `readResolve`：教材归为一类，成立条件要核实

教材把「构造函数、静态代码块等在类加载时隐式执行」也列为触发方向。这一条要拆开看：

- 原生反序列化还原对象不走本类构造方法，只有第一个不可序列化的父类会执行无参构造，把危险代码写进自己的构造方法通常不触发。
- `ObjectInputStream.resolveClass` 加载类用的是不初始化模式，静态代码块不因此必然执行；真要靠类加载触发，得按具体类、容器与中间件的加载时机核实。
- 序列化协议自己的钩子一定会被调：`readObject`、`readResolve`（还原后替换返回值）、`readObjectNoData`（流里缺该类时调用），链条分析以这几个为准更稳。

这段是判断而非定论：教材给的是方向，落地要按目标实际的类与版本逐条验证。

## 换一种序列化实现，前面所有触发点都作废

以上每个触发点都建立在原生 `ObjectOutputStream` / `ObjectInputStream` 上。目标若用 `Fastjson`、`Jackson`、`XStream` 解析，方法名不同，重写的 `readObject` 根本不会被调用，链自然断——很多「本地能打通、打目标没反应」都出在这里。

所以排查顺序是固定的：先确认目标是哪种序列化实现（看依赖、看配置、看报文形态），再找该实现下的触发点，最后才接执行点。教材把变量拆成「触发点」与「实现方式」两维，口述常见触发点 6 个、实现方式 4 种，组合出 24 种可能，但没给清单；方法论可用，清单要按目标自己补。第三方实现的链见 [[FastJson 反序列化]]、[[Jackson、FastJson 与 XStream 反序列化]]，组件层的利用见 [[Java 反序列化与 SpringBoot 攻防]] 与 [[Shiro 反序列化利用链]]，链上方法怎么被串起来则靠 [[Java 反射机制]]。

来源：第 35 天讲义；第 35 天视频笔记。相关：[[Java 反射机制]]、[[原生反序列化与 CC 链]]、[[不回显带外通信]]、[[JNDI 注入]]

[[安全|返回安全]]

![[安全概念索引#解析器与对象构造|专题导航]]
