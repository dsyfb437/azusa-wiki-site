---
tags: [安全, 代码审计, 待核对]
---

# XXE 与 SSRF

[XXE](https://owasp.org/www-community/vulnerabilities/[XML](https://developer.mozilla.org/zh-CN/docs/Web/XML/XML_introduction)_External_Entity_(XXE)_Processing) 与 [SSRF](https://owasp.org/www-community/attacks/Server_Side_Request_Forgery) 是同一种错误的两面：后端按用户给的内容替自己去加载外部资源，一个交给 XML 解析器，一个交给网络客户端；审计时找的都是「可控变量进了会主动取物的函数」，危害止于文件读取、内网探测与外带确认。

## 缺的开关不同，审计动作一样

XXE 缺的是解析器对外部实体的开关：`DOCTYPE` 里声明的实体本可把 `file://`、`http://` 的内容填回文档，前提是解析器允许加载外部实体。SSRF 缺的是地址侧约束：功能按用户给的地址取数据，却没校验 host、协议与端口（机制见 [[XXE 外部实体注入]] 与 [[SSRF 服务端请求伪造]]）。

审计动作是同一套：搜「替服务端取东西」的调用点，顺参数回推到入口，再看有没有校验。区别只在判定问题：XXE 看解析器关没关外部实体，SSRF 看地址放行到哪一步。

## XXE：先认解析类，再找「读流 + parse」

Java 解析入口就那么几个类名，按名字搜最可靠：`XMLReader`、`SAXReader`（dom4j）、`SAXParserFactory`/`SAXParser`、`DocumentBuilderFactory`/`DocumentBuilder`、`XMLInputFactory`、`Unmarshaller`，以及 `XStream.fromXML`、`XMLDecoder` 这类把 XML 还原成对象的组件。

JEECG 老版本的链路值得记形状：搜 XML 解析关键字命中一处，跟进看到「取输入流」再交给 `parse`，参数 `fileName` 可控，解析器没关外部实体，构造实体即可触发。只有三步：XML 从哪来、谁来解析、解析前关没关。版本是判定的一部分——新版已补上，这也是 [[1day 漏洞挖掘与关键搜索]] 先对版本的原因。

## XXE 的三个成立条件

1. **报文真是 XML**：请求体是 XML，`Content-Type` 为 `application/xml`、`text/xml`、`application/soap+xml`，或上传的 Office、SVG 文件由插件解析预览。JSON 接口强改类型成功率很低。
2. **解析器没关外部实体**：看有没有 `setFeature` 打开 `disallow-doctype-decl`、`setExpandEntityReferences(false)`、自定义 `EntityResolver` 返回空 `InputSource`，或 XStream 的安全框架与类型白名单。全无才算候选。
3. **结果可见**：有回显就直接读文件；只在报错里露片段算半回显；都没有只能走外带，把实体地址换成自己能看日志的地方，观察有没有请求进来。

影响停在文件读取与内网探测；命令执行要靠 `XMLDecoder`、XStream 这类组件（见 [[Jackson、FastJson 与 XStream 反序列化]]）。

## SSRF：参数名与网络客户端两头对撞

Java 侧搜两类目标。客户端类：`URL.openConnection`、`HttpURLConnection`、`HttpClient`、`OkHttpClient`、`RestTemplate`、`WebClient`、`Jsoup.connect`、`ImageIO.read(URL)`、`Socket`、`FTPClient`；命令层则是 `Runtime.exec`、`ProcessBuilder` 里拼 `git clone`、`curl`、`wget`。参数名看 `url`、`uri`、`target`、`src`、`host`、`callback`、`domain`、`themeUrl`。

若依「在线拉取主题」是好例子：参数就是地址，底层拼进 `git` 命令执行，管道符一插既是命令执行又是 SSRF；地址换成 `<靶机>` 的本机或内网地址，git 就去请求它。SSRF 因此常藏在命令执行后面，只搜 HTTP 客户端会漏。

判定问四个问题：

- **回显几分**：响应体原样返回是全回显；只有状态码、长度、报错差异算半回显；都没有只能等外带。
- **协议放行到哪**：只许 `http`/`https` 与连 `file://` 都放行，量级不同；`file` 读本地文件，`gopher`、`dict` 属另一层能力。
- **跳转跟不跟**：跟随 3xx 就能用自己页面的跳转绕开校验（同 [[URL 重定向漏洞]]）。
- **校验位置**：域名用 `startsWith` 匹配、`gethostbyname` 后不复查 IP、只禁 `<本机>` 字面，均可绕。

## 清单上的落点：功能点与关键字

功能点侧，XXE 落在单点登录、SOAP/WebService 接口、文档导入预览、订阅与回调报文；SSRF 落在图片与附件远程下载、在线主题克隆、Webhook、URL 预览。共同特征：用户只给外部引用，服务端去取。

关键字侧就是这些类名与参数名。教材把两类并进 CheckList 一起过，因为单独立项不值当——实践中条件苛刻，报告里主要用来补齐漏洞体系，高危仍在组件链与[反[序列化](https://docs.oracle.com/javase/tutorial/jndi/objects/serial.html)](https://cheatsheetseries.owasp.org/cheatsheets/Deserialization_Cheat_Sheet.html)。按「教材认为」处理，不是绝对：老系统与国产软件里两类仍在。

两类在 Java 里越来越边缘：XML 被 JSON 取代、新框架默认禁外部实体、XStream 一类组件随技术栈迁移退场，XXE 存量集中在老版本国产软件；SSRF 没消失，只要架构还要服务端主动取外部资源，入口就在。影响的是优先级：先按 [[第三方组件依赖挖掘]] 对组件版本，再回头清这两类。

## 可复用的判定顺序

1. 搜类名与关键字，得到候选调用点。
2. 看输入来源：请求参数、请求体、上传文件，哪条能走到调用点。
3. 看防护：XXE 看 DOCTYPE 与实体开关，SSRF 看协议、host、端口、跳转。
4. 记入口三件事：路由、参数名、前置条件；可见性按回显、报错、外带降级。

走到外带确认就够，不往利用链上推。

来源：第 121 天讲义；第 128 天视频笔记。相关：[[XXE 外部实体注入]]、[[SSRF 服务端请求伪造]]、[[不回显带外通信]]、[[1day 漏洞挖掘与关键搜索]]

[[安全|返回安全]]
