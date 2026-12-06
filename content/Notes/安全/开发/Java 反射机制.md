---
tags: [安全, 开发, 待核对]
---

# Java 反射机制

Java 反射机制是 JDK 自带的运行时自省 API：先用 `Class` 拿到类，再由 `java.lang.reflect` 的 `Field`、`Method`、`Constructor` 读改成员、造对象、调方法，全程不重新编译。

## 编译期写死的类，运行时才决定怎么用

Java 是静态编译：`.java` 编成 `.class`，成员与修饰符封在 class 文件里，引用关系编译完就固定。反射就是绕开它：不碰源码、不重新打包，运行时才问出「这个类有哪些成员」并用上。

代价是绕开编译器检查：类名、方法名、参数类型退化成字符串，写错只能运行时抛异常。框架的 IOC、方法分发、JDBC 加载驱动都靠它；安全上则意味着字符串能拼出的调用，攻击者也能拼。入口只有一个：先拿到 `Class`，再派生三类成员对象。

## 取 Class：`Class.forName` 是主路，其余三条是补充

- `Class.forName("com.example.User")`：全限定类名，最常用，抛受检异常必须 `try-catch`；第三方 jar 的类只能这样写，JDBC 加载 MySQL 驱动同理（[[Servlet、JDBC 与 MyBatis]]）。
- `User.class`：编译期已确定，不抛异常。
- `new User().getClass()`：手上有对象时用。
- `ClassLoader.getSystemClassLoader().loadClass("全限定类名")`：用得最少，路径写错即 `ClassNotFoundException`。

## 成员变量 Field：加 `D` 取全部，不加只取 public

| 取单个 | 取全部 |
|---|---|
| `getField("name")` 仅 public | `getFields()` 仅 public |
| `getDeclaredField("gender")` 含私有 | `getDeclaredFields()` 含私有 |

「加 D 拿全部、不加 D 只拿 public」三类成员通用。拿到 `Field` 才是目的：`field.get(对象)` 读值，`field.set(对象, 值)` 写值且返回 void；私有字段读改前还要 `setAccessible(true)`。`set` 后打印同一变量仍是旧值，重新取字段再 `get` 才看得到新值。

## 构造方法 Constructor：按参数类型匹配，不看名字

- 批量：`getConstructors()` 只出 public，`getDeclaredConstructors()` 连私有的一起出。
- 单个按参数类型匹配：`getConstructor(String.class)` 命中单参构造，`getDeclaredConstructor(String.class, int.class)` 命中两参构造，少写一个类型就匹配不上。
- 造对象用 `con.newInstance(实参)`，私有构造要先 `setAccessible(true)`；构造方法名必与类名相同，`getConstructors()` 里没有成员方法 `userS` 属正常。

## 成员方法 Method：`getMethods` 带继承，`invoke` 才是执行

- `getMethods()` 返回所有 public 方法，含 `Object` 继承来的 `wait`、`equals`、`hashCode`；`getDeclaredMethods()` 只返回本类声明的。
- `getDeclaredMethod("userS", String.class, int.class)`：有几个参数就写几个 `Class`，私有方法还要 `setAccessible(true)`，否则 `IllegalAccessException`。
- `method.invoke(对象, 实参...)` 才真正执行；`set` 是赋值、`invoke` 是调用。

## 用反射重做一次原生调用，差在哪

原生 `Runtime.getRuntime().exec("calc")` 的类名、方法名编译期就定死。反射重做则每步都是字符串：`Class.forName("java.lang.Runtime")` → `getMethod("getRuntime")` → `invoke` 得实例 → `getMethod("exec", String.class)` → 再 `invoke` 传命令；`Runtime` 构造私有，也可 `getDeclaredConstructor()` + `setAccessible(true)` + `newInstance()`，两条路等价。

绕这一圈的收益在「类未必可用」：目标类可能不存在或被拦截，就得从目标实际加载的 jar 里另找能执行命令的类。教材认为这是后续利用链的通用手法，验证停在无害命令（如弹计算器），目标记作 `<靶机>`。

- 不安全的反射对象：程序拿外部输入决定加载哪个类、调哪个方法，攻击者传入预期之外的类名即可绕过身份验证或访问控制。审计特征很直接——`Class.forName`、`loadClass`、`getMethod`/`invoke` 的实参里有请求参数。
- 反射自身不过滤，`setAccessible(true)` 能抹掉 private 检查；问题不在用不用反射，而在外部输入能否左右反射目标。

## 反射是反序列化利用链的地基

反序列化只还原对象属性，触发命令执行要靠反射调别的类，payload 大多与反射相关（[[Java 原生反序列化]]）。利用工具按目标项目实际存在的 jar 包与版本挑链：有什么包就用哪个包里的类拼；链子绕是因为版本升级都在加过滤。`JNDI` 的 lookup、`RMI` 调用同样落在反射上（[[JNDI 注入]]），驻留内存不改文件的形态也要靠反射注册组件（[[内存马]]）。

落点仍是三条：参数是否可控、能否决定类名/方法名/参数、有没有 `setAccessible`。

来源：第 34 天讲义；第 34 天视频笔记。相关：[[Java 原生反序列化]]、[[JNDI 注入]]、[[Servlet、JDBC 与 MyBatis]]、[[内存马]]

[[安全|返回安全]]

![[安全概念索引#解析器与对象构造|专题导航]]
