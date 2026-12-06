---
tags: [安全, 代码审计, 待核对]
---

# Java 文件上传与路径穿越

Java [文件上传](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)与路径穿越是在 Java Web 源码里定位上传、下载、读取、写入四类文件功能的入口，并判断文件路径、文件名、后缀这三个变量是否可控、有没有过滤的审计方法。

## 四种文件功能先归成两对等价关系

- **下载 ≈ 读取**：一个让浏览器存盘，一个在线显示内容；用 `FileInputStream` 还是 `FileOutputStream` 只是方向不同，决定安全与否的都是同一条路径。
- **上传 ≈ 写入**：都是往服务器磁盘落内容，区别只在数据来自请求体还是本地生成。

Java 里几乎见不到 [[文件包含]]：文件头的 `import` 相当于 PHP 的 `include`，但路径里没有变量，点进被引用的类只是加载代码，不会把文件内容当代码执行。教材认为这不是没有能力，而是语言组织代码的方式使然——判断一类漏洞在某种语言里流不流行，先看这门语言怎么写代码。

文件类漏洞也没有 [SQL 注入](https://portswigger.net/web-security/sql-injection)那种数据库监控的特性抓手，只剩两条入口：搜关键字、功能点追。四类里只有上传最适合功能点追，页面上就一个按钮，[[抓包技术与协议分析|抓包]]即得接口；下载和读取的功能点不明显，更依赖搜关键字。

## 搜关键字：类名、变量名、流方向、响应头、封装

- **操作类**：`java.io.File`、`new File(`、`file.delete()`、`file.getName()`、`.mkdirs()`，解压型上传再看 `new ZipEntity(`、`.unzip(`。
- **变量命名**：`path`、`fileName`、`filePath`、`downloadName`，一眼就是文件路径和文件名。
- **流方向**：`FileInputStream`、`FileReader` 是读，对应读取与下载的取数端；`FileOutputStream`、`stream.write(`、`fos.close()` 是写，对应上传落盘和下载输出。两个方向都要搜——输入流负责接收，输出流负责落盘。
- **响应头**：`response.setContentType("application/octet-stream;` 出现的地方基本就是下载，在线读与下载的差别只在 Content-Type。
- **封装**：`FileUtils`、`IOUtil`、`save2File(`、`writeBytes`。封装就是自定义方法，套了层壳，底层仍调原生类；只搜原生类名会漏，命中后要对方法「查找用法」，找真正带路由的调用方——工具类和配置类本身没有路由，直接访问不到。
- **注释与业务名**：作者写的「上传」「下载」注释，以及 `upload`、`download`、`write`、`getFile`。

## 上传点判定：后缀、类型、落盘目录三道关

定位入口的办法是先抓包拿路由与参数，再全局搜路由或参数值。前端 JS 只能接收数据，落盘必须由 Java 完成，所以命中 JS 还要继续找 Java 代码；源码里搜不到，说明打进了 jar 包，按配置文件里的包名定位 jar，添加为库后反编译再看。

接着逐个看关口：

- **大小判断**：文件大小取自请求，客户端能改，等于没拦。
- **后缀**：`MultipartFile.getOriginalFilename()` 取原始名，用最后一个点之后的部分当后缀；后缀写进黑名单只拦 `jsp`，但 Java 容器同样解析 `jspx`，白名单是否枚举齐全也要核对。
- **类型**：表单里的 type 字段和 `getContentType()` 都来自客户端，可以改；只有读文件内容（图片头、`getimagesize` 一类）才算内容校验。后缀与类型两道都过，才轮到落盘，绕过思路见 [[文件上传校验绕过]]。
- **落盘名**：固定目录 + `/` + `UUID.randomUUID()` 随机名 + 后缀。随机名只让文件名不可猜，响应里会回显路径，能否访问取决于目录在不在 Web 根内、有没有写权限——上传成功却 404，多半是目录没开写权限。

两个案例对照：网校系统的 `ImageUploadController`，入口形如 `<靶机>/image/gok4?param=temp&fileType=jspx,jpg,gif,png,jpeg`，`fileType` 从请求里取，黑名单只列了 `jsp`；仿商城后台头像上传则更彻底，`new File` 的路径是固定斜杠加固定字符串加 `fileName`，`fileName` 是 UUID 加后缀，后缀取自请求参数且全程没有过滤。

## 下载与读取：路径拼接点就是穿越点

下载的典型链路（若依 4.5）：搜 `FileOutputStream` 命中 `ruoyi-common` 的 file 包里一个写流方法（`writeBytes`），它没有路由；查找用法追到 controller，`resourceDownload` 接收 `resource` 参数，`downloadPath` 由配置里的资源地址（全局变量 get 出的固定值）加可控的 `resource` 拼成，`new File(path)` 判存在，存在就流写出，请求形如 `<靶机>/common/download/resource?resource=<相对路径>`。前缀固定、后缀可控，就是标准穿越点。

读取的典型链路（OA 系统）：搜 `FileInputStream` 命中 `image/**` 路由的 controller，`data` 来自 `input`，`input` 来自 `new FileInputStream(f)`，`f = new File(getPath(...))`，`path` 等于 `rootPath` 加传入路径，而传入路径由 `startPath` 把 URI 里的 `image` 替换成空得到。于是路由必须带 `image` 才进得了这个方法，`image` 本身又被替换掉，真正生效的是它后面那段相对路径。

## 两个环境限制决定链条通不通

- **盘符写死**：项目路径的盘符是固定的，`../` 跳到该盘根就停住，跨盘要改配置重启；下载得到 0KB 不是洞不成立，而是路径没落在目标文件上。
- **触发条件**：去掉 `image` 触发不到方法，少写一级斜杠级数不够，浏览器还会规范化 URL，手写的路径与实际发出的路径不是一回事。判定时把 `path`、`rootPath`、`startPath` 打印出来、重新编译重启再核对，才算看清它拼成了什么。

## Filter 横在业务之前，鉴权决定入口能不能匿名到达

Filter 的代码在 `filter` 目录，逻辑在 `doFilter`：用 `request.getRequestURI()` 取当前 URI，再 `contains("/admin/login")` 判断，命中就放行。放行的本意是「还没登录，别拦登录接口」，但登录接口与业务接口没有区分开，在请求路径前补一段让 URI 字符串包含该子串的路径（例如多补一级斜杠写成 `//admin/login` 这类变体），未登录状态也能走到业务方法。

Filter 先于业务代码执行，骗过 Filter 等于骗过登录。Java 的鉴权只有三条路：Filter、自定义鉴权代码、Shiro——前两条看逻辑有没有写错，第三条看版本漏洞，判断方式见 [[脆弱鉴权与错误逻辑]]。

## 判定顺序与两个常见误判

顺序固定：功能点或关键字定位入口 → 确认路由与参数名 → 看鉴权在哪一层 → 看后缀、类型、路径的过滤实现 → 看落盘或读取的最终路径。缺一环，「存在漏洞」就只是猜测。

误判一是只看到后缀黑名单就下结论，漏掉后面的类型校验，两类校验要一起过；误判二是把环境问题当成漏洞不成立——404 可能是目录权限，0KB 可能是盘符或路径没对上，排掉这些再判。补丁对比是最快的坐标：同一个下载方法，4.5 没有额外判断，4.6 多了一个「资源文件不合法，不允许下载」的分支并调用 `checkAllowDownload` 过滤 `..`，两版一 diff 就是漏洞位置，做法见 [[文件对比法]]。

来源：第 118 天讲义；第 118 天视频笔记。相关：[[文件安全与上传监控]]、[[文件下载与目录穿越]]、[[Filter 过滤器与功能入口]]、[[文件对比法]]

[[安全|返回安全]]

![[安全概念索引#文件与对象存储|专题导航]]
