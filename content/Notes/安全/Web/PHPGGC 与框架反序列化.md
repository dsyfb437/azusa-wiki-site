---
tags: [安全, Web, 待核对]
---

# PHPGGC 与框架反序列化

PHPGGC 是 PHP 的 `unserialize()` 载荷生成器：把 ThinkPHP、Yii、Laravel 等框架里现成的 gadget 链封装成链名，指定函数和参数就生成序列化串，不必自己找魔术方法、拼 [[PHP 反序列化与 POP 链]]。

## 魔术方法住在框架自己的目录里

反序列化要跑起来，入口得落到 `__wakeup`、`__destruct` 这类魔术方法上。业务代码里往往只有一处 `unserialize()`，全局搜 `__wakeup` 却一条都搜不到——这类方法写在框架自己的类里，不在开发者手写的控制器里。[[ThinkPHP 反序列化利用链]] 的门槛正在这里：链怎么走看得懂，第一条却拼不出来。

PHPGGC 补的就是这一段。它形如一个 payload 库加一个命令行生成器，可看作 ysoserial 的 PHP 对应物；已收录的链覆盖 CodeIgniter4、Doctrine、Drupal 7、Guzzle、Laravel、Magento、Monolog、Phalcon、Podio、ThinkPHP、Slim、SwiftMailer、Symfony、WordPress、Yii、ZendFramework 等。另有把 ysoserial（Java）、ysoserial.NET、PHPGGC、Python 原生四套生成器集成到 Web 界面的项目（NotSoSecure 的 SerializedPayloadGenerator），选语言、选链、选编码、填命令即可生成，PHP 那一栏背后就是 PHPGGC。

它只覆盖框架与第三方组件，不覆盖原生类：自己写的原生 POP 链还得按手工分析的路子构造。

## 命令行只认三段：链名、函数、参数

`phpggc -l` 列出全部链，后面跟框架名就只看该框架的：`phpggc -l thinkphp`、`phpggc -l yii`、`phpggc -l laravel`。生成时是「链名 + 函数名 + 函数参数」三段，第二段给 `system`、`exec` 一类函数，第三段给要执行的命令；链名形如 `ThinkPHP/RCE4`、`Yii2/RCE1`、`Laravel/RCE2`。

`-l` 的输出不只是链名，还带版本区间，选链前先看区间：

| 链族 | 命名 | 用途 | 版本线索 |
|---|---|---|---|
| `FI` | `ThinkPHP/FI*` | 文件写入（file write） | 5.0.4~5.0.24、5.0.0~5.0.3 两段 |
| `RCE` | `ThinkPHP/RCE*` | 命令/代码执行 | 各链单独标注区间 |
| `RCE` | `Laravel/RCE*` | 命令/代码执行 | 十几条，逐条核对 |

编码交给工具：`--base64` 出 base64，`--url` 出 urlencode。把生成的串抠出来手工再编码是常见翻车点，编码层数差一层就不触发。同一条链，PHPGGC 生成的串和网上 POC 明显不同，但只要功能等价（能读到文件、能执行命令）就是对的，不必逐字节比。

## 三个框架的入口形状不同

三类题的共同结构是：代码里有一个[反序列化](https://cheatsheetseries.owasp.org/cheatsheets/Deserialization_Cheat_Sheet.html)函数 → 设法控制进入它的变量 → 按框架版本生成 payload 提交，链本身不用自己构造。差别在入口。

- **ThinkPHP**：`public/index.php` 后接控制器/方法路由，再带一个 GET 参数进入 `unserialize()`。6.0.x 取 `RCE3`/`RCE4` 一类链，函数用 `system` 读 flag。网上 POC 能打通，但站点可能对 URL 另有一层过滤，payload 里补两个斜杠即可穿过——这是站点的过滤，与链无关，要单独试。
- **Yii2**：入口在 `code` 参数，代码先 base64 解码再交给反序列化函数，生成时必须带 base64 开关。取数前常要先过弱口令登录和源码泄露点，如 `index.php?r=site%2Fabout&view-source`。
- **Laravel**：源码直接给，POST 的 data 里就是[序列化](https://docs.oracle.com/javase/tutorial/jndi/objects/serial.html)串；代码对传入内容不做编码，生成时要带 urlencode 开关。版本多半没写明，Laravel 的链十几条，只能逐条试。

## 不回显就落到文件再访问

Yii2 那条链用 `system` 取文件时页面一片空白：命令跑了，没有回显通道。改成把结果写进站点目录下的文本文件（如 `1.txt`），再请求 `<靶机>/1.txt` 取内容。

这步常要试两三次：第一次访问是空的，说明这次写入没成功；重新生成、替换 payload 再提交，刷新后内容才出来。路径既要可写又要可访问，缺一不可。

## 在成品 CMS 里从版本走到触发点

拿一套 ThinkPHP 开发的成品源码，顺序固定：

1. **定版本**：全局搜版本号或框架固定版本文件（`thinkphp/base.php`、`composer.json` 一类）。太老的版本（如 3.2.3）不值得往下做，换一套。
2. **对链**：拿版本去 `phpggc -l` 里比，`FI` 与 `RCE` 都有对应区间，链这边到此结束。
3. **找触发点**：全局搜反序列化函数，重点不是「有没有」，而是「在哪」——框架自带目录里的调用不算，要的是开发者写在 `application` 等业务目录、参数又可控的那一处。

教材认为版本符合公开漏洞不等于该程序有洞；只有业务代码里存在「可控输入 → 进反序列化」，才谈得上套链。这一层是在别人挖出的框架漏洞之上到 CMS 里找入口，见 [[CMS 反序列化与实战挖掘]]。

## TP 5.0.24 的链最后落在 call_user_func

公开分析里的入口是 `__destruct`（对象销毁时触发），走向大致是：

1. `Windows` 类的 `__destruct` 调 `removeFiles`；
2. `removeFiles` 里用文件名做「文件是否存在」的判断，触发 `__toString`；
3. 进到 `think\Model` 的 `toArray` / `toError`；
4. 其中调用不存在的方法，触发 `__call`；
5. 落到 `think\Request` 的 `__call`；
6. 最终到 `call_user_func`，function 与 args 两个值可控。

控住这两个变量就是代码执行。反序列化链最后都要落到一个危险函数上（`assert`、文件包含、`call_user_func` 一类），链的价值是把入口到危险函数的这段路找出来，这也是这类漏洞总和 RCE 绑在一起的原因。

## 工具跑在 Linux 上

PHPGGC 只有 Linux 版，没有 Windows 版。集成平台则装 Windows：Windows Server 2012 以上 64 位、IIS、.NET 4.0 以上；云主机安全组放行全部协议和端口，建站后目录给足权限，再把应用程序池的 .NET 版本调到 4.0 以上——IIS 报 500 基本就是目录权限和应用程序池版本这两件事。

平台里 PHP 那栏生成不出结果也正常：服务器没装 PHP 环境，PHPGGC 又没有 Windows 版；Java、.NET、Python 三栏不受影响。实战里更省事的是本机 Linux 装 PHPGGC，把平台当链清单和编码参照。

## 先有源码，再谈链对不对得上

先看有没有源码（没源码的框架反序列化基本无从下手）→ 定框架与版本 → `phpggc -l` 对区间选链 → 确认入口参数与编码要求 → 提交，不回显就改落文件。

工具解决「链太复杂、人写不动」，不解决「有没有漏洞」：链生成得出来、版本也对得上，但业务代码里没有可控入口，就是没洞。

来源：第 62 天讲义；第 65 天视频笔记。

## 关联

- **前置** [[PHP 反序列化与 POP 链]]：先按那篇把魔术方法与触发动作对上号：`__destruct` 必走、`__toString` 由文件存在性判断带出、`__call` 接不存在的方法，链分起点、跳板、终点，才看得懂 `phpggc -l` 里的链名在走哪段。
- **对比** [[ThinkPHP 反序列化利用链]]：同一件事的两条路：那篇手工跟 `Windows::__destruct` → `removeFiles` → `__toString` → `__call`，自己写类补 `$files`、`append`，条件差一条就断；本篇一条 `phpggc ThinkPHP/RCE4` 直接出串。
- **后续** [[CMS 反序列化与实战挖掘]]：链生成出来只算拿到利用条件，下一步按该篇只搜业务目录里的 `unserialize()`、排掉 think 自带目录，从 `application` 那处可控入口反推参数与请求头，才谈得上打。
- **并用** [[ThinkPHP 框架安全]]：版本判别靠它：那篇在同一套 `param()` 加 `where()` 的规矩写法上比 5.0.14 与 5.0.22，说明落进区间就照旧被打穿；本篇再拿这个版本去 `phpggc -l` 对链。

[[安全|返回安全]]

![[安全概念索引#解析器与对象构造|专题导航]]
