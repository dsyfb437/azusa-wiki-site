---
tags: [安全, 蓝队, 待核对]
---

# 日志采集与 ELK 分析

日志采集与 ELK 分析是[[Web 入侵应急分析入口|应急响应]]中把散落在各主机与中间件上的日志成批收下来、集中到可检索平台上按时间与字段拉出攻击痕迹的做法，解决逐台登机器翻文件既慢又易漏的问题，产出止于线索与[[应急响应报告与值守文档#时间线是报告的骨架|时间线]]。

## 先定采集清单与时间基准

范围决定后面能查到什么，落点是「系统日志 + Web 日志」两路：

- **Windows**：`Security.evtx`、`System.evtx`、`Application.evtx`；装了 Sysmon 的连 `Microsoft-Windows-Sysmon/Operational` 一起收，PowerShell 的 `Operational` 日志常留命令原文。
- **Linux**：`/var/log/secure`（Debian 系为 `auth.log`）、`messages`、`cron`、`lastlog`、`wtmp` 与 `~/.bash_history` 一类命令历史。
- **中间件与应用**：IIS 的 `W3SVC` 日志目录、Apache/Nginx 的 `access.log` 与 `error.log`，加业务日志和数据库慢查询日志。

两条纪律要在打包前定死：**统一时区**，两边日志都按本地时间显示，跨机比对前先换算；**保留原始文件**，采集时算哈希、带目录结构整体打包，分析只在副本上做。

工具上，七牛 Logkit 是跨平台（Windows/Linux/Mac）的采集 agent，按配置读文件、切分字段后转发到 Elasticsearch、Kafka 等后端；观星应急工具的 `SglabIr_Collector` 面向 Windows 系统日志，一键收集自动打包，产出上传观心平台即可自动分析，适合没有自建平台的单机取证。

## Windows 日志的离线查看与规则化狩猎

拿到 evtx 先在本机过一遍，比直接上平台快：

- **FullEventLogView**：把 evtx 当表格读，按事件 ID、来源、级别、时间过滤并导出 CSV，先确认「某时段有哪些事件」。
- **LastActivityView**：从事件日志、Prefetch、注册表拼出程序与用户活动记录，回答「这台机器最近被人动过什么」。
- **LogonTracer**：专解析登录事件（`4624`），把账号、主机、IP 画成关系图，爆破与横向路径在图上最直观；它依赖 Neo4j。
- **chainsaw**：用 [[Sigma 规则与 SIEM 联动#Sigma、Suricata、Yara 各管一类数据源|Sigma 规则]]批量狩猎 evtx，命中输出 CSV，命令形如 `chainsaw.exe hunt output/ -s sigma/ --mapping mappings/sigma-event-logs-all.yml -r rules/ --csv --output results`；**APT-Hunter** 思路相同，按规则统计事件日志里的异常。

要盯的事件 ID 比较固定：`4624` 登录成功（重点看类型 3 与 10）、`4625` 失败、`4672` 授予特殊权限、`4648` 显式凭据登录、`4688` 进程创建、`7045` 服务安装、`1102` 日志被清除。`1102` 出现本身就是线索。

## Web 访问日志的快速统计

Web 日志是入口判断的第一现场：

- **360 星图**：支持 IIS/Apache/Nginx，改 `config.conf` 指向日志目录后运行 `start.bat`，直接出安全分析报告。
- **GoAccess**：按 `--log-format` 解析任意格式，`COMBINED` 是 Nginx/Apache 通用格式。出静态报告 `goaccess -f /home/wwwlogs/access.log --log-format=COMBINED > /root/aa.html`；加 `--real-time-html` 指向 Web 目录可边打边看。教材认为它强在流量统计，安全维度的判断要自己补规则。

落点不是「有多少访问」，而是几组对比：单位时间请求量突增的 IP、404/403 占比异常、URI 带 `union select`、`../` 一类片段的请求、UA 与 Referer 为空或与业务不符的请求、同一 IP 短时间遍历大量路径。

## ELK：把多机日志收成可检索的索引

| 组件 | 职责 |
| --- | --- |
| Elasticsearch | 存日志、建索引，检索与聚合在这一层 |
| Logstash | 采集、解析、转发日志给 Elasticsearch |
| Kibana | Web 端可视化，按时间与字段过滤、出图 |

教材给了三种接入方式：**上传文件**（日志文件直接导入平台，适合事后分析）、**特定部署导入**（在主机上装采集端持续推送）、**代理加入**（借代理把分散网段的日志汇总到一个入口再转发）。演示走前两种：先传日志文件建索引，再按字段做针对性分析。

索引建好后，Kibana 的检索按「时间范围 + 字段条件」组织，常用字段是 `clientip`、`request`、`status`、`EventID`；索引按天切分能让范围查询快很多。

## 从日志到线索：交付什么、容易错在哪

交付物是四样：**时间线**（首次告警到处置的关键节点）、**可疑 IP 与 URI 清单**、**涉及的账号与进程路径**、**每条的日志出处**，没有出处的结论在报告里站不住。

容易错的四处：时区没对齐导致时间线整体错位；日志轮转把关键时段切走；攻击者清过日志（`1102`、Linux 删 `secure`）留下的空白段，空白本身要当异常记录；把扫描器噪声误判成入侵。日志只能证明「发生过什么」，证明不了「没发生过什么」，结论必须与[[Web 入侵应急分析入口]]的文件、进程、内存证据互相对照。

把日志变成持续告警要靠规则：Sigma 管日志侧行为、Yara 管样本侧特征，见[[Sigma 规则与 SIEM 联动]]与[[Yara 规则与样本识别]]；爆破与挖矿的日志特征另见[[爆破事件定性排查]]与[[挖矿病毒应急响应]]。

来源：第 223、224 天讲义；本日无视频笔记。相关：[[Web 入侵应急分析入口]]、[[Sigma 规则与 SIEM 联动]]、[[Yara 规则与样本识别]]、[[爆破事件定性排查]]

[[安全|返回安全]]

![[安全#安全监测与事件记录|专题导航]]
