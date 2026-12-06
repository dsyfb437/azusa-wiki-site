---
tags: [安全, 免杀, 待核对]
---

# APC 注入与进程镂空

APC 注入与进程镂空（Process Hollowing，俗称傀儡进程）是两种借合法进程运行自身代码的内存对抗手法：前者把 shellcode 挂进目标线程的异步调用队列，后者掏空一个挂起的合法进程再填入自己的代码。

## 两种手法共同的立足点：扫描看的是执行那一刻

静态查杀比对文件特征码，动态查杀比对运行中的内存，EDR 还会挂钩敏感 API 看参数与调用栈。只要 shellcode 已解密、已可执行的那一瞬间落在扫描窗口里，就会暴露。这两套手法本身不提供[免杀](https://attack.mitre.org/tactics/TA0005/)能力，定位是**隐蔽**：让进程名、父进程、模块归属看起来正常，把执行时机往后推。教材的判断很直接——单用它们「该杀还得被杀」，必须与混淆、分离、动态调用叠加（[[免杀对象与免杀目标]]）。

## 进程镂空四步：挂起、卸载、写入、恢复

1. 用 `CreateProcess` 带 `CREATE_SUSPENDED` 以挂起状态创建合法进程，目标常选 `cmd.exe` 这类系统进程；挂起态在进程列表里可见，但还不执行任何指令。
2. 取挂起进程的上下文与环境信息（`GetThreadContext`、`CONTEXT` 结构）。
3. 卸载原有内存镜像，常规做法是 `NtUnmapViewOfSection`。
4. `VirtualAllocEx` 在目标进程内按原镜像的基址与大小申请空间，`WriteProcessMemory` 写入 shellcode，`SetThreadContext` 改入口点，最后 `ResumeThread` 恢复线程——进程跑起来执行的就是写入的代码。

这四步走完，任务管理器里只剩被顶替的合法进程名；与 Hook 在原函数上写跳转不同，镂空换掉的是整块镜像。

## APC 注入：把任务排进别人线程的队列

APC（Asynchronous Procedure Call，异步过程调用）是 Windows 的并发机制：函数被排进指定线程的 APC 队列，等该线程进入可警告状态时执行，相当于在目标线程原本的活之外多塞一件事。实现分四步：

1. 定位目标进程 PID，用 `CreateToolhelp32Snapshot` 配 `Process32First`/`Process32Next` 遍历。
2. `OpenProcess` 取句柄（需 `PROCESS_VM_WRITE`、`PROCESS_VM_OPERATION` 一类权限），`VirtualAllocEx` 申请一块可读写内存。
3. `WriteProcessMemory` 写入 shellcode，`VirtualProtectEx` 改页为可执行。直接申请 `PAGE_EXECUTE_READWRITE` 的 RWX 页是扫描器重点，更稳的做法是先给 RW、临执行再改 RX。
4. `QueueUserAPC` 把 shellcode 地址作为回调排进目标线程队列，再让该线程恢复或进入可警告等待，回调随即执行。

## 进程欺骗：改的是创建参数，不是内存

同一份注入代码只改目标进程，上线进程名就随之改变（cmd 换成 notepad）。再进一步是用 `CreateProcess` 的 `STARTUPINFOEX` 配 `UpdateProcThreadAttribute`，把 `PROC_THREAD_ATTRIBUTE_PARENT_PROCESS` 指向另一个进程句柄，新进程的父进程 PID 就落到它头上，排查看到的父子关系随之失真。这一层不碰内存，属于伪装而非注入。

## 实测结果：裸 shellcode 全灭，混淆加分离才有活路

- 纯 APC 加载、shellcode 明文写在代码里，一编译即被杀。
- 加 XOR 混淆并与加载器分离后再注入，火绒不杀；360 要等一到三分钟才出结论（有云端上传过程），出结论后仍可上线并执行命令；Defender 第一次执行掉线、第二次执行上线且回显正常；卡巴斯基直接杀。
- 进程镂空同样只过火绒，360、Defender、卡巴斯基全杀；分离出的 shellcode 文件自身被杀时，加载器也就失去意义。

对照最能说明问题：同一份混淆，不带 APC 的版本被杀、带 APC 的版本能过，差别只在注入这一项。真正起作用的是混淆与分离（[[ShellCode 加密混淆与干扰识别]]、[[ShellCode 分离加载与传输通道]]），不是注入动作本身。

## 判断「是谁在杀我」的几个信号

- 回连间隔不要设 0。0 等于实时回连，内存扫描顺着连接就能抓；设成 1~3 秒给程序留出反应时间。
- 文件还在、进程还在，一敲敏感命令才掉线，是被**行为**拦截而非被杀；被杀的标志是杀软侧弹提示、文件消失。
- [C2](https://attack.mitre.org/tactics/TA0011/) 服务端多出控制不了的主机，多半是样本被平台或沙箱拿去分析了；原版 C2 的通信流量带默认特征，EDR 往往以流量为主要判据，所以后门与流量两条线都要改。
- 演示用的加载器依赖 `cmd.exe` 作宿主，换目标进程就跑不起来。

## 与相邻手法的边界

两套手法都要求先有合法进程、再往里写代码，区别只在触发方式：镂空改入口点，APC 靠线程队列回调。它们与 [[DLL 注入与内存核晶对抗]] 的分工也不同——后者加载模块文件、走 `LoadLibrary` 一类路径，留在模块列表里的痕迹与被掏空的进程是两类特征。傀儡进程后续的指纹清理见 [[傀儡进程与指纹特征消除]]；注入后要抹掉调用链特征则接 [[InlineHook 挂钩与动态 API 调用]]。

来源：第 152 天讲义；第 159 天视频笔记。相关：[[傀儡进程与指纹特征消除]]、[[DLL 注入与内存核晶对抗]]、[[ShellCode 分离加载与传输通道]]、[[InlineHook 挂钩与动态 API 调用]]

[[安全|返回安全]]

![[安全概念索引#终端行为与证据|专题导航]]
