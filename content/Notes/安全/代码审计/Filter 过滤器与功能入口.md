---
tags: [安全, 代码审计, 待核对]
---

# Filter 过滤器与功能入口

Filter 过滤器与功能入口指在 JavaEE 源码里从 `doFilter` 与路由注册两处反推「哪个 URL 能到达哪段业务代码」，据此确定可控参数与数据流向；它产出的是入口清单，止于定位，不含利用步骤。

## `doFilter` 在业务代码之前执行，`filter` 目录就是第一站

Filter 通过 `web.xml` 的 `<filter-mapping>` 或注解 `@WebFilter` 注册，核心是 `doFilter(ServletRequest, ServletResponse, FilterChain)`。只有调用了 `chain.doFilter()` 才会走到 controller 或 servlet，所以 Filter 的判断等于业务入口前的一道闸门。审计时先看源码里的 `filter` 目录，再看 controller 与 service，顺序不要反。

闸门的判据通常只有三类：`request.getRequestURI()` 取路径后做 `contains` / `startsWith`；session 里的登录态；cookie 或 token 标识。把每个分支的放行与拦截条件抄下来，得到受保护路径与白名单路径两个集合：后者即未登录可直达的入口候选，再与路由表取差集。教材把 Java 的鉴权归为三条路：Filter、自定义逻辑、Shiro，后者见 [[鉴权逻辑与脆弱验证]]。

## 放行判据用 `contains` 匹配路径片段，白名单会盖住整条业务链

`AdminPermissionFilter.java` 的 `doFilter` 判断 URI 是否包含 `admin/login`，命中就放行。但比较的是路径片段，没有确认「这就是登录接口」：登录接口与登录后的业务接口（如 `admin/uploadAdminHeadImage`）共享同一特征，只要请求 URI 里带上了该片段，业务接口同样进入放行分支。结论是这条放行判据可被路径前缀影响，未登录即可命中后台业务入口。

判定经验：用 `contains`、`indexOf` 判完整 URI、且放行路径是业务路径的父串或子串，就该怀疑白名单过宽；换成 `equals` 后绕过面小得多。

## 路由从 `@RequestMapping` 与 XML 两处读，搜不到就去 jar 里找

入口的第二处来源是路由声明：Spring 看 `@RequestMapping` / `@GetMapping`，Servlet 看 `web.xml` 的 `<servlet-mapping>` 与 `@WebServlet`，Struts 看 `struts.xml` 的 action。

先[[抓包技术与协议分析|抓包]]拿 URL，再回源码搜路由字符串；搜不到通常是代码被打进 jar：按配置里的包名定位 jar，右键「添加为库」反编译。案例中搜路由只命中 JSP 与 JS，而 JS 只做接收与预览，落盘仍要回到 Java。

## 危险函数向上找调用者，是定位无路由封装方法的唯一办法

文件操作常封装在工具类里（`FileUtils`、`IOUtil`、案例中的 `writeBytes`），没有路由、不能直接访问，却正是真正读写磁盘的一层。从危险函数「查找用法 / Find Usages」向上追，命中 controller 或 service 即为入口。

- 若依 4.5：搜 `FileOutputStream` 命中 `ruoyi-common` 的写流方法，无路由；调用方指向 controller；controller 接收 `resource` 参数，`downloadPath` = 配置里的资源地址 + `resource`，`new File(path)` 判断存在后写出。参数可控、拼接无过滤，定位即成立，形态见 [[文件下载与目录穿越]]。
- Oasys：搜 `FileInputStream` 命中路由形如 `image/**` 的 controller，反推 `f = new File(getPath(path))`，`path = rootPath + 传入路径`，传入路径由 `startPath` 把 `image` 替换为空。关键事实是路由必须带 `image` 才触发方法，而 `image` 自身会被替换掉。

方向经验：下载读取看 `FileInputStream`，上传写入看 `MultipartFile` 与 `new File(...)`，路径拼接看 `+ fileName`。

## 可控参数要落到「哪一个字符串进了哪一个函数」

从方法签名、`@RequestParam`、`request.getParameter` 取参数名（`resource`、`fileName`、`startPath`），再看它到危险函数前是否被改写：`replace`、`substring`、常量前缀、`UUID.randomUUID()`。可控还分全控与半控：随机名加可控后缀只控后缀，固定根路径加可控相对路径只控穿越段；判据只有一条——能不能改变最终落到磁盘或读出的那个绝对路径。

过滤落点一并记下：类型白名单（`jpg,gif,png` 一类）、后缀黑名单（只拦 `jsp`，`jspx` 照样解析）、`..` 过滤。若依 4.6 比 4.5 多出的那个 `if` 与 `checkAllowDownload`，标出的正是过滤缺失的位置，版本对比做法见 [[文件对比法]]；上传侧的完整判定放在 [[Java 文件上传与路径穿越]]。

## 定位阶段的产出是一张入口表

每条入口记六项：请求方法与 URL（`/common/download/resource`、`/image/**`）、参数名与是否必填、参数到危险函数之间是否被改写、鉴权层（Filter / 自定义逻辑 / Shiro）、危险函数、可控片段是路径还是文件名或后缀。

写到这张表为止，不拼完整 payload、不写利用步骤。它同时是断点清单：controller 入口、util 方法、`new File` 处各下一处断点，打印变量核对拼接结果。

来源：第 118 天讲义；第 125 天视频笔记。相关：[[鉴权逻辑与脆弱验证]]、[[Java 文件上传与路径穿越]]、[[文件下载与目录穿越]]、[[文件对比法]]

[[安全|返回安全]]

![[安全概念索引#Web 请求的处理路径|专题导航]]
