---
tags: [安全, 代码审计, 待核对]
---

# Tomcat 中间件历史 CVE

Tomcat 历史 CVE 指围绕 Tomcat 自身 [Servlet](https://jakarta.ee/specifications/servlet/) 容器实现披露的漏洞，成因都能归到「请求落进哪条路由、由哪个方法处理、该处缺了哪项判断」，判定止于版本区间与配置前提。

## `conf/web.xml` 的两条路由定下了谁处理请求

安装目录 `conf/web.xml` 注册了两个关键 Servlet：`org.apache.catalina.servlets.DefaultServlet` 映射 `/`，`org.apache.jasper.servlet.JspServlet` 映射 `*.jsp` 与 `*.jspx`。请求先由 `service` 接收，再按请求方法分派给 `doGet`/`doPost`/`doPut`。因此「某个请求触发哪个类的方法」由路由映射和请求方法共同决定，不能凭后缀猜：`/x.jsp/` 末尾多了斜杠，`*.jsp` 匹配不上，请求落到 `/` 也就是 `DefaultServlet`，去掉斜杠才进 `JspServlet`。

两个历史 CVE 的入口都在 `DefaultServlet` 上，只是一个走 `doPut`，一个走 `doGet`。

## CVE-2017-12615：PUT 被路由进 `DefaultServlet` 的写文件分支

影响版本 7.0.0–7.0.79。仅版本符合不够，`DefaultServlet` 的 `readOnly` 初始化参数必须被改成 `false`（默认 `true`）：

```xml
<init-param>
  <param-name>readOnly</param-name>
  <param-value>false</param-value>
</init-param>
```

写法是用 `PUT` 把请求体当文件内容写进 web 目录、直接存成 jsp。为避开 `JspServlet`（它不处理 `PUT`），文件名后要追加 `::$DATA`、`%20` 或 `/` 之类的字符，让 `*.jsp` 匹配失败；其中 `::$DATA` 是 Windows 的 NTFS 备用数据流写法，另两种不依赖平台。

代码链是：`DefaultServlet#doPut` 先判 `readOnly`，为真直接 403，后面一行都不执行；再取路径并判断 `exists`，不存在走 else 调 `bind`，`bind` 判存在性后转 `rebind`，最后一层落到 `FileOutputStream` 把请求体写出。产物是 web 目录下的一个可执行 jsp，属磁盘型 webshell，每次请求重新编译，与 [[内存马]] 不是一回事。

## CVE-2020-1938：AJP 的 include 属性被拼进资源路径

又称 Ghostcat。前提是 AJP 协议端口：`conf/server.xml` 里默认就有一行 `<Connector port="8009" protocol="AJP/1.3" redirectPort="8443" />`，不注释即开放。受影响版本为 Tomcat 6 全系、7 < 7.0.100、8 < 8.5.51、9 < 9.0.31。

链路为 AJP 请求落到 `/` 的 `DefaultServlet#doGet`，进入 `serveResource`；`getRelativePath` 从 `javax.servlet.include.request_uri`、`javax.servlet.include.path_info`、`javax.servlet.include.servlet_path` 三个请求属性取路径并拼接，`resources.lookupCache(path)` 取到资源实体，`response.getOutputStream()` 拿到输出流，最后 `copy(cacheEntry, renderResult, ostream)` 把资源内容写回响应。路径由这三个属性控制，效果等同任意文件读取；include 语义还能读到 `WEB-INF/web.xml` 这类外部访问不到的配置文件。

教材认为它的条件近乎为零：AJP 默认开着，初始安装不动配置即满足，把 `server.xml` 里 8009 那一行注释掉漏洞就消除。这也是它影响面远大于 2017 那一个的原因——判定时先确认 8009 是否对外监听，再看版本。同一条链据称还可继续走到 RCE，本词条按影响面判定止于文件读取与文件包含。

## 内存马落在 `StandardContext` 的三类注册点上

两个 CVE 的产出不同：2017 落一个 jsp 文件，2020 读出任意文件。若要不落盘就拿到稳定的请求入口，做法是把组件注册进运行中的容器，落点全在 `StandardContext`：

- Listener：用 `addApplicationEventListener` 注册，请求生命周期走到 `requestInitialized` 即触发。
- Filter：先看 `filterConfigs`（Map）里是否已有同名项，再构造 `FilterDef` 写入 `filter`/`filterName`/`filterClass`，构造 `FilterMap` 用 `addURLPattern("/*")` 与 `setDispatcher(DispatcherType.REQUEST.name())` 设映射，用 `addFilterMapBefore` 挂到 `StandardContext`；最后以 `ApplicationFilterConfig` 包装后 `put` 进 `filterConfigs`——运行时按这张 Map 取配置，漏掉最后一步不生效。
- Servlet：注册 Wrapper 与 url 映射，请求落到 `doGet`/`doPost`。

取 `StandardContext` 的路径固定：`request.getServletContext()` 拿 `ServletContext`，反射 `context` 字段得 `ApplicationContext`，再反射一次 `context` 字段得 `StandardContext`。三类内存马代码几乎相同，差别只在「添加」那一步调用哪个方法；落点与查杀见 [[Web 内存马查杀]]。

## 版本影响面按版本、配置、路由三步判定

| CVE | 受影响版本 | 配置前提 | 入口 | 结果 |
|---|---|---|---|---|
| CVE-2017-12615 | 7.0.0–7.0.79 | `DefaultServlet` 的 `readOnly=false` | `PUT` 经末尾特殊字符落到 `DefaultServlet` | 任意文件写 |
| CVE-2020-1938 | 6 全系、7<7.0.100、8<8.5.51、9<9.0.31 | AJP 8009 开启（默认） | AJP 请求中的三个 include 属性 | 任意文件读/包含 |

顺序是先版本、再配置项（`readOnly`、AJP `Connector`）、最后看路由是否可达，三步都成立才谈危害。2022 与 2023 年披露的几个 Tomcat 漏洞影响面小，且只发公告、没有 POC 与细节，代码级分析无从做起，判定就停在「公告 + 版本」这一层。

## 两个 CVE 共用同一条逆向发现路径

读分析文章是顺着利用链往下：入口 → `doPut` → `readOnly` → `bind`/`rebind` → `FileOutputStream`。挖洞方向相反：先在源码里找危险方法 `FileOutputStream`，问谁调用它，往上推到 `rebind`、`bind`、`doPut`，最后问「怎么才能触发 `doPut`」——回答是路由映射、`PUT` 方法、一个不存在的路径三者同时满足。

难点不在往上那几跳，而在成百个危险点里挑出能连通的那一个。所以两个 CVE 可以当同一块模板记：路由（哪个 Servlet 接）+ 方法（哪个 `doXxx`）+ 配置（哪一项前提）。同类「组件本身即入口」的判定可对照 [[1day 漏洞挖掘与关键搜索]] 与 [[中间件解析与 CMS 上传漏洞]]。

来源：第 128 天讲义；第 128 天视频笔记。相关：[[内存马]]、[[Filter 过滤器与功能入口]]、[[Web 内存马查杀]]、[[1day 漏洞挖掘与关键搜索]]

[[安全|返回安全]]

![[安全概念索引#组件与版本管理|专题导航]]
