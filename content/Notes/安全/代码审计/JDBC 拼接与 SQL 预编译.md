---
tags: [安全, 代码审计, 待核对]
---

# JDBC 拼接与 SQL 预编译

[JDBC](https://docs.oracle.com/javase/tutorial/jdbc/) 拼接与 SQL 预编译是 Java 持久层判定注入的分界：参数被字符串加法或 append() 拼进 SQL 就有注入，被 PreparedStatement 的占位符绑参才是预编译防御。

## 先看用的是 `createStatement` 还是 `prepareStatement`

Java 的持久层无非 JDBC、MyBatis、Hibernate/JPA 三种，后两者默认带预编译，JDBC 这一路由开发者手工决定，所以先看 API 名。

JDBC 拿 Statement 只有两种写法。`createStatement()` 返回 `Statement`，只能执行完整语句，参数必须拼进字符串；`prepareStatement("... where id = ?")` 返回 `PreparedStatement`，语句先以带占位符的模板交给数据库解析，值再由 `setString`、`setInt`、`setObject`、`setSQLXML` 绑定，不参与语法解析。

所以判据不是「有没有拼接」或「有没有用框架」，而是「参数以值的形式过去，还是拼进文本过去」。

## 拼接长什么样：`+` 与 `append()`

拼接有两种形态。一种是字符串加法，如 `"select * from user where id = " + id`，多出现在 `executeQuery`、`executeUpdate` 的实参位；另一种用 `StringBuilder` 攒语句再 `.append(参数)`，封装过的工具类里更常见，`append()` 与 `+` 编译后基本等价。

还有假预编译：语句由 `prepareStatement` 创建，参数却在传参前拼好，如 `prepareStatement("... and name = '" + name + "'")`——API 是预编译的，语句早已成型。

## `?` 只保护值，不保护语句结构

预编译保护值，不保护结构，这是通篇用 `prepareStatement` 仍有注入的原因。

- **值的位置**：`where id = ?` 配 `setInt(1, id)`，下标从 1 开始；`' or 1=1 --` 只被当成一个字符串去匹配。
- **模糊查询**：`like ?` 加 `setString(1, "%" + key + "%")` 才是把通配符放进值里；写成 `like '%" + key + "%'`，引号与通配符都进了语句文本。
- **范围查询**：`in` 元素个数不定，占位符要随参数个数变；拼出 `in (?,?,?)` 再逐个绑定算完整，直接拼成 `in (${ids})` 就不算。
- **排序与标识符**：`order by`、表名、列名不能用占位符，`?` 会被当成值而非列名，只能拼接，靠白名单枚举。

「预编译是否完整」就看拼接残留在哪些位置、残留处有没有校验。

## 顺 `getOrderColumn` 上溯到 Controller

教材的 JDBC 案例是一套 JFinal 论坛系统，持久层没把 SQL 收进 XML，语句仍在 Java 里拼。搜 `order by` 加 `append` 命中后台排序逻辑，顺方法链上走：`getBaseForm()` 取表单对象 → `getOrderBy()` 取排序参数 → `getOrderColumn()` 返回列名 → 收在 `order by ").append(orderBy)`。

入口是 `POST /admin/advicefeedback/list`，参数 `form.orderColumn` 直接从表单进方法，无白名单、无转义，拼进去的是列名这种纯语法位，注入成立。判定到此为止；往后构造验证时，载荷结构是「单引号 + 任意字符 + `#`」，`#` 把 `order by` 之后的内容整段注释掉。

## 数字型参数与过滤强度：定性前的两个排除项

两个前提不成立，结论就推翻。Java 是强类型语言，Controller 上声明 `int`、`long` 的参数进不了 SQL 语法，`1 and` 会被类型转换拦下；要确认的是同一个值有没有以字符串形态流进另一条语句。过滤强度则看实现：`Integer.parseInt`、白名单枚举、正则 `replaceAll` 完全不同，正则没加锚点、只替换一次都可能被绕。

答完入口路由、参数名与鉴权要求，注入点才算判定完毕；向上找调用位置时，接口要跟到实现类，重载要按参数类型挑。

## 关键字搜索清单

按 API 名与语句片段两轮搜：

- JDBC 执行：`Statement`、`createStatement`、`prepareStatement`、`executeQuery`、`executeUpdate`
- 绑定方法：`setString(`、`setInt(`、`setObject(`、`setSQLXML(`
- 结构位残留：`order by`、`like '%`、`in (`、`in(${`、动态表名与列名
- JPA/Hibernate 自写 SQL：`createQuery(`、`createSQLQuery(`、`createNativeQuery`、`JpaSort.unsafe()`

搜 `${` 主要针对 MyBatis，按 [[MyBatis 与 Hibernate 持久层注入]] 看；JDBC 项目里的 `${` 多是拼进字符串的模板变量，同样可疑。

来源：第 117 天讲义；本日无视频笔记。相关：[[MyBatis 与 Hibernate 持久层注入]]、[[SQL 预编译与过滤器]]、[[Servlet、JDBC 与 MyBatis]]、[[原生开发 SQL 注入审计]]

[[安全|返回安全]]

![[安全概念索引#数据库与查询|专题导航]]
