---
tags: [安全, 蓝队, 待核对]
---

# Rootkit 后门分析清除

Rootkit 后门分析清除是在已被入侵的 Windows 或 Linux 主机上，找出借内核驱动、LKM 或用户态钩子隐藏起来的进程、端口、文件与启动项，再查毒、卸载并复扫验证的应急处置，要解决的是「常规命令看不到」这件事。

## 隐藏的实现路径：伪造查询结果，而不搬走对象

Rootkit 不把进程和文件挪到别处，只是让查询接口返回一份少了它们的清单。按工作层面分两类：

- **内核态**：Windows 写驱动挂内核回调，过滤 `NtQuerySystemInformation` 一类枚举调用；Linux 编 LKM，改任务链表或 `file_operations`。开源演示项目 r77-rootkit（Windows，隐藏进程、网络、文件，并写注册表与启动项）与 Reptile（Linux，隐藏进程、网络、文件，带隐蔽的引导持久化）都属此类。
- **用户态**：劫持 `ntdll` 导出函数，或在 Linux 上经 `/etc/ld.so.preload` 挂钩 `readdir`、`open`，只对特定进程生效。

对象始终存在，仍占 CPU、内存、端口与磁盘，所以检测的落点不是「有没有异常进程」，而是「换一套视图还能不能看到它」，两套视图的差值就是隐藏对象。

## Windows：从隐藏进程追到驱动与注册表

1. **换枚举来源**：火绒剑能列出被钩子过滤掉的隐藏进程；OpenArk 把进程、内核驱动、回调、网络、注册表与启动项放在一个界面里，适合顺着进程看到驱动；教材另列 unhide 用于比对进程与端口。
2. **进程对驱动**：隐藏进程的宿主通常是一个加载了驱动的服务。查 `HKLM\SYSTEM\CurrentControlSet\Services` 中类型为内核驱动的项，看 `ImagePath` 是否落在 `System32\drivers` 之外、有无签名、创建时间是否在入侵窗口内。定位到驱动，才解释得通进程为什么杀不掉。
3. **先摘钩子再动手**：驱动在跑时 `taskkill` 会被拦，顺序应是停驱动服务、确认进程可见、再杀进程删文件。若已确认是某个开源项目，优先用项目自带的卸载入口还原，比手删注册表干净。
4. **启动项复核**：`Run`/`RunOnce`、服务、计划任务之外，重点看 `Image File Execution Options` 的 `Debugger` 值，它能在不改原程序的情况下接管执行，见[[映像劫持]]与[[自启动与 Logon 脚本后门]]。

## Linux：/proc 是原始视图，ps 与 ss 是加工过的

`ps`、`ss`、`ls` 都经 libc 读 `/proc`，恰好是用户态 rootkit 最容易下钩的地方，所以判断隐藏要从读取层次往上比：

- **进程**：`ps aux` 的 PID 与 `/proc` 下纯数字目录逐一比对，多出的目录即被隐藏的进程；`readlink /proc/<pid>/exe` 看可执行文件的真实路径。
- **端口**：`ss -antp`、`netstat -antp` 与 `/proc/net/tcp`、`/proc/net/udp` 的十六进制记录对不上，差额就是隐藏连接。
- **模块**：`lsmod` 与 `/proc/modules`、`/sys/module` 交叉，某模块在 `/sys/module` 有目录却不在 `lsmod` 输出里，是 LKM 隐藏的典型痕迹。Reptile 这类模块由引导项加载，只删 `.ko` 不清 initramfs 或 `/etc/modules`，重启后照样回来。
- **文件**：`du -s` 的总量与 `df` 的已用空间差得离谱，说明有文件对 `readdir` 不可见；`lsof +L1` 找已删除但仍被占用的文件，能定位落地样本。
- **工具**：unhide 用多种技术交叉比对，专找 rootkit 与 LKM 藏起来的进程和 TCP/UDP 端口；chkrootkit 与 rkhunter 走特征与基线比对，`rkhunter --check` 全量检查，`rkhunter -c --rwo` 只输出告警，`--skip-keypress` 免交互，安装用 `./installer.sh --install`。两者误报不少，报出的项要回到进程与文件上人工确认。

用户态后门的落点还包括 `/etc/ld.so.preload`、`rc.local`、systemd 单元、cron 与 SSH 授权文件，处置见[[Cron 与 Rootkit 后门]]与[[PAM 与 OpenSSH 后门]]。

## 查毒：clamscan 的范围与处置参数

ClamAV 是开源反病毒引擎，`clamscan` 负责扫描，强项是落地后门文件而不是 LKM 本体：

- 先用 `clamscan /` 对 `<靶机>` 全盘过一遍；单目录 `clamscan /bin/`；递归且只显示感染项 `clamscan -r -i <目录>`。
- 处置二选一：`--remove` 直接删除，`--move=<隔离目录>` 移入隔离区；都可配 `-l /var/log/clamav.log` 留日志，事后从日志 `grep "FOUND"` 拉出命中清单。
- 常扫 `/etc`、`/bin`、`/usr`、`/var`，配 `--max-dir-recursion=5` 限递归深度，避免全盘拖太久。
- 教材示例对 `/home` 直接 `--remove`；取证场景更稳的是先 `--move` 隔离、留样本再删。扫描前先更新病毒库，否则新样本一律漏。

## 清除顺序：取证在前，卸载在中间，清持久化收尾

1. **留证**：断网隔离但不关机，先取内存与磁盘镜像，记录隐藏对象、驱动/模块名、哈希与加载时间；关机可能让内存里的隐藏进程与未落地的模块一起消失。
2. **摘隐藏层**：Windows 停驱动服务并从服务表删除；Linux 用 `rmmod <模块名>` 卸模块，被占用时进救援模式处理；用户态钩子先删 `/etc/ld.so.preload` 里的对应行。
3. **删实体**：驱动文件、`.ko`、落地样本与同目录配置一并删除，哈希留档。
4. **清持久化**：Windows 清驱动服务项、`Run`、计划任务与 IFEO；Linux 重建 initramfs（`update-initramfs -u` 或 `dracut -f`），清 `/etc/modules`、`/etc/modprobe.d`、`rc.local`、systemd 单元与 cron。
5. **重装兜底**：确认不了家族、或隐藏对象反复出现时，从可信介质重装比「删干净」可靠。教材的处理也分两条：识别得出项目就用它的工具还原，识别不出就用隐藏检测定位。

## 清场验证：重启后再用另一套视图看一遍

清零的标志不是当场看不到，而是重启后依然看不到：

- **隐藏检测复跑**：unhide、OpenArk、火绒剑的隐藏项为空；`ps` 与 `/proc` 计数一致，`ss` 与 `/proc/net/tcp` 一致，`lsmod` 与 `/sys/module` 一致。
- **特征扫描复跑**：`rkhunter --check`、chkrootkit、`clamscan -r -i` 对重点目录零命中，或命中项都能解释清楚。
- **持久化回归[[Windows 与 Linux 基线检查|基线]]**：驱动与模块清单、启动项、计划任务与[[Windows 与 Linux 基线检查]]的基线对照无新增，异常进程与端口在观察窗内不复发。
- **补监测规则**：把命中的哈希与行为写进[[HIDS 主机入侵检测]]与[[Yara 规则与样本识别]]，否则同一批样本换台机器还会中。

仍有残留，说明存在第二套隐藏机制或没清掉的加载点，应退回重装；验证通过才算本次应急结束，回连与横向部分另按[[C2 后门排查与封锁]]处理。

来源：第 222 天讲义；本日无视频笔记。相关：[[Cron 与 Rootkit 后门]]、[[Windows 与 Linux 基线检查]]、[[HIDS 主机入侵检测]]、[[Web 内存马查杀]]

[[安全|返回安全]]

![[安全概念索引#终端行为与证据|专题导航]]
