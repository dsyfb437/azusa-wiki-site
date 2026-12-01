---
tags: [安全, 蓝队, 待核对]
---

# HIDS 主机入侵检测

HIDS（Host-based Intrusion Detection System）是在每台主机上装采集代理，持续记录进程、文件、登录、网络与内核行为，按规则与 ATT&CK 技术编号出告警的检测系统，用来补上流量侧看不见的落地行为。

## 与 NIDS 的分界：主机事件还是网络流量

教材把 IDS 分成两类：HIDS 检查主机上的事件，NIDS 检查网络流量。加密流量 NIDS 解不开，但它在主机上落下的文件、起的进程、连的地址 HIDS 都看得见；刚进边界就被挡掉的探测、不落地主机的横向尝试，只有 NIDS 有记录。设备部署里两者不是二选一，是同一套告警流程的两个数据源，见 [[NIDS 入侵检测]]。

## 两套软件的共同骨架：服务端加代理

Wazuh 与 Elkeid 的搭建都是两步：服务端部署、客户端加入。拆开是四层：采集代理、接入与规则分析、存储检索、展示运营。

- **Wazuh**：`wazuh-agent` 采集上报，`wazuh-manager` 负责解码、规则匹配、基线扫描与告警；4.x 起用 `wazuh-indexer`（OpenSearch 分支）存数据、`wazuh-dashboard` 查询展示，更早的 3.x 是 agent + manager + [[日志采集与 ELK 分析#ELK：把多机日志收成可检索的索引|ELK]] 的组合，所以教材的验收项里直接写了「ELK 分析」。
- **Elkeid**：`Elkeid Agent` 按插件拆分采集能力（collector 进程与网络、baseline 基线、scanner 扫描、journal_watcher 日志），`Elkeid Driver` 以内核模块或 eBPF 抓系统调用，`Elkeid HUB` 做规则编排与告警外发，`Elkeid Server` 与 `Elkeid Manager` 管接入和展示，用 `ElkeidUP` 一键部署，对机器规格与 Kafka、MongoDB、Redis、Elasticsearch 等依赖有要求。

采集面决定检测面：进程创建与命令行、文件落地与改动、网络连接、登录与提权、内核模块加载、容器内行为。Linux 侧靠 `/proc`、`auditd`、eBPF 或内核模块，Windows 侧靠 ETW、Sysmon 与安全日志。

## Wazuh：解码器与规则，加 SCA 基线

Wazuh 的检测链是「decoder 把原始日志切成字段，rule 匹配字段并给出 level，manager 汇总告警」。自定义规则放在 `/var/ossec/etc/rules`，解码器放在 `/var/ossec/etc/decoders`，自带规则集在 `/var/ossec/ruleset/rules`。配置文件是 `ossec.conf`：`<localfile>` 指定日志来源，`<syscheck>` 下的 `<directories>` 配文件完整性监控目录，`report_changes` 记录内容变化、`whodata` 追到改动进程与用户，`<rootcheck>` 做 rootkit 与策略检查。

基线检测由 SCA 承担，策略写成 YAML，`checks` 里逐项给出 `condition`（all 或 any）与 `rules`，结果按 CIS Benchmark 的通过率打分。讲义把「基线检测、ATT&CK 攻击、日志分析、漏洞自查」列为它的四项主功能，验收则按 ELK 分析、[[Windows 与 Linux 基线检查#先分清基线检查与应急排查|基线检查]]、病毒扫描、入侵检测四项走。

## Elkeid：全量行为采集与插件化验收

Elkeid 的主功能清单多了「资产探针」：先回答哪些机器装了、装的是什么，再谈检测。验收也更偏实操——看资产探针是否覆盖全量主机、跑一遍[[Windows 与 Linux 基线检查|基线]]检查、用 [C2](https://attack.mitre.org/tactics/TA0011/) 后门样本验证病毒扫描的检出、对靶机做一次爆破测试看入侵检测是否告警。四项里三项是主动构造行为再核对告警，比看配置文件更能说明代理是否真的在采。

## ATT&CK 映射：把点状告警连成链

HIDS 告警天然是点，ATT&CK 提供的是线。Wazuh 规则里用 `<mitre><id>T1110</id></mitre>` 给告警打技术编号，Dashboard 的 MITRE ATT&CK 模块再按战术分组统计。真正有用的是按时间把同一主机上的技术编号排开：T1110 爆破、T1078 有效账户、T1053 计划任务或 T1543 创建服务、T1055 进程注入、T1071 应用层协议 C2，一条链就出来了。

映射有两个常见失真：一是规则默认没打标，自定义规则不补 `<mitre>` 就永远看不到 ATT&CK 视图；二是一个行为对应多个技术、同一技术在 Windows 与 Linux 上落在不同事件 ID 上，只按技术编号检索会漏。跨设备规则联动交给 [[Sigma 规则与 SIEM 联动]]。

## 基线检查要落到会被利用的项

基线的意义不是合规打分，而是先把攻击者最顺手的入口堵死：弱口令与空口令、SSH 允许 root 密码登录、SMBv1 未关、补丁缺失、计划任务与启动项目录可写、sudo 免密。这些项在基线报告里是失败项，在入侵检测里就是高频命中项，两条线对得上时优先修。整改按「先修能被直接利用的、再修影响业务的」排序，改配置前留回滚方案，具体条目见 [[Windows 与 Linux 基线检查]]。

## 部署与运营的常见坑

- **代理掉线最常见**：先看最后在线时间与心跳，再怀疑规则。
- **采集面开太满拖垮业务机**：全目录文件监控、全量网络连接要收敛到关键目录与端口。
- **时间不同步**：告警[[应急响应报告与值守文档#时间线是报告的骨架|时间线]]与日志对不上，先统一 NTP。
- **默认规则级别低**：不少规则默认 level 不高、不进告警队列，需要按场景提级。
- **容器双采**：宿主代理与容器内代理并存会重复告警，选一条采集路径。
- **留存规划**：行为数据量远大于流量告警，索引与保留周期要提前定，见 [[日志采集与 ELK 分析]]。

检出之后的处置接的是[[Web 入侵应急分析入口|应急响应]]：进程链对不上就查 [[Rootkit 后门分析清除]]，外联可疑就查 [[C2 后门排查与封锁]]，CPU 异常就按 [[挖矿病毒应急响应]] 走。

来源：第 226 天讲义；本日无视频笔记。相关：[[NIDS 入侵检测]]、[[Windows 与 Linux 基线检查]]、[[日志采集与 ELK 分析]]、[[Sigma 规则与 SIEM 联动]]

[[安全|返回安全]]
