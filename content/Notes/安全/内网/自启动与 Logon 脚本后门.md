---
tags: [安全, 内网, 待核对]
---

# 自启动与 Logon 脚本后门

自启动后门是把载荷挂到系统已有的开机或登录自执行位置，Logon 脚本后门是把载荷写进用户登录脚本项；两者都以注册表值、文件或策略的形式落盘，重启与改密都清不掉，靠“什么时候有人启动系统或登录”来触发。

## 五类位置先按“谁执行、在哪个阶段执行”分开

Windows 没有单一的“自启动开关”，而是几条互不相干的加载链，每条链的执行主体不同，也就决定了它什么时候被触发。教材把它归成五类：

| 类别 | 位置 | 执行阶段 | 权限门槛 |
| --- | --- | --- | --- |
| 启动文件夹 | `Start Menu\Programs\Startup` | 用户登录后由 explorer 拉起 | 当前用户即可 |
| 注册表 Run | `HKCU`/`HKLM\Software\Microsoft\Windows\CurrentVersion\Run` | 用户登录后由 explorer 拉起 | HKCU 免管理员，HKLM 需管理员 |
| 服务 | `sc create` 注册的系统服务 | 开机时由服务控制管理器启动，早于任何登录 | 管理员 |
| 计划任务 | `schtasks` 创建的带触发器任务 | 由触发器决定：开机、登录或定时 | 当前用户任务免管理员，`/sc onstart` 与 `/ru SYSTEM` 需管理员 |
| 组策略脚本 | `gpedit.msc` 的启动 / 登录脚本 | 策略应用时由系统同步执行 | 管理员 / 域管 |

前两类的执行者是用户会话里的 explorer，所以**必须有一次交互式登录**；后三类不依赖用户登录，服务与计算机启动脚本在开机阶段就跑，这也是服务器场景优先选它们的原因。

## 启动文件夹和 Run 键：写在用户态，代价是必须有人登录

启动文件夹是这五类里最直接的一种：把 exe、bat 或 `.lnk` 丢进 `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup`，用户下次登录时由 explorer 逐个拉起。它有两个变体：当前用户的 `AppData\Roaming` 与所有用户的 `C:\ProgramData\Microsoft\Windows\Start Menu\Programs\StartUp`。

- 优点只有一条：写当前用户目录不需要管理员权限。
- 弱点同样明确：没人登录就不触发，机房里的服务器可能几周无人登录；而且任务管理器的“启动”页会直接列出来。

Run 键的效果与之相同，只是载体换成注册表。系统在登录时读取键值并逐个创建进程，结构示意：

```
reg add "HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\Run" /v <值名> /t REG_SZ /f /d "<载荷路径>"
```

`/v` 是值名、`/t REG_SZ` 是类型、`/f` 强制覆盖、`/d` 是数据。把根键换成 `HKLM` 这一行就变成对所有用户生效，前提是拿到了管理员；讲义把 HKLM 那份标注为“服务器键值（需要管理员权限）”。另有 `RunOnce` 子键，执行一次后由系统自行删除，适合只需要跑一次的场景。64 位系统上 32 位程序读的是 `HKLM\SOFTWARE\Wow6432Node\...\Run`，排查时两个位置都要看。

## 服务：开机即起，与有没有人登录无关

服务由服务控制管理器（SCM）在开机阶段启动，默认以 LocalSystem 身份运行，天生就是最高权限，也不需要任何用户登录。创建命令的结构是：

```
sc create <服务名> binPath= "<载荷路径>" start= auto
```

- `binPath=`、`start=` 等号后面必须留一个空格，这是 `sc` 的语法，漏掉会直接报错。
- `start= auto` 开机自启，`demand` 为手动；建完不会立刻启动，要 `sc start <服务名>` 或等重启；卸载用 `sc delete <服务名>`。
- 留痕相对明显：服务管理器可见、`sc query` 可查、系统日志会记 7045（服务安装）事件，路径落在临时目录或用户目录的服务尤其扎眼。
- 这条链和 [[Windows 服务启动与远程管理提权]] 里利用服务配置是同一套机制，区别只在目的：那边为了[提权](https://attack.mitre.org/tactics/TA0004/)，这边为了常驻。

## 计划任务：把“什么时候跑”交给触发器

计划任务的价值在触发器，可以让同一个载荷在开机、登录、每天某个时刻或每隔几分钟执行：

```
schtasks /create /tn <任务名> /tr "<载荷路径>" /sc daily /st 12:50
```

- `/sc` 选触发方式（`onlogon`、`onstart`、`daily`、`minute` 等），`/st` 是开始时间；`/sc onstart` 就得到一条与登录无关的启动项，比服务更容易随时调整时间。
- `/ru SYSTEM` 让任务以 SYSTEM 运行，`/rl highest` 提升运行级别，都不需要用户已登录。
- 留痕比服务更多：任务本身是 `C:\Windows\System32\Tasks\<任务名>` 下的 XML 文件，任务计划程序界面、TaskScheduler 日志和 4698 事件都能看到。
- [横向移动](https://attack.mitre.org/tactics/TA0008/)里用的是同一批命令，见 [[计划任务与 WMI 横向]]。

## 组策略脚本：同一条链在域里的批量放大

单机上用 `gpedit.msc`：用户配置 → Windows 设置 → 脚本（登录 / 注销），点“添加”选一个 bat，bat 的内容就是执行后门的那几条命令。域内则把 bat 放进 GPO 的计算机配置 → Windows 设置 → 脚本（启动 / 关机）或用户配置 → 脚本（登录 / 注销），策略下发到 OU 下的所有主机，等于一次给一批机器加自启动。

- 计算机配置的启动脚本在开机时以 SYSTEM 执行，用户配置的登录脚本在用户登录时执行，正好对应前面“要不要人登录”的分界。
- 本地策略的脚本落在 `%SystemRoot%\System32\GroupPolicy\`，域策略落在 SYSVOL 的 `Policies\{GUID}\` 下；这两处比注册表更值得查，因为正常业务极少用脚本做启动项。
- 脚本是同步执行的，登录脚本默认最长等 600 秒；后门若不尽快返回，用户会明显感觉登录变慢，这是它不如服务隐蔽的地方。参见 [[组策略 GPO]]。

## UserInitMprLogonScript 是另一条独立的登录触发链

`HKCU\Environment` 下的 `UserInitMprLogonScript`（REG_SZ）也接受一个脚本路径或整条命令行：

```
reg add "HKCU\Environment" /v UserInitMprLogonScript /t REG_SZ /d "<脚本路径或命令行>"
```

- 由 `userinit.exe` 在登录过程中调用，比启动文件夹和 Run 键更早，桌面还没完全加载就已经执行。
- 只写 HKCU，普通用户权限就够；代价是只对当前用户生效，且必须等这个用户交互式登录（远程桌面登进来也算一次）。
- 教材认为登录脚本能优先于杀毒软件执行，因此常被用来抢在杀软加载前运行；这条判断依赖杀软的启动顺序，不同产品差异很大，实践中要按目标环境实测。
- 值不只接受文件路径，也可以是一整条命令行，于是能做无文件形态：`powershell.exe -nop -w hidden -c` 后接 `IEX` 下载执行，地址写 `<靶机>`，磁盘上不留 exe，思路见 [[PowerShell 无文件落地与 C Sharp 参数调用]]。
- 与 [[映像劫持]] 里改 `Winlogon\Userinit` 的区别：那条改 HKLM、需要管理员、对所有用户生效、位于登录过程最早的一层；这条改的是 HKCU 环境变量，权限低一层，范围也小一层。

## 怎么选、查哪几处

选择基本由三个条件决定：有没有管理员权限、目标是不是没人登录的服务器、要不要一次覆盖多台。免管理员的三条（启动文件夹、HKCU 的 Run 键、`UserInitMprLogonScript`）全部绑定当前用户登录；要开机就起，只能落在服务、计划任务或计算机启动脚本上。长期维持的组合与取舍见 [[C2 远控维持]]。

排查时对着同一批位置看：

- 启动文件夹（用户目录与 `C:\ProgramData` 两处）、`Run`/`RunOnce`（HKCU、HKLM、Wow6432Node 三处）。
- `sc query` 里路径指向临时或用户目录的服务，以及 7045 事件。
- `schtasks /query` 与 `System32\Tasks` 下的非业务任务。
- `HKCU\Environment` 是否多出 `UserInitMprLogonScript`。
- `GroupPolicy` 目录下的脚本文件与 `gpreport` 结果。

这些手法的共同点是都借用系统既有功能，没有新增漏洞，所以查的不是“异常行为”而是“配置里多出来的那一项”，清理要逐项回滚并确认触发点已断，流程见 [[权限维持排查与清理]] 与 [[Windows 与 Linux 基线检查]]。

来源：第 192 天讲义。相关：[[映像劫持]]、[[组策略 GPO]]、[[计划任务与 WMI 横向]]、[[权限维持排查与清理]]

[[安全|返回安全]]

![[安全概念索引#终端行为与证据|专题导航]]
