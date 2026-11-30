---
tags: [安全, 提权, 待核对]
---

# Windows 溢出漏洞提权

Windows 溢出漏洞[提权](https://attack.mitre.org/tactics/TA0004/)指拿到 Web 权限后，借目标系统已公开的内核或系统组件溢出漏洞（提权 EXP）把低权限服务账号换成 Administrator 或 SYSTEM 的做法，只讲 MSF、CS 这类工具的现成利用。

## 三个变量叠加出「Web 权限为什么低」

教材把 Web 权限与 Windows 系统权限的落差拆成三个叠加的变量：

- **搭建方式**：集成软件（宝塔、PHPStudy、XAMPP）以安装者身份启动，Web 权限≈安装用户权限，通常不用提权；自行搭建由服务自身身份启动，落在应用池账号，必须提权；[Docker](https://docs.docker.com/get-started/) 一类虚拟化环境还要先逃逸容器。
- **脚本语言**：教材给的排序是 JSP > ASP.NET > ASP = PHP。JSP 跑在 JVM 上，后门连上去就是系统权限，所以靶场里不放 JSP；ASP、ASP.NET、PHP 权限接近，都低。
- **Windows 账号层级**：System 最高（`C:\Windows` 管理员删不掉，它能删），往下是 Administrators、Users，最下面是 IIS APPPOOL、.NET、PHP 这类特殊组应用账号，比 Users 还低。

根因一句话：以软件形式启动就继承安装者身份，以服务自身启动则受服务配置约束。层与层之间的提权难度并不一样：从管理员提到 System 属于用户级提权，一条命令或一个工具就能成，和本节这种从应用池账号借系统漏洞往上爬不是同一层。判断不必先问对方怎么搭的，连上去敲一次 `whoami` 就够。落差的实证是能不能做成事：本机执行添加用户成功，同一条 `net user` 在 WebShell 里返回「拒绝访问发生错误」。

## MSF：先扫洞，再用对应 EXP 换会话

自行搭建的站是溢出提权的主场。流程五步：用 `msfvenom` 按 `windows/meterpreter/reverse_tcp` 生成 exe，`LHOST`、`LPORT` 指向回连地址；传进 Web 目录；执行反弹；在 `exploit/multi/handler` 上起监听，`lhost` 填 `0.0.0.0` 表示监听所有网卡、`lport` 与后门一致；上线。

上线后 `getuid` 仍是原来的低权限——执行后门不改变会话权限，必须靠 EXP 换出高权限会话。找洞用 `post/multi/recon/local_exploit_suggester`：`show options` 看参数，`set showdescription true` 让结果带说明，`set session <编号>` 后 `run`，一次比对两千多个 exploit；绿色表示可能存在，红色是「The target is not exploitable」。复制绿色项的模块路径 `use`，再 `set session`、`run`。讲义在 2008 上用的是 `exploit/windows/local/ms16_075_reflection_juicy`，严格说属于令牌反射（土豆家族前身），被归进本地提权模块一起演示。成功后 `getuid` 变 system，再回到刚才失败的添加用户处重敲命令，用户加进去了才算成立。

## CS：默认没有提权功能，靠插件补齐

同一套目标在 2016（IIS + ASP.NET）上 MSF 打不通：检测模块报有洞，`run` 之后既无新 session 也无报错，换 `lport 3344` 重起监听再试仍无反应，只能判利用不成立。哥斯拉按脚本类型给功能，.NET 站点的面板里多了土豆家族、内存马、端口扫描，但自带土豆逐个试全部失败。

于是转 CS。CS 默认不带提权，要靠脚本管理器加载 `.cna` 插件：工具目录打包传上去，先 `chmod +x` 给服务端与配套文件加执行权限（不加会报权限错误），用服务端 IP 和密码启动 `teamserver`，客户端连上后建监听器、生成后门、上传执行。回连慢就把 `sleep` 从一分钟改小。加载四个 `.cna` 后右键才出现提权菜单，「获取可提权漏洞」列出候选，用土豆类插件打到 SYSTEM；再用这个高权限会话把 CS 本体重新执行上线，得到 system 会话。验证用截图：低权限下截图报错，system 下正常出图。

## 溢出打系统，宝塔绕语言层

两条路线要分开。自行搭建的站权限天生低，打的是操作系统的溢出漏洞，洞与系统版本强相关：2008 能用的洞，2016 及以后大概率失效。

宝塔是集成软件，权限本来就高，只是被官方安全策略挡住而表现不出来：命令执行里 PHP 的常用系统函数被禁用，文件管理跨不出站点目录。这两条限制都在 PHP 语言层（`open_basedir` 管目录、`disable_functions` 管函数，本质是 php.ini 配置），不是系统限制；用哥斯拉的 `bypass open_basedir` 与 `bypass disable_functions` 放开后，`whoami` 直接是 system，再反弹回 MSF。这条路与装在哪版 Windows 上无关，属 [[集成软件 Bypass 提权]]。

## 工具吃的都是已经公开的洞

能打通的洞有共同点：公开时间够久，有人写了利用并调到稳定。

- 公开版 MSF 漏洞库旧、bug 也多，新版 payload 与老版本检测模块各有问题，讲义最后停在 6.2 这一中间版本才跑通。
- 后门常被直接查杀，改名重传只是临时办法，提权与[横向移动](https://attack.mitre.org/tactics/TA0008/)阶段都要先做[免杀](https://attack.mitre.org/tactics/TA0005/)。
- CS 插件整理的手段比公开版 MSF 新一些，但依赖第三方作者更新，断更就失效。
- 云服务器上第一个洞常复现不出来，新手优先用本地虚拟机搭靶场。

新披露的漏洞，工具来不及跟上，检测报红或利用不出会话都算正常。这时要自己找 EXP、比对补丁差异、逐个复现，属 [[补丁对比与 EXP 筛选]] 的活；实战中溢出只是「有现成 EXP 时的一条路」，走不通就换 [[土豆家族提权]] 或令牌窃取一类手段，路线选择见 [[权限提升与权限转移]]。

来源：第 132 天讲义；第 132 天视频笔记。相关：[[权限提升与权限转移]]、[[集成软件 Bypass 提权]]、[[土豆家族提权]]、[[补丁对比与 EXP 筛选]]

[[安全|返回安全]]
