---
tags: [安全, 免杀, 待核对]
---

# AMSI 与 ETW 绕过

AMSI 与 ETW 绕过是两条针对 Windows 自带机制的对抗手法：在目标进程里停掉脚本内容扫描接口 AMSI、阻断事件跟踪 ETW 的写事件函数，让 AV/EDR 与人工分析看不到 PowerShell 与 .NET 载荷在执行什么。

## AMSI 是脚本送进引擎前的统一送检口

AMSI（Antimalware Scan Interface）是系统自带的接口，不是杀软自带的组件，文件在 `Windows\System32\amsi.dll`。凡是走脚本引擎执行的内容，都要先被它捕获、去混淆，再转给已接入的反恶意软件产品：PowerShell 脚本与交互式输入、Windows 脚本宿主（`wscript.exe` / `cscript.exe`）、JavaScript 与 VBScript、Office VBA 宏、.NET 程序集。触发点集中在两个导出函数上，`AmsiScanBuffer` 扫缓冲区，`AmsiScanString` 扫字符串。

接入与否决定这套对抗打谁。卡巴斯基与 Windows Defender 接这个接口，火绒与 360 不接，对后两者改 AMSI 不会有反应。教材认为国内杀软基本不调用该接口，这类绕过主要面向国外杀软与 EDR 产品。典型现象是同一个后门文件静态不报，一执行就弹恶意内容，说明拦截发生在运行时、来自 AMSI，而不是文件被静态查杀。

## 用 Modules 与 x64dbg 把函数定位出来

两处观察足以确认要改的位置。进程视角：管理员起进程管理工具，筛 `powershell` 进程，看属性里的 Modules，能看到 `amsi.dll` 及其完整路径。函数视角：x64dbg 附加该进程，在 `amsi.dll` 的符号里找到 `AmsiScanBuffer`。反证同样直接，没加载 AMSI 的环境执行同一段语句不报，加载了就被阻止，差别只在那个 DLL 有没有被调用。

只做关键字层面的干扰，比如把 `AMSIUTIL` 拆开再拼接、插入 `@` 干扰符后再替换掉，能骗过按字符串匹配的那一层，对真正的扫描函数无效，所以手段最终要落到函数级。

## 停用扫描：改掉 AmsiScanBuffer 的入口指令

套路固定为四步：`LoadLibrary` 载入 `amsi.dll`，`GetProcAddress` 取 `AmsiScanBuffer` 的地址，`VirtualProtect` 把入口几字节改成可读可写可执行（`0x40`），写入补丁后再还原权限。补丁形态是前五个字节把返回值定成 `E_INVALIDARG`（`0x80070057`），最后一个字节 `0xC3` 即 RET，函数体不再执行，扫描等于失效；比起只写一个 `0xC3`，这种写法让调用方拿到一个明确的失败返回，而不是未定义结果。

三份实现等价。PowerShell 第一版用 `Add-Type` 内联声明 `LoadLibrary`、`GetProcAddress`、`VirtualProtect` 的 P/Invoke 再改写；第二版换成 `get_delegate_type` 与 `get_proc_address`，靠反射动态构造委托来取地址，避开 `Add-Type` 的特征；C# 版在同一进程里调同样三个 API。字符串一律拆开拼（`"am"+"si.dll"`、`"Amsi"+"Scan"+"Buffer"`），避免完整字符串进静态特征库。第一版与 C# 版更干净，第二版代码本身带特征——实测卡巴杀掉混淆后的第二版脚本，却不杀第一版。

## 绕过只活在当前进程，顺序是先停用后上线

两个对照实验划出了它的边界。其一，只混淆、不 bypass 也能过卡巴与 Defender，说明静态混淆本身有效，AMSI 绕过不是唯一解，两者的价值要摆在一起才看得清。其二，同一个 PowerShell 窗口里执行含 `AMSIUTIL` 的语句被拦，跑过 bypass 脚本后同一句不拦，关掉窗口重开又恢复拦截——补丁只改当前进程的内存，进程结束即失效，换一个进程照样被监控。

因此实战顺序是在同一会话内先停用、后上线：上线代码里的关键字一旦先出现，就会在扫描阶段被判恶意。这也解释了为什么单独执行上线命令会报「拒绝访问」，命令内容杀软事先并不知道，只有执行时 AMSI 才看。补上 bypass 后仍可能被拦，那是代码没有混淆、静态层命中了关键字特征，动态与静态两件事要分开记账。

## ETW 提供事件流，是给 .NET 载荷定性的依据

ETW（Event Tracing for Windows）记录用户态程序与内核驱动抛出的事件，也提供来自内核的跟踪，威胁情报很大一部分来自这里。它与攻击的交集落在 .NET 上：Cobalt Strike 一类工具的 `execute-assembly` 能在后门进程里再加载一个 .NET 程序集，不新起进程，进程列表里看不到额外条目；蓝队判断一个进程里套了几层，靠的就是 ETW 的事件流，以及进程管理工具里 `.NET Assemblies` 一项列出的 CLR 信息。AMSI 在 `amsi.dll` 中，ETW 的写事件函数封装在 `ntdll.dll` 中，可观察的导出函数是 `EtwEventWrite`。

## 阻断 ETW：同一套改首字节，验证看「载入」是否超时

手法与 AMSI 一致：起一个 `powershell` 进程，从 `ntdll.dll` 取 `EtwEventWrite` 的地址，改内存权限，首字节写 `0xC3`，还原权限后继续执行。函数一被调用就返回，事件不再写出。验证有两条路：进程工具里 `.NET Assemblies` 一直停在「载入」，最后报「由于超时已成功返回」，取不到内容；x64dbg 对比同一函数修改前后，原本的指令序列变成了 RET。用同样方式回看 `AmsiScanBuffer`，修改位置与代码写入的值对得上。

工程上可以把两个过滤函数放进同一个 C# 上线项目，主函数按参数分派：`-S` 停 AMSI、`-T` 停 ETW、`-S -T` 两个都停再执行上线。

## 停在 R3 的局限与它的真实价值

这些改动都发生在用户层（R3），只压得住当前进程的内存；蓝队与杀软的分析一旦下沉到内核层（R0）仍能定性，对不接 AMSI 的火绒、360 则完全无效。实测把 ETW 代码加进项目、换项目类型重新打包、打乱 MD5 之后，Defender 依旧杀、卡巴不杀，说明检测点不止这两个，代码特征还在。

教材的判断是：AMSI 与 ETW 各是一层保护，bypass 就是把这一层关掉，对 PowerShell 渗透与 Office 文档木马都有效；这类技术原本来自逆向二进制，用在[免杀](https://attack.mitre.org/tactics/TA0005/)里是让杀软「致盲」，并不是[[免杀对象与免杀目标|免杀]]的全部。合理的位置是先做静态混淆与特征消除（[[PowerShell 无文件落地与 C Sharp 参数调用]]、[[Webshell 免杀与检测对抗]]），再叠这一层动态对抗，最后仍要按具体引擎逐个验证（[[免杀对象与免杀目标]]）。

来源：第 156 天讲义；第 156 天视频笔记。相关：[[PowerShell 无文件落地与 C Sharp 参数调用]]、[[抗沙箱、防调试与组合加载]]、[[免杀对象与免杀目标]]、[[Syscall 直调与 EDR 对抗]]

[[安全|返回安全]]

![[安全概念索引#终端行为与证据|专题导航]]
