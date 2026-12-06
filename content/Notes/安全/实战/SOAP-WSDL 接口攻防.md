---
tags: [安全, 实战, 待核对]
---

# SOAP-WSDL 接口攻防

SOAP 以 [XML](https://developer.mozilla.org/zh-CN/docs/Web/XML/XML_introduction) 封装远程调用、WSDL 以 XML 描述接口，二者合起来是一份能直接生成请求报文的接口清单；要点是读出 operation 与参数名后手工补注入，自动扫描器常常漏。

## 从 `?wsdl` 读出 operation 与参数名

SOAP 服务常在 `?wsdl`、`.asmx?WSDL`、`/services/` 等路径暴露描述文档。WSDL 里 `<soap:address location>` 给出真实调用地址（常与当前域名不同），`<wsdl:portType>` 逐个列出 operation，`<xsd:complexType>` 定义入参名、类型与嵌套层级，读一遍就拿到 operation、参数与类型。`targetNamespace` 与 operation 名决定 Body 元素名，抄错命名空间或漏掉 `SOAPAction`，服务端多半直接回 SOAP Fault。文档关掉时退回页面 JS 与抓包历史找 endpoint。SoapUI 导入 WSDL 会按 operation 生成请求模板，Burp 的 Wsdler 扩展也能把 operation 变成可重放请求，但这只解决「有报文可发」，不解决「哪个字段能注入」。

## 漏扫发生在参数切分这一步

不少扫描器面对 `Content-Type: text/xml` 把整个 Body 当一个文本块：payload 直接拼进去会破坏 XML 结构（`<`、`&` 未转义），服务端在解析阶段回 400/500，扫描器记成「无问题」；参数藏在嵌套 `complexType`、重复数组、base64 或数字类型里时更难切。教材的做法是工具先跑一遍，再按 WSDL 给每个字符串参数单独建插入点，payload 做实体转义（`&` 写成 `&amp;`、`<` 写成 `&lt;`），或整体塞进 `<![CDATA[ ... ]]>`，让 SQL 片段原样到达后端。

## 注入点落在 XML 子元素，回显在 faultstring

```xml
<queryUser><keyword>'</keyword></queryUser>
```

先打单引号看 `<faultstring>` 有没有 SQL 报错；有就走报错注入，没有退到布尔盲注，用 `' and '1'='1` 与 `' and '1'='2` 的差异判断，或按 `sleep()`、`waitfor delay` 做时间盲注。数字型参数不加引号，闭合方式随拼接形态调整；`<>` 在 XML 里必须写成实体，`--` 后留空格。union 的列数与类型要与原查询对齐，`union select 1,2,3` 只是结构示意（读法同 [[SQL 盲注]]）。

## 从库权限走到表名、列名与密码哈希

先判库与权限：MySQL 看 `@@version`、`current_user()`，SQL Server 看 `system_user` 与 `is_srvrolemember('sysadmin')`。能读 `information_schema` 就导出库表结构，重点找 `sys_user`、`t_user` 这类用户表与 `password`、`salt` 字段。只有拿到 `FILE` 权限又知道 web 绝对路径，才谈得上 `into outfile '<web 目录>/x.php'`（[[MySQL 文件读写]]），`secure_file_priv` 与目录属主都会卡住。哈希先认形态：32 位十六进制多为 MD5，40 位为 SHA1，`$2a$`、`$2y$` 是 BCrypt，ASP.NET Membership 常见 `Password` 与 `PasswordSalt` 并存。hashcat、john 用 `-m` 选模式离线跑；BCrypt 的 cost 让小字典基本破不动，就改走密码重置或同库其它账号。

## loadUserByUsername：登录接口自己吐哈希

另一个入口是后台路由 `/admin/externalLogin`，访问后 302 到 `/admin`，落点是后台登录页。`loadUserByUsername` 是 Spring Security `UserDetailsService` 的方法名，按用户名查库并组装 `UserDetails`；实现里没做字段裁剪、接口又把用户对象序列化回响应时，传一个已存在的管理员名就能直接读到密码哈希，传不存在则抛 `UsernameNotFoundException`，两次响应的差异也能枚举用户名。线索是报错栈里的 `org.springframework.security`、`DaoAuthenticationProvider`、`BadCredentialsException`，以及 JS 里残留的 `/externalLogin`；这类接口常漏鉴权，归入[[越权与未授权访问]]。破解后登录后台，库权限即换成后台权限。

## 工具之外还要看契约本身

WSDL 是契约先行的 RPC，Swagger 描述 REST 路由与 [JSON](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Global_Objects/JSON) 参数，两者同属接口文档泄漏；REST 侧有现成的参数枚举与[[越权与未授权访问|越权]]测试路径（[[Swagger 接口文档泄露]]），SOAP 侧更依赖人工读 WSDL，共性都是「文档即攻击面」（[[API 接口安全与分类特征]]）。SOAP 走 XML 解析，顺手测外部实体与 XPath 注入是合理延伸（[[XXE 外部实体注入]]）。

来源：第 91-1 天讲义；本日无视频笔记。相关：[[Swagger 接口文档泄露]]、[[API 接口安全与分类特征]]、[[SQL 盲注]]、[[越权与未授权访问]]

[[安全|返回安全]]

![[安全概念索引#解析器与对象构造|专题导航]]
