---
tags: [安全, Web, 待核对]
---

# SPEL 表达式注入

SpEL（Spring Expression Language）是 Spring 的表达式语言，用于在运行时查询和操作对象；应用把用户可控的字符串交给它求值时，表达式里的类型引用与方法调用会变成代码执行，这类漏洞即 SpEL 表达式注入。

## 判断落点：控制的是 parseExpression 的入参

调用链三步：`SpelExpressionParser` 实现 `ExpressionParser` 接口，把字符串解析成表达式对象；`parseExpression(<表达式>)` 只做语法解析、编译成表达式树；`.getValue()` 才真正求值。

判断注入只看一件事：`parseExpression()` 的入参是否外部可控。原生写法常是接参后直接 `parser.parseExpression(param).getValue()`，一行就是漏洞；入参由常量拼成时，再看拼接点有没有吃到请求数据。

无害探针写成算术 `100-1`，返回 `99` 即说明字符串被求值而非原样输出；不碰敏感类，是区分「打印」与「求值」的最快办法，与 [[SSTI 模板注入]] 思路一致。

## 注入上下文：显式解析、注解表达式与框架入口

Spring 里出现 `#{}` 不代表能注入，按上下文分开看：

- **代码显式解析**：`SpelExpressionParser` / `ExpressionParser` 由开发者创建，参数来自 `request.getParameter`、Map 或配置中心，最直接，也是靶场演示的形态。
- **注解表达式**：`@Value("#{...}")`、`@PreAuthorize`、`@Cacheable` 的 `key` 与 `condition`、`@Query` 中的 SpEL，在 Bean 初始化或方法调用时求值；多数写死，只有把请求参数拼进注解字符串、或用外部配置拼表达式时才可控，`@Value` 又在启动期求值，可控面更窄。
- **框架传入的表达式**：Spring Cloud Function 的 `spring.cloud.function.routing-expression` 把请求头当 SpEL 求值，属已知组件级入口。

排查顺序：确认项目是 Spring / SpringBoot（依赖里有 `spring-expression`、`spring-boot-starter-*`），再搜 `parseExpression`、`SpelExpressionParser`、`StandardEvaluationContext`，沿调用链回到参数来源。教材认为 Java 这类漏洞脱离源码就很难测——黑盒既没有指纹，也不知哪个参数被求值。

## 能不能执行，取决于 EvaluationContext

解析器只负责解析，上下文决定表达式能做什么：

- `StandardEvaluationContext` 功能完整，支持 `T()` 类型引用、构造器、属性赋值与方法调用，是命令执行的必要条件；
- `SimpleEvaluationContext` 为数据绑定设计，默认禁用类型引用、构造器与赋值，只留受限的属性读写与比较。

换成 `SimpleEvaluationContext`，同一段表达式就再也拿不到 `Runtime`。只有 `getValue(StandardEvaluationContext)` 或直接 `getValue()`（默认标准上下文）时危害才成立，否则参数可控也可能只停留在信息读取。

有了标准上下文，`T(<类名>)` 可引入任意类并调其静态方法或构造器，形成 `T(java.lang.Runtime).getRuntime().exec(<命令>)` 的结构；`<命令>` 按目标替换，类名与方法名还会被过滤，能否落地取决于下一节。

## 黑名单过滤与反射拆分绕过

常见安全写法是关键字黑名单，过滤 `java`、`Runtime`、`exec`、`getClass` 等字符串；它只按字面匹配，绕过思路是把关键字拆开、运行期再拼回去：

- 表达式里不出现完整的 `java.lang.Runtime`，改用字符串拼接或 `T(String)` 内的组合；
- 用 `Class.forName(<类名>)` 取类、`getMethod(<方法名>, <参数类型>)` 取方法、`invoke(<对象>, <参数>)` 完成调用，类名与方法名分散在不同字符串里，逐条匹配看不到完整链；
- 链上每一步都是 [[Java 反射机制]] 的标准动作。

可见黑名单只是缓解：上下文仍是 `StandardEvaluationContext` 时，可用类与方法远多于黑名单枚举的范围。教材称反射是后续绕过的底座，反序列化与组件漏洞会反复用到同一套拆分。

## 修复顺序：先把表达式变成常量

1. 外部输入不当表达式：表达式写成常量，解析结果缓存，外部数据只经变量传入（`getValue(context, rootObject)`）。
2. 必须动态求值时改用 `SimpleEvaluationContext`，按业务逐项放开最小能力。
3. 注解、路由表达式与配置类入口不拼接外部输入，限制在可信配置内。
4. 黑名单只作临时缓解，不能替代上下文收窄；修复后回归验证 `T()` 是否被禁用。

## 与模板注入的边界

[[SSTI 模板注入]] 走模板引擎（Thymeleaf、Velocity、FreeMarker），表达式嵌在模板里由引擎渲染；SpEL 是 Spring 自带的求值器，可挂在模板上，也可只存在于普通 Java 调用中。共同判断依据是「输入是否进入求值器」，区别在求值器是谁：前者看渲染参数，SpEL 看 `parseExpression()` 的入参。SpEL 也因「把字符串当代码」常与 OGNL、JSP EL、MVEL 并列为表达式注入，后续 [[JNDI 注入]]、[[RCE 代码与命令执行]] 都建立在同一套求值能力上。

来源：第 66 天讲义；第 66 天视频笔记。

## 关联

- **前置** [[Java 反射机制]]：黑名单绕过用的 `Class.forName` 取类、`getMethod` 取方法、`invoke` 带参调用，就是该篇讲的三件套；`T()` 与拆分链都落在这些成员 API 上，没吃透就拼不出表达式。
- **对比** [[SSTI 模板注入]]：两者都看「输入是否进了求值器」，但入口不同：SSTI 落在 `render_template_string` 这类渲染函数，本篇落在 `parseExpression()` 的入参，求值器一个是模板引擎、一个是 Spring 自带。
- **后续** [[JNDI 注入]]：命令执行被过滤时可改走 JNDI，表达式里 `new InitialContext().lookup('ldap://…')` 就把求值接到远程类装载；`SimpleEvaluationContext` 关了构造器，这条路只在标准上下文成立。
- **上位** [[RCE 代码与命令执行]]：该篇把 Java 的落点归为「没有 eval，走反射与 OGNL、SpEL、MVEL 表达式引擎」，本篇就是其中一条路径的展开，攻击链最后同样收在 `Runtime.getRuntime().exec()`。

[[安全|返回安全]]

![[安全概念索引#解析器与对象构造|专题导航]]
