---
tags: [安全, 蓝队, 待核对]
---

# Sigma 规则与 SIEM 联动

Sigma 是用 YAML 描述日志检测逻辑的通用开放签名格式：规则写一次，再编译成 Splunk、Elasticsearch 等平台各自的查询语法，解决「每个 SIEM 各写一套检测语句、换平台全部作废」的问题。

## Sigma、Suricata、Yara 各管一类数据源

三者差别只在输入数据：Sigma 读日志，Suricata/Snort 读网络流量，Yara 读二进制样本。Sigma 与 Yara 同用 YAML，Suricata 用 rules 语法（见 [[Suricata 规则开发]]）。选型先问手上有什么：有 evtx、`access.log`、审计日志走 Sigma，只有 pcap 走 Suricata，只有样本走 [[Yara 规则与样本识别]]。

日志采集另见 [[日志采集与 ELK 分析]]；Sigma 管收上来之后的自动筛选。

## 决定转换结果的是 logsource、detection、tags

规则必备 `title`、`id`、`status`、`description`、`author`、`date`、`modified`、`references`、`tags`、`logsource`、`detection`、`falsepositives`、`level`，其中只有三组真正影响编译产物：

- **`logsource`**：声明吃哪类日志，常见写法是 `category: webserver`，或 `product: windows` 配 `service: security`。转换器按它挑字段映射，写错等于把规则投到没有该字段的索引上。
- **`detection`**：匹配块 + 可选过滤块 + `condition`。最简形态是 `keywords` 直接列字符串、`filter` 排除噪声，写成 `condition: keywords and not filter`；规范写法把块命名成 `selection`、`filter_1`，条件写 `selection and not filter_1`。
- **`tags` 与 `level`**：`tags` 填 ATT&CK 编号（如 `attack.initial_access`），随告警带出统计覆盖度；`level` 取 informational 至 critical，用于分级。

`falsepositives` 写已知[[安全检测的误报与漏报|误报]]形态（漏洞扫描、运维批量操作），比堆过滤可控。

## sigma plugin 装后端，sigma convert 出查询

规则集在 `github.com/SigmaHQ/sigma`，工具分两代：

| 版本 | 工具 | 转换命令 |
| --- | --- | --- |
| 老版本 | `legacy-sigmatools` 的 `sigmac` | `./sigmac -t splunk -c <源配置> ../rules/<规则>.yml` |
| 新版本 | `sigma-cli`（pySigma） | `sigma convert -t splunk --pipeline <源配置> ../rules/<规则>.yml` |

后端是插件，先看再装：`sigma plugin list` 列支持平台，`sigma plugin install splunk`、`sigma plugin install elasticsearch` 按需装。`-t` 指定目标平台，`-c` 与 `--pipeline` 指定字段映射配置（源配置）。

## 字段映射不通，规则会静默失效

最大的坑：Sigma 字段名是抽象层，`EventID` 在 Splunk 里可能叫 `EventCode`，在 Elastic 的 ECS 里叫 `event.code`，`CommandLine` 则对应 `process`。查询语法正确、字段不存在，结果永远零命中——看着像「没有攻击」，实际是规则没接线。

验收三步：确认目标索引的字段名、事件 ID 表示（十进制还是十六进制）与时间格式；检查 `sigma convert` 产物落到哪个字段；回放历史数据比对命中量与已知事件。

## 一条用户添加规则的骨架

```yaml
title: 系统用户添加
logsource:
  product: windows
  service: security
detection:
  selection:
    EventID: 4720
  condition: selection
level: medium
```

同族规则换 `selection`：爆破看 `4625` 高频失败，Web 攻击看请求 URI 里的 `union select`、`../` 片段，Webshell 工具看 UA 里的 `antSword` 一类固定标识。换到 Linux 则看 `useradd` 与 `/var/log/secure` 的 `Failed password`，`logsource` 改 `product: linux`。

## Splunk 侧要补的聚合与阈值

Sigma 只管事件级匹配，`| stats count by <字段> | where count > <阈值>` 这类聚合窗口、阈值、告警抑制必须自己在 SPL 里补。爆破就是典型：规则匹配 `4625`，Splunk 侧还要按 `src_ip`、`user` 分桶统计单位时间次数，才构成「爆破」这个判断，口径与 [[爆破事件定性排查]] 一致。

Web 攻击同理，命中后按 URI、状态码聚合，否则扫描器噪声会刷满告警池。命中量长期为零也要查：先怀疑字段映射，再怀疑日志源没接。

## 接进 SOC 闭环后维护什么

链路是日志源接入、规则映射、告警、分级、研判、工单，Sigma 占前两环：日志源清单（Windows 安全日志、Sysmon、Linux audit、Web `access.log`、代理与 DNS）决定能写什么规则，规则库决定覆盖多少 ATT&CK 技术。

规则有寿命：字段改名、日志源更换、业务上线都会让旧规则失准。按季度回放做回归，命中量断崖下降先查映射与采集链路，而不是先删规则；误报集中的规则收紧 `condition` 或降 `level`，别用白名单硬压。

来源：第 234 天讲义；本日无视频笔记。相关：[[Suricata 规则开发]]、[[Yara 规则与样本识别]]、[[日志采集与 ELK 分析]]、[[爆破事件定性排查]]

[[安全|返回安全]]

![[安全#安全监测与事件记录|专题导航]]
