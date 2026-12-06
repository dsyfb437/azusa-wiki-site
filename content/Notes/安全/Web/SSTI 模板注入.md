---
tags: [安全, Web, 待核对]
---

# SSTI 模板注入

SSTI（Server-Side Template Injection，服务端模板注入）指应用把用户可控的数据拼进模板内容、或作为模板变量参与渲染，模板引擎在编译阶段将这段数据当成模板语法执行，从而造成信息泄露、文件读取乃至命令执行；危害上限由所用引擎的能力决定，而不由注入点本身决定。

## 成因是字符串被当模板渲染，不是引擎有漏洞

模板引擎与渲染函数都是正常组件，出问题的是「把字符串当模板源码」这一步。典型写法：路由里用 `request.args.get('name')` 取参，先拼成 `"<h1>Hello %s</h1>" % name`，再交给 `render_template_string()` 渲染。正常的变量占位 `{{ name }}` 只做值替换，而整段字符串进渲染函数时，`{{ }}` 中的内容会被当表达式求值——提交 `{{2*3}}` 返回 `6`，页面不会显示 `2*3`。

`{{ }}` 的作用等同于 PHP 的 `<?php ?>`、JSP 的 `<% %>`：标出「这段要按模板语言解析」的边界。换引擎就换定界符，payload 也要跟着换。常见引擎按语言分：Python 有 Jinja2、Mako、Tornado、Django；PHP 有 Smarty、Twig（见 [[Smarty 模板引用与 MVC]]）；Java 有 Thymeleaf、FreeMarker、Velocity。教材认为冷门的 JS/Ruby 引擎知道存在即可，不必专门投入。

判断输入是否真的进了求值器，用无副作用的算术探针最稳：`{{2*3}}` 或 `${7*7}` 返回结果即说明被解析。这与 [[XSS 跨站脚本]] 的黑盒逻辑同源：先确认「提交的值在响应里出现」，再确认「它被解析」。

## Python 侧利用链：枚举子类、数索引、取 __globals__

Jinja2 的链固定三步：列出可用类、数出目标类下标、调它的方法。起点是任意对象的内置属性：

```
''.__class__.__bases__[0].__subclasses__()
```

`__class__` 取类，`__bases__` / `__mro__` 沿父类链向上，`__subclasses__()` 列出全部子类，`__init__.__globals__` 则拿到函数所在模块的全局命名空间，其中常有 `os`、`__builtins__`、`__import__`。原始返回是一长串类名，把逗号替换成换行后按行数下标即可。

两个高频踩坑：

- 索引不是常数。它随 Python 版本与已导入模块变化，同一份 payload 在演示环境落在 `[133]`、在靶场落在 `[132]`，实践中必须自己数，不能背。
- 只有 `popen(<命令>).read()` 才有回显；`os.system` 会执行但页面空白。若 `subprocess.Popen` 不在子类列表里就用不了——教材的说法是「能不能用取决于环境里有没有，不取决于你知道多少 payload」。

Flask 还提供了几条省掉枚举的短链，起点是配置对象与模板全局函数：`config.__class__.__init__.__globals__`、`url_for.__globals__`、`get_flashed_messages.__globals__`，以及 `lipsum.__globals__`（直接带 `os`）。`request` 更适合当传参通道：`request.args.x`、`request.values`、`request.form`、`request.cookies`、`request.headers`、`request.json` 都能把字符串从请求里外置进来，而 payload 本身不含引号。

## 过滤越严，换的是取值符号与传参通道

靶场逐层加过滤时，通用手法不是换一套新 payload，而是换「哪一层符号」：

- 数字被过滤（如 `2`、`3`）→ 走不带索引的 `config` 链；
- 单引号被过滤 → 字符串外置，`__globals__[request.args.a]` 配 `popen(request.args.b)`；
- `args` 一起被过滤 → 换 `request.values` 或 `request.cookies`；
- 中括号被过滤 → 换不带 `[]` 的 `url_for.__globals__.os.popen(...)`；
- 下划线被过滤 → 用 `attr` 过滤器把属性名当参数传入，`(lipsum|attr(request.args.a))`，表达式里不再出现 `__globals__`。

此外还有 `+` 拼接关键字、把一条链拆成多段参数拼接等组合。教材认为这类变招列不完，本质是理解 `.`、`[]`、`|attr` 都是同一种取值动作，遇过滤时能互相替换即可。

## JavaEE 审计：先定引擎，再顺着 return 找变量

Java 项目的顺序是三件事：确认模板引擎（依赖、配置、页面后缀）→ 找模板注入的入口条件 → 找可控点验证。

- **FreeMarker**：模板后缀 `.ftl`，用 `${}` 取后端变量。某博客系统后台的「主题编辑」可直接改模板文件，写入 `<#assign value="freemarker.template.utility.Execute"?new()>` 后接 `${value(<命令>)}`，启用该主题并刷新首页即执行。踩坑：改的目录与当前启用的主题不是同一套时，页面毫无反应。
- **Thymeleaf**：配置在 `spring.thymeleaf`，`suffix: .html`、`mode: HTML`、模板放 `templates` 目录。找入口的办法是搜 `return` 后接 `.html` 的语句，排除常量返回，只留返回值能追到请求参数的那些。若依（RuoYi）后台缓存监控处 `return` 的 `fragment` 参数就是可控点，且只收 POST，要抓包改包，payload 形如 `${T(java.lang.Runtime).getRuntime().exec(<命令>)}`。

可控点有两种形态：一是模板内容可控，如后台模板/主题编辑、在线拉取主题（后者用 `git` 拉地址，地址里带管道符即同时构成命令执行与 [[SSRF 服务端请求伪造]]）；二是模板变量可控，变量取自数据库或请求参数，常需配合 SQL 注入写库或改包。

命令执行落地也分两条：引擎自带对象（FreeMarker 的 `Execute`、Thymeleaf 的 `T()` 类型引用），或 `Runtime` 配反射，后者与 [[SPEL 表达式注入]]、反序列化链是同一套底座。白盒时还要注意 IDEA 全局搜索会漏结果，提示命中数与实际列出条数对不上，搜不到不等于没有。

## 按业务功能点排查的清单

| 功能点 | 为什么值得测 |
|---|---|
| 后台「主题 / 模板编辑」、CMS 自定义页面 | 直接写模板文件，保存即落盘执行 |
| 邮件、短信、通知模板 | 正文由后台编辑，变量多来自表单 |
| 多语言切换（`cn` / `en` 参数） | 背后常是两套模板，切语言即切模板 |
| 报表导出、错误页与提示语 | 用模板渲染用户提交的字段名或内容 |
| 前台搜索、昵称、留言等回显字段 | 黑盒先看回显，再用探针确认解析 |
| 在线拉取主题、远程模板导入 | 地址参与模板加载或命令拼接 |

配套关键字：`render_template_string`、`Template(`、`getTemplate`、`process(`、`TemplateEngine`、`resolveTemplate`，以及模板目录下的 `.ftl` / `.html` 与其中的 `${}`。

## 工具负责识别，人工负责判断

黑盒只做一件事：找出「参数值会在响应中出现」的参数，再交给工具。`tplmap` 的用法是 `python tplmap.py -u <靶机> --os-cmd`；`SSTImap` 用 `python sstimap.py -u <靶机> -d "name=123"` 可测 POST，支持的引擎更多，还能直接给交互式命令与文件读写。教材提醒：tplmap 已停更，对本地环境会误报 `low`，也不会像人一样分析哪层被过滤再绕，带过滤的目标仍要靠人工换链。

## 修复顺序：模板不拼接，变量走上下文

1. 外部输入不拼进模板字符串，模板内容与模板名固定，数据经渲染上下文传入。
2. 必须动态渲染时启用沙箱：Jinja2 用 `SandboxedEnvironment`，FreeMarker 用 `TemplateClassResolver` 限制危险类。
3. 后台模板编辑、在线拉取主题等能力收敛权限并留审计，模板目录不允许应用外写入。
4. 服务以最小权限运行，模板渲染进程不挂载敏感目录。

来源：第 70、121 天讲义；第 70、121 天视频笔记。

## 关联

- **易混** [[SPEL 表达式注入]]：同是把字符串送进求值器，判据却不同：SpEL 看 `parseExpression()` 的入参，SSTI 看渲染参数是否被 `render_template_string` 或模板引擎编译；且 SpEL 换上 `SimpleEvaluationContext` 就把 `T()` 禁掉，两者不能互相套用。
- **对比** [[模板注入与 RCE]]：那条只覆盖 PHP 侧，危险点是 `file_get_contents`+`str_replace`+`eval` 三步，以及 Smarty 3.x 用注释闭合符包住 `phpinfo()` 的传参；本条走 Jinja2 的 `__subclasses__()` 和 FreeMarker 的 `Execute`。
- **前置** [[Smarty 模板引用与 MVC]]：先弄清模板属 MVC 的 View 层、`assign()` 与 `display()` 的调用顺序、`template_dir` 与 `compile_dir` 四个目录各自放什么，才知道变量从哪条缝进模板、编译缓存落在哪，注入面正在这条链上。
- **特例** [[SpringBoot、MyBatis 与 Thymeleaf 注入]]：落地案例是 `return "index" + lang` 把请求参数拼成视图名；同一入口在 Spring Boot 2.6.13 打不动，换到 2.2.0 才弹出计算器，说明危害受 Thymeleaf 引擎版本区间约束。

[[安全|返回安全]]

![[安全概念索引#解析器与对象构造|专题导航]]
