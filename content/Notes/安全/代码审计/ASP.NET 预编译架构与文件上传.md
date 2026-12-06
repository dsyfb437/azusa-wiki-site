---
tags: [安全, 代码审计, 待核对]
---

# ASP.NET 预编译架构与文件上传

ASP.NET 预编译是把整站 aspx 连同后台代码编译成 dll、在 bin 目录留下 `.compiled` 标记文件的部署形态；审计它的文件上传，源码里只剩一句标记提示，得靠标记文件找回 dll 才读得到逻辑。

## aspx 只剩一句「预编译工具生成标记文件」

常规 ASP.NET 站点是 aspx 管显示、dll 管逻辑，页面头部用 `Inherits`、`CodeBehind` 指到代码隐藏类，`CodeFile` 指向源码文件，读法见 [[ASP.NET 继承架构审计]]。预编译把这条链拉长一层：

- 常规：`xxx.aspx` → `bin\xxx.dll`
- 预编译：`xxx.aspx` → `bin\xxx.aspx.<hash>.compiled` → `bin\xxx.dll`

打开目标 aspx，只剩「预编译工具生成标记文件，不应删除」。`.compiled` 里只有两样东西：该 aspx 的路径，以及对应 dll 的路径与类名。由此派生两个影响——审计追踪多一层，文件解析也多一层，后者决定后门能否跑。

## 定位 dll 的顺序是先认文件名再对路径

动作是固定的：在 `bin` 里按 aspx 文件名找同名 `.compiled`（两者常同目录）→ 打开读出 aspx 路径，与手里那条路由核对 → 拿它记录的 dll 名去反编译，工具用 dnSpy 或 ILSpy，思路见 [[DLL 反编译与 EXE 逆向]]。

三个坑先记：**别用「搜索文件内容」找 `.compiled`**，它只搜文本、搜不到文件名，要按文件名加后缀筛选。**同名候选往往不止一个**，有的指向 `Website/upload` 却名字不对，有的指向别的目录，只能逐个对路径。**开 dll 前核准名字**，实践中常有人开成 `upload_imagine` 那份，代码自然对不上。

## 反编译代码里只看三件事：表单名、大小上限、类型判断

以畅捷通 T+（≤17 版本）的 `/tplus/SM/SetupAccount/Upload.aspx` 为例：`bin` 里筛出的标记文件 `upload.aspx.9475d17f.compiled` 指向 `App_Web_upload.aspx.9475d17f.dll`，反编译后落在 `CommonPage_SetupAccount_Upload` 类上，初始化方法做三件事：

- 取表单名 `fi1` 的文件，长度超过 `204800` 返回超限提示；
- 未超限则判断类型，只放行一组 `image/*`（jpeg、bmp、gif、pjpeg，没有 png）；
- 通过后把内容写进站点源码下的 `images` 目录。

漏洞在第二条：只校验请求里的 `Content-Type`，不看扩展名与文件真实内容，属标准 MIME 绕过，见 [[文件上传校验绕过]]。构造时三处不能错：表单名 `fi1` 不能改、`Content-Type` 写成图片类型、`filename` 后缀随意（包括 `aspx`）。反向验证：`image/png` 传不上去，`image/jpeg` 就成，说明只读请求里的类型字段。

## 返回 200 却没落盘，问题在 Global 的短路判断

把包发到 `<靶机>`，响应 200，`images` 目录却什么都没有，页面其实是登录提示。这是第二个漏洞：上传点需要登录，而鉴权链上有一处短路。引用关系为 `App_global.asax` → `App_Web_global.asax.cs.cdcab7d2` → `Ufida.T.Web.Http.Global.Application_PreRequestHandlerExecute`，方法里判断请求中的某个参数，该参数为真就跳过后面的校验，于是地址后追加 `?preload=1` 即可未登录访问，跟法见 [[鉴权逻辑与脆弱验证]]。

教材认为这是**鉴权绕过叠加上传**：单看上传只是「能在图片目录写任意后缀」，配上未授权才成高危，后来被用于植入后门与挖矿。这类系统多半不开放注册、账号由管理员后台添加，没账号时只能转向鉴权缺陷。

## 正向反查地址，反向追到 dll

两条线互为反向。正向从代码到地址：搜 `SaveAs` → dll 里的写盘逻辑 → `.compiled` → aspx，得到 `/tplus/SM/SetupAccount/Upload.aspx`；反向从功能到代码：出问题的功能是头像上传、路径带 upload，抓包拿地址与表单名再回源码找文件。

反编译代码没有完整工程结构，跳转跳不过去；查「谁调用它」只能搜类名与方法名，或按命名空间去 `bin` 同名目录找 dll。

## 后门要凑齐三件套才能被解析

只把 aspx 传上去再访问会报「未编译」：预编译站点必须有 `.compiled` 和 dll 才解析该页面。先在本机预编译：

```
aspnet_compiler.exe -v \ -p <后门所在目录> -d <输出目录>
```

`-v` 给虚拟路径，`-p` 指源码目录，`-d` 指输出目录；输出目录里得到 `bin\` 下的 dll（后门封在程序集里）和 `<名字>.aspx.compiled`（内含 aspx 路径与 dll 指向）。

利用时把 dll 与 `.compiled` 一起送进 `bin`，aspx 按它内部写的路径放到网站根或对应子目录，三者到位页面才解析；删掉 `bin` 里那两个文件立刻报错，放回去又正常，说明三者绑定、缺一不可。把产物送进 `bin` 通常要靠目录穿越（`../`），前提是**目录可控、文件名可控**——上传点若会重命名或把落点限死在 `images`，产物摆不进 `bin`，整条链就废了。

## 预编译开关与验证边界

预编译是否生效由源码里的 `PrecompiledApp.config` 控制，里面是 true/false 开关，改完要重启服务；实践中方向容易记反，验证时看 aspx 里是标记文字还是真实页面代码更可靠。审计止于验证：说清成立条件（表单名、类型判断、鉴权短路）、对应路由、利用需要哪几个文件即可。

来源：第 115 天讲义；第 115 天视频笔记。

## 关联

- **前置** [[ASP.NET 继承架构审计]]：先把 `Inherits`、`CodeFile`、`CodeBehind` 三个指令的落点认清，才看得懂预编译把「aspx → bin 里的 dll」拉长成「aspx → .compiled → dll」这一层。
- **后续** [[DLL 反编译与 EXE 逆向]]：从 `.compiled` 读出 `App_Web_upload.aspx.9475d17f.dll` 后，要用 dnSpy / ILSpy 反编译，再按 `SaveAs`、`fi1` 这类关键字定位写盘逻辑。
- **上位** [[文件上传校验绕过]]：本条只比对请求里的 `Content-Type`（放行 jpeg、bmp、gif、pjpeg，不含 png），不看扩展名与真实内容，是通用 MIME 伪造绕过在预编译站点上的实例。
- **并用** [[鉴权逻辑与脆弱验证]]：`Application_PreRequestHandlerExecute` 判到 `?preload=1` 就短路放行，配合 `images` 目录能写任意后缀，两条缺陷叠加才凑成后门植入链。

[[安全|返回安全]]

![[安全概念索引#文件与对象存储|专题导航]]
