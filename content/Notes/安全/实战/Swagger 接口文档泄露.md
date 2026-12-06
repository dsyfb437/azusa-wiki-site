---
tags: [安全, 实战, 待核对]
---

# Swagger 接口文档泄露

Swagger/OpenAPI 文档在生产环境未做鉴权就能打开，等于把系统全部接口路径、[HTTP](https://www.rfc-editor.org/rfc/rfc9110) 方法、参数名与数据模型一次性交付给外部；它的价值不在文档本身，而在于给了测试者一份可逐条发包的接口清单，用来验证[[越权与未授权访问|越权]]与信息泄漏。

## 文档入口：从 `/swagger-ui.html` 到 `/v3/api-docs`

同一套 Java 服务，因文档库不同，入口路径也不一样：

- Springfox（Swagger 2.0）：`/swagger-ui.html`、`/v2/api-docs`、`/swagger-resources`，分组信息在 `/swagger-resources/configuration/ui` 与 `/swagger-resources/configuration/security`。
- springdoc（OpenAPI 3）：`/swagger-ui/index.html`、`/v3/api-docs`，前端配置在 `/v3/api-docs/swagger-config`，分组文档为 `/v3/api-docs/<group>`。
- Knife4j：`/doc.html`，数据仍走 `/v2/api-docs?group=<name>`。

判断真泄漏只看响应体，不看状态码：`/swagger-ui.html` 返回登录页或 302 是常态，但 `/v2/api-docs`、`/v3/api-docs` 如果能直接返回带 `swagger`/`openapi`、`paths`、`definitions` 或 `components.schemas` 的 JSON，文档就是裸的。目录扫描字典里这几个路径要单独加进去，它们不在常规后台路径表里，漏扫很容易整段错过。

## 文档结构决定了开局能拿到多少东西

把 [JSON](https://developer.mozilla.org/zh-CN/docs/Web/JavaScript/Reference/Global_Objects/JSON) 当成情报来读，字段各有用途：

- `paths`：全部路由与支持的 HTTP 方法，包括前端页面没入口的隐藏功能。
- `parameters` 与 `requestBody`：参数名、类型、是否必填、取值枚举，直接省掉手工猜参。
- `definitions` / `components.schemas`：返回体的字段名与层次，能看出哪些对象带 `id`、`userId`、`role`、`isAdmin` 这类可替换或可提权的字段。
- `host`、`basePath`、`servers`：后端真实地址与统一前缀，有时能拿到绕过 CDN 或网关的内部域名。
- `securityDefinitions` / `components.securitySchemes`：鉴权方式与参数位置，是 `apiKey` 放在 header 还是 query、名字叫什么、是否 Bearer，一目了然。

文档页右上角的 Authorize 支持填 token，填入后页面上的 Try it out 会直接对线上发请求。教材认为这一步是最容易被低估的：它把「读文档」变成了「按清单批量调用」，而很多接口的鉴权只在页面路由层做过，接口层并没有。

## 用接口清单发包：未授权、越权、信息泄漏三条线

拿到 `paths` 之后，把请求从浏览器搬到抓包工具里逐条重放，按三类目标筛选：

1. 未授权。先不带任何凭据请求一遍，再带低权账号的 token 请求一遍。只要出现未登录也能返回业务数据的接口，就是 [[未授权访问]]。注意有些接口 GET 有校验，POST 或 PUT 却漏了，方法要交叉试。
2. 越权。路径里带 `{id}`、`{userId}`、`{orderId}` 的接口，换成同系统另一个账号的对象编号，看是否返回他人数据；与 [[越权漏洞]] 的判定一致，能读到一条别人的记录即可定案，不必批量拖库。
3. 信息泄漏。无需凭据就能调的列表类、字典类、配置类、上传记录类接口；以及 `definitions` 里定义了、响应里也被序列化出来的敏感字段（口令散列、盐值、内部手机号、内网地址）。示例值本身可能是脱敏的，不能当证据，要以真实响应为准。

文档往往落后于代码。`paths` 里没有的接口要靠 [[JS前端架构与接口枚举]] 从前端 bundle 里补，两条来源交叉起来才接近完整清单；反过来，文档里列了但线上返回 404 的接口，也可能只是网关前缀没对上，不代表功能不存在。

## 响应差异怎么读才算数

权限类接口的失败分支并不统一：有的返回 401/403，有的返回 200 加一段错误 JSON，还有的直接返回空数组。判定时必须拿登录态的同路径响应做对照，比正文结构而不是比状态码。同一接口在不同角色下返回的字段数量不同，通常说明后端按角色裁剪了字段，这类接口往往就是垂直越权的入口。

## 几个容易判错的点

- 只看到 `/swagger-ui.html` 跳登录页就收手，漏掉同目录下裸奔的 `/v2/api-docs`。
- 文档本身需要登录、接口也都校验了身份，此时只能记为文档暴露面，不能算接口未授权，两类问题要分开写。
- 网关聚合多个服务的文档时，`basePath` 与实际路由常不一致，照抄路径会全部 404，需要按服务逐个校正前缀。
- 生产环境虽然关掉了文档开关，旧版本残留的静态页面或缓存仍可能可访问。
- 只验证到「接口可调用」，不继续导出数据、不改配置、不上传文件，证据留文档 URL、命中的接口路径与方法、两份对照响应即可。

来源：第 91 天讲义，本日无视频笔记。相关：[[Swagger 与 Druid 泄漏]]、[[越权与未授权访问]]、[[API 接口安全与分类特征]]、[[SOAP-WSDL 接口攻防]]

[[安全|返回安全]]

![[安全概念索引#服务资产与责任归属|专题导航]]
