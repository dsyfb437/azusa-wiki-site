---
tags: [安全, 代码审计, 待核对]
---

# Shiro 反序列化利用链

Shiro 处理 rememberMe cookie 时，把 Base64 解码、AES 解密的结果直接交给原生反序列化，密钥又是硬编码常量，因此用同一套参数把任意序列化数据包成合法 cookie 即可触发——从 `readObject` 入口走到命令执行的那串类调用，就是 Shiro 反序列化利用链。

## rememberMe 的四步还原把漏洞留在最后一次 readObject

`CookieRememberMeManager` 拿到 Cookie 后的动作固定四步：取 `rememberMe` 值、Base64 解码、AES 解密、对结果反序列化并据还原出的对象判断身份。前三步只是包装，漏洞在第四步——加解密只决定能否还原出字节，危害取决于最后那次反序列化没有类型过滤。删掉 `rememberMe` 重发请求仍是登录态，恰好说明问题不在这个值本身，而在处理它的逻辑里。

这也解释了 [[FastJson 反序列化]] 的 JDBC 链为何搬不过来：Fastjson 是自定义反序列化，还原时会调 getter/setter，JDBC 链靠这些 get 方法触发；Shiro 用的是 [[Java 原生反序列化]] 的 `ObjectInputStream` / `readObject` 与 `ObjectOutputStream` / `writeObject`，全程不碰 get/set。链没消失，是触发反序列化的机制不同。

两个公开编号都绕不开这条处理链：Shiro-550 是 [[Shiro 反序列化]] 里最常被复现的一支，对应 1.2.4 及更早版本的硬编码默认密钥；Shiro-721 靠 padding oracle，在已有一段合法密文的前提下逐块还原并替换 cookie，不需要知道 Key。

## 断点落在只有登录成功才进的方法上

取参数靠动态调试。断点下在「登录成功才会进」的方法（`rememberMeSuccessfulLogin` 一类）：用错误账号密码，断点不停；换正确账号立刻断下，这本身就是断点选对的验证办法。

单步顺序是 `getRememberMeManager()` → 判断值非空 → 取 `principal` → `serialize` → `getCipherService()` → `encrypt` → Base64 → 写回 Cookie。加密前那一帧是 `ObjectOutputStream` + `writeObject`，与漏洞点的 `readObject` 正好一对，比对两处即可确认走的是原生反序列化。

跟进 `encrypt` 可从 `Cipher` 里读出算法 `AES`、模式 `CBC`、填充 `PKCS5Padding`、以及 Key 与 IV。调试器里 Key 显示为有符号 byte 数组，其实是配置里的 Base64 字符串经 `Base64.decode` 的结果（16 字节，对应 AES-128），源码里是 `AbstractRememberMeManager` 的硬编码常量 `DEFAULT_CIPHER_KEY_BYTES`。追法是在取 Key 的方法（`getCipherKey` 一类）返回值上 Find Usages，落到读配置的位置；再把 byte 数组转回 Base64 与配置值比对。

IV 要单独看：教材是照抄调试抓到的那组值完成复现的，但 `JcaCipherService` 在 CBC 下会为每次加密随机生成 IV 并写在密文头部，实践中常按「IV 随密文走」处理，从报文头取比写死调试值更稳。

## 攻击侧的包装方向与服务端相反

服务端写出顺序是序列化 → AES → Base64，攻击侧反着来：生成序列化数据 → AES（CBC + Key、IV）加密 → Base64 → 替换 `rememberMe` 发出。三环里 Base64 与序列化数据都能自造，卡点只有 AES 参数。这也是现成利用工具第一步必须先检测或输入 Key 的原因：它要先用 Key 解出 Cookie 里的对象确认链，再按同参数加密回去，没有 Key 两头都做不了。

最省事的是 URLDNS 链，用 `ysoserial` 造出「反序列化时访问指定 URL」的对象，只能验证 DNS 外带、不能执行命令，适合当密钥与包装顺序的探针。序列化数据不能直接发：服务端先 AES 解密，密文不对什么都还原不出来。抓一个发往 `<靶机>` 的登录包，把 `rememberMe` 换成生成的串重放即可；教材第一次没收到 DNS 记录，换域名重做才成功，原因没有定论，这类「发包无反应」先怀疑包装参数，而不是链。

## CB1 链的三段：readObject 入口、BeanComparator 转弯、TemplatesImpl 执行

CB 指 `commons-beanutils`，CB1 是基于它的第一条链。读之前先立三个概念：source（入口点，被重写、能被反序列化调到的 `readObject`）、sink（执行点，动态执行、JNDI 注入、写文件一类）、gadget（连接两者的那串类）。gadget 链成立要三个条件：方法调用是链式的、实例关系是嵌套的、链上类都可序列化。

- **入口**：`java.util.PriorityQueue`，JDK 自带、来自 `rt.jar`，无需第三方依赖；它重写 `readObject`，内部调 `heapify`。
- **承上启下**：`BeanComparator#compare`，内部走 `PropertyUtils.getProperty(obj, property)`，按「对象 + 属性名」调 getter：写 `name` 调 `getName`，写 `outputProperties` 调 `getOutputProperties`。`property` 是成员变量、有 set 方法、值可控，这是链能接上的原因。
- **执行点**：`o1` 设为 `TemplatesImpl`、`property` 设为 `outputProperties`，实际调到 `getOutputProperties`，再 `newTransformer()` → `getTransletInstance()` → `defineTransletClasses()` → `TransletClassLoader#defineClass()`，由 `_bytecodes` 里的字节码完成执行。

```text
PriorityQueue#readObject -> heapify -> siftDown -> siftDownUsingComparator
  -> comparator.compare -> BeanComparator#compare
  -> PropertyUtils.getProperty(o1, "outputProperties")
  -> TemplatesImpl#getOutputProperties -> newTransformer
  -> getTransletInstance -> defineTransletClasses -> defineClass(_bytecodes)
```

## 把链上的 size 与非空条件逐条填满

跟链就是把条件一条条记下来，写 POC 时再一条条满足：`size >= 2`（`heapify` 的循环变量从 size/2 - 1 往下减，元素少于两个进不了 `siftDown`）；`comparator != null`（`siftDownUsingComparator` 直接用它调 `compare`）；`property != null`（为空时 `compare` 直接返回）；`_name != null`（`getTransletInstance` 前判断，为空即返回）；`_bytecodes` 非空（`defineTransletClasses` 开头判断，为空报错退出）；`_tfactory` 也要赋值，这处跟链时容易漏看。填值靠 Java 反射改私有成员。

## 跟链由上往下，写 POC 由下往上

两个方向不能混。跟链从上往下：定位入口，再一段段问「这里还能调到哪」，路径唯一，比较清晰；反过来从执行点用 Find Usages 往上找，紧挨一层只有一个结果，再往上一次跳出几十个调用点，要逐个排查——教材判断原作者是自上而下跟出来的。

写 POC 必须由下往上，只有执行点一侧的值是攻击者能定的。顺序：先构造 `TemplatesImpl` 并写好 `_bytecodes`（取自真正要执行的类的字节码）、`_name`、`_tfactory`；再 new `BeanComparator` 把 `property` 设成 `outputProperties`；再 new 队列，保证 `size >= 2`、塞进 `TemplatesImpl` 和另一个元素、挂上 `comparator`；最后序列化交给加密环节。

两个验证手法：只留执行点一段直接调 `newTransformer()` 也能弹出计算器，说明这层已能执行命令；把命令换成能观察到的程序重新生成重放，弹窗随之变化，就证明命令确实来自 POC 里的字节码。

## 链能不能用取决于目标依赖

同一目标打三条现成链，可能只有一条有反应。教材实测是 CB 成功、两条 CC 无反应，原因不是缺 `commons-collections`（目标装了 3.2.1），而是生成器按 3.1 写、版本有差异，加上 Shiro 对该包做过修改，两者叠加打不动。CB 稳是因为 `commons-beanutils` 是 Shiro 默认自带的 jar，用到的类都在依赖里，故称无依赖 CB 链。

于是形成审计判断：拿到疑似 Shiro 的站点，先确认版本与 Key，再看目标依赖里有什么——版本对得上才走 CC/CB 这类能执行命令的链，对不上只能用 JDK 自带的那几条（URLDNS、[JDBC](https://docs.oracle.com/javase/tutorial/jdbc/)），危害从 RCE 降为信息外带。

来源：第 123 天讲义；第 124 天视频笔记。相关：[[Shiro 反序列化]]、[[原生反序列化与 CC 链]]、[[FastJson 反序列化]]、[[Java 原生反序列化]]

[[安全|返回安全]]

![[安全概念索引#解析器与对象构造|专题导航]]
