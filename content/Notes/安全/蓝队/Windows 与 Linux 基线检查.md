---
tags: [安全, 蓝队, 待核对]
---

# Windows 与 Linux 基线检查

主机安全基线检查是把账号、认证、服务、日志与网络等配置项按既定加固标准逐条核对，把「能跑就行」的主机收敛到可验证合规状态的过程。

## 先分清基线检查与应急排查

基线检查问的是「配置项是否等于期望值」，输出符合、不符合、不适用、例外；应急排查问的是「机器上有没有不该有的东西」，查行为与产物。可疑进程与预埋账户归 [[权限维持排查与清理]]，基线不对其定性。

## 定项：条目表要比标准薄一层

底稿通常取等保要求、CIS Benchmark、微软安全基线与发行版加固手册。照抄会有几百条，实践中按资产角色裁剪：对外 Web 机压服务最小化与日志，数据库机压网络暴露与账户，办公终端压补丁与外设。每条写清检查方法、期望值与风险等级。

## Windows 侧核查项

**账户与口令**：`net user`、`net localgroup administrators` 出清单，看 Administrator 是否改名、Guest 是否禁用、管理员组有无业务外账户；`net accounts` 读最小长度、最长使用期限、锁定阈值与持续时间，期限为「永不」或长度小于 8 记不符合。

**认证与远程**：`fDenyTSConnections` 判 RDP 是否禁用，开启时要求 NLA（`UserAuthentication`）；`Get-SmbServerConfiguration` 看 `EnableSMB1Protocol` 与 `RequireSecuritySignature`；匿名共享与空连接单列。

**授权与提权面**：`EnableLUA`、`ConsentPromptBehaviorAdmin` 确认 UAC 未关到底；`AlwaysInstallElevated` 两分支都要为 0；服务 `PathName` 是否含未加引号的空格，`Program Files` 之外的可写目录不该有服务二进制。

**审核与日志**：`auditpol /get /category:*` 至少覆盖登录、账户管理、策略更改、对象访问；安全日志容量与覆盖方式、是否被清空（1102）单独核；`EnableScriptBlockLogging` 决定 PowerShell 脚本块日志是否开启。

**网络与补丁**：`netsh advfirewall show allprofiles` 三个配置文件的 `State` 与入站默认动作；`systeminfo` 的补丁列表与 build 号对齐厂商公告；共享与 `WinRM`、`RemoteRegistry` 是否按需开启。

## Linux 侧核查项

**账户**：`/etc/passwd` 中 UID 为 0 的账户只应有 root；`/etc/shadow` 权限 000 或 640、属主 root；口令字段为空的账户要追，无密码登录的标记应为 `!` 或 `*`；系统账户的 shell 不该是 `/bin/bash`。

**SSH 与 PAM**：`/etc/ssh/sshd_config` 的 `PermitRootLogin`、`PasswordAuthentication`、`PermitEmptyPasswords`、`MaxAuthTries`；PAM 侧 `pam_tally2`／`pam_faillock` 的失败锁定与 `pam_pwquality` 复杂度；`sudoers` 里 `NOPASSWD` 与 `ALL=(ALL) ALL` 的条目逐条确认。

**提权面**：`find / -perm -4000` 得到的 SUID 清单与基线快照比对，新增项优先核；`/etc/crontab` 与 `/etc/cron.*` 属主为 root 且组与其他用户不可写；`$PATH` 不含 `.` 和可写目录。

**审计与网络**：`auditd` 是否运行、规则是否覆盖 `execve` 与敏感文件写入；`ss -lntup` 的监听端口对照业务清单；`sysctl` 的 `net.ipv4.ip_forward`、`rp_filter`、`tcp_syncookies`；`getenforce` 确认 SELinux 处于 enforcing。

## 工具只做采集，判定仍要人做

教材列出 Windows 侧的 Golin、d-eyes、FindAll、WindowsBaselineAssistant 与 Linux 侧的 Whoamifuck、Ashro_linux、linuxcheckshoot，把上述条目脚本化后批量出结果。强在快和全，弱在只有「符合／不符合」两态：本机不适用的条目、已审批的例外，工具并不知道。所以流程固定为脚本初判、人工复核、例外登记，原始输出留档，做法与 [[HIDS 主机入侵检测]] 同源。

## 整改口径：分级、备份、一次一类

高危项（对外弱口令与空口令、审计关闭、SMBv1、不必要对外端口）当班改，中危随变更窗口，低危随资产回收。改前导出注册表分支或把配置复制为 `.bak` 并记录原值，改后立即验证业务；一次只动一类，便于故障归因。改不了的条目走例外审批，写清原因、补偿措施与复查日期，不能在报告里记成「符合」。

## 复查：重跑、抽样、盯漂移

整改完成的判据是同一脚本重跑后只剩「符合」，而不是「命令执行没报错」。再抽一到两成「符合」项手工复核，防脚本误判；新机上线、打补丁、换版本后重跑，形成漂移记录。条目表、原始输出、整改前后对比与例外单归档，作为 [[应急响应报告与值守文档]] 的输入。

来源：第 214 天讲义；本日无视频笔记。相关：[[权限维持排查与清理]]、[[C2 后门排查与封锁]]、[[HIDS 主机入侵检测]]、[[应急响应报告与值守文档]]

[[安全|返回安全]]

![[安全#安全监测与事件记录|专题导航]]
