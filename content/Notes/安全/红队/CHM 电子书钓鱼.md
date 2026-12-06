---
tags: [安全, 红队, 待核对]
---

# CHM 电子书钓鱼

CHM 电子书钓鱼是把编译好的 HTML Help 文件当投递载体：受害者打开 `.chm` 后由系统组件 `hh.exe` 渲染其中的 HTML 页面，页面里的 JScript 或 PowerShell 随即拉取并执行远端载荷，投递物本身既不是 PE，也不含明文可执行代码。

## 真正执行脚本的是页面，不是 chm 容器

CHM 是微软的编译帮助文档格式，容器里装的是 LZX 压缩的 HTML、图片、目录与索引，打开时由 `hh.exe`（`C:\Windows\hh.exe`，签名系统程序）解压并交给 MSHTML 渲染。渲染引擎按本地网页处理页面，`<script>` 加载即执行——落点因此明确：载荷写在页面 HTML 里，而不是某个可执行文件里。

教材的生成路径是 CS 的 `Attacks → Web Drive by → Scripted Web Delivery`，产出脚本有两种模式：

- **bitsadmin 模式**：用 `bitsadmin /transfer` 把远端文件下载到临时目录再执行，命令行里出现的是 BITS，不是常见下载器；
- **PowerShell 模式**：`DownloadString` 取回字符串交给 `IEX` 执行，整段逻辑可压成一行且不落地。

两种模式都只负责「取回并运行」，后门仍在远端，页面里只有一段指向 `<靶机>` 的调度代码。

## 拆一本正常电子书，把载荷插回页面

伪装不从零做 CHM，而是拿正常电子书当外壳：

1. 反编译：`hh -decompile .\html xx.CHM`，把页面、目录、图片解到 `html` 目录；
2. 插页：脚本写进某一页或整站模板，实践中常按「每页都嵌」处理，因为受害者未必点开被改的那一页；
3. 重编译：用 HTML Help Workshop 的 `hhc.exe` 读 `.hhp` 工程重新编译成 `.chm`，`Default topic`、`Compiled file`、`Binary Index`、`Full-text search`、`Language` 等参数沿用原书，标题、目录、图标、窗口样式一并继承。

关键判断是：**伪装度来自外壳，不来自载荷**。目录页数没变、图片还在、打开就有目录树，静态引擎与人工翻看都不容易觉得异常；载荷只占其中一页的几十个字符。

## 文件逃逸：载荷不以独立文件形态到达

教材把 CHM 与 [[LNK 快捷方式钓鱼]] 一起归到「文件逃逸」这条[免杀](https://attack.mitre.org/tactics/TA0005/)线上，与 [[Office 文档钓鱼]] 的「混淆 + 分离」并列。CHM 上有两种实现：

- **远程分离**：CHM 里只留调度脚本，真正的代码在 `<靶机>` 上，改一行 URL 就换一套 payload，不必重做附件；
- **容器内嵌**：把二进制作为 CHM 的内部文件塞进容器，脚本运行时再释放到 `%TEMP%` 并调用，磁盘上不出现额外的 exe，扫描器先要能解开 CHM 才看得到它。

两种做法的共同点是不给静态检测留下可抓的形状：CHM 不是 PE，没有导入表、节表与壳特征；页面文本被 LZX 压在容器里，按文件流扫字符串命中率很低；混淆后连脚本关键字都不明显。教材在这条线上只写「加载编译」，视其为包装工序——能否上线仍取决于脚本是否被执行、网络是否通。

## 拦截点都在容器之外

CHM 自身不带执行权限，链条断在三处：

- **Mark-of-the-Web**：从邮件或网络下载的 `.chm` 带 Zone.Identifier，打开弹安全警告，需在属性页「解除锁定」；实践中常装进压缩包或 ISO 投递，绕过这一层。
- **HTML Help 安全限制**：`HKEY_LOCAL_MACHINE\SOFTWARE\Microsoft\HTMLHelp\1.x\HHRestrictions` 下的 `MaxAllowedZone`、`UrlAllowList` 可把 CHM 限制在本地内容、禁止访问远端；页面脚本一旦被拦，打开只是空白页。
- **脚本能力被削**：ActiveX 被禁用时，`ActiveXObject`、`WScript.Shell`、`Shortcut` 这些入口都不可用，页面只能显示静态内容。

改名或换后缀没有意义：`hh.exe` 是签名白程序，父子进程关系不变，能改的只有脚本内容与访问路径。

## 检测从解包和 hh.exe 的行为入手

- 附件与落地文件：邮件附件出现 `.chm` 就值得单列，尤其「员工手册」「操作指南」这类诱发双击的名字。
- 主机侧：盯 `hh.exe` 的子进程与网络连接，典型形态是 `hh.exe` → `powershell.exe` / `cmd.exe` / `mshta.exe`，或直接发出 HTTP 请求；再配合 [[恶意文件与蠕虫分析]] 的时间线看临时目录里新写出的文件。
- 样本侧：`hh -decompile` 解包后搜 `<script`、`ActiveXObject`、`WScript.Shell`、`Shortcut`、`IEX`、`bitsadmin`，并检查 System 段里内嵌的二进制；直接对压缩容器写 [[Yara 规则与样本识别]] 命中率低，规则应针对解包后的页面。
- 协议侧：`its:` 与 `mk:@MSITStore:` 两个前缀能把 CHM 内部页面拉到别的宿主里打开，检测规则可与 `.chm` 路径、外部 URL 并列观察。

处置顺序仍是「隔离样本 → 查打开记录与子进程 → 观察落地后行为」；只删附件而不看 `hh.exe` 起过什么，等于没查。

来源：第 205、206 天讲义；无对应视频笔记。相关：[[LNK 快捷方式钓鱼]]、[[Office 文档钓鱼]]、[[自解压与捆绑打包]]、[[恶意文件与蠕虫分析]]

[[安全|返回安全]]

![[安全概念索引#邮件与文件交付|专题导航]]
