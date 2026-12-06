---
tags: [安全, 代码审计, 待核对]
---

# MyBatis 与 Hibernate 持久层注入

持久层注入指绕开框架默认预编译、把参数拼进 SQL 或 HQL 文本的写法：MyBatis 的 `${}`，Hibernate 的 `createQuery` 一类自写查询。

## `#{}` 与 `${}`：mapper 里的两条取值路径

`#{}` 走占位符映射，最终是 `PreparedStatement` 的 `?`，值由 `setString`、`setInt` 绑定，不进语法解析。`${}` 是纯文本替换，`SqlSource` 解析时就把参数写回 SQL，语句交给数据库前已成型。因此 `${}` 落在值位是典型注入，落在结构位连预编译都谈不上；先搜 `${`，再看位置，最后看参数来源。

## 四类只能拼接的位置

`?` 放不进 `order by`、表名与列名，`in` 元素个数又不固定，教材据此列出四类无法预编译的场景：

- **模糊查询**：`and n.title LIKE '%${baseKey}%'` 把 `%` 与参数一起拼进文本；规范写法是 `like concat('%', #{key}, '%')`。
- **排序**：`order by ${orderColumn}`，`?` 在列名位被当常量，只能拼接，靠 `<choose>` 枚举或代码侧白名单限列。
- **范围查询**：`in (${ids})` 可由 `<foreach>` 拼成 `in (?,?,?)` 再逐个绑值。
- **动态表名、列名**：分表场景常见，只能白名单，字符过滤兜不住。

四处都是不得不拼，结论因此落在校验上：看 `<if>`、`<choose>` 分支有无枚举、`Integer.parseInt`、正则或 `SqlUtil` 约束；没有，或只做了字符替换，注入成立；四处都得逐条查分支条件，只看主语句会漏。

## 从 `%${baseKey}%` 与 `in (${ancestors})` 上溯入口

定位方法固定为「搜 `${` → 命中语句 → 按 `namespace` 与 `id` 反查 Mapper 接口 → 顺 Service 追到 Controller」。两条链：

- 办公系统：`like '%${baseKey}%'`，链 `sortMyNotice` → `informListPaging`，入口 `POST /informlistpaging`，参数 `baseKey`。
- 若依 V4.6：`where dept_id in (${ancestors})`，链 `updateDeptStatus` → `updateParentDeptStatus` → `updateDept` → `editSave`，入口 `POST /system/dept/edit`，参数 `ancestors` 为字符串，未转整型、未按逗号白名单。

要点是值能否从请求一路走到 `${}`。三层方法名常不一致，注解 `@Select("... ${}")` 同样要查；接口方法要落到实现类，重载按参数类型挑。

## Hibernate/JPA：默认预编译，自写语句回到拼接

查询参数走 `setParameter` 时仍是预编译，风险全在开发者自己拼语句的地方：

- `createQuery` 执行 HQL 时直接拼 name 这类参数；HQL 语法与 SQL 不同，闭合引号后仍可改条件读其他实体，也能用 HQL 支持的函数做盲注。
- `createSQLQuery`、`createNativeQuery` 执行原生 SQL，后果与 [[JDBC 拼接与 SQL 预编译]] 相同。
- `EntityManager` 建查询要看第一参是 HQL 还是表名。
- `JpaSort.unsafe()` 关掉 Spring Data `Sort` 的属性名过滤，用于按实体外字段排序。

防御写法与 SQL 侧一致：HQL 用 `?0` 或 `:name` 占位再 `setParameter` 绑值，原生 SQL 也是先占位后绑值；拼字符串的 HQL 只要引号能闭合，条件就能被改写。

## 定性前先排除三种情况

- **参数类型**：Controller 上声明 `int`、`Integer` 的参数进不到 SQL 语法，`and 1=1` 会被类型转换拦下；若依那条链成立，正因为 `ancestors` 是 `String`。
- **预编译完整性**：框架语句只残留一处 `${}`，与整句 `append` 拼接风险不同，但都要算。
- **入口可达性**：跟到 Controller 还要看鉴权与 [[Filter 过滤器与功能入口]]。

## 关键字清单

- MyBatis：`${`、`like '%${`、`in (${`、`order by ${}`
- 定位：XML 的 `namespace` 与 `id`、注解 `@Select` 里的 `${}`
- Hibernate/JPA：`createQuery(`、`createSQLQuery(`、`createNativeQuery`、`JpaSort.unsafe()`

框架识别有三法：看项目技术栈说明、看依赖里的 `mybatis` 或 `hibernate-core`、看配置文件的 `mapper-locations`。搜到 `${` 后按 [[SQL 预编译与过滤器]] 对照预编译写法，把可疑点落成路由与参数即止；搜时 XML 与注解两处都要过一遍。

来源：第 117 天讲义；本日无视频笔记。相关：[[JDBC 拼接与 SQL 预编译]]、[[SQL 预编译与过滤器]]、[[Servlet、JDBC 与 MyBatis]]、[[SpringBoot、MyBatis 与 Thymeleaf 注入]]

[[安全|返回安全]]

![[安全概念索引#数据库与查询|专题导航]]
