---
tags: [安全, 工具, 待核对]
---

# Xray PoC 开发

Xray PoC 开发是用 YAML 写一份「发什么包、怎么判定」的检测脚本，通过 `--poc` 交给 xray 加载，让扫描器认出自带规则库没有的新漏洞和不回显漏洞。

## 三段结构：name 起名、rules 发包判定、detail 出报告

官方文档把 POC 分三块：`name` 起名（形如 `poc-yaml-<组件>-<漏洞类型>`，只影响显示）；`rules` 是核心，`transport` 选 `http` 或 `tcp`，每条规则（`r0`、`r1`…）分 `request` 与 `expression` 两半——`request` 下的 `method`、`path`、`headers`、`body`、`follow_redirects` 拼出检测包，`expression` 给这条规则下结论，`search` 从返回包里提值供后续规则使用；`detail` 放 `author`、`links`、影响版本，扫描结果里那一屏漏洞信息由它渲染。`set` 是变量区，用不到就整段删掉。

## 回显型判定：状态码加关键字，注意 bcontains 的 b

```yaml
name: poc-yaml-<组件>-<漏洞类型>
transport: http
rules:
  r1:
    request:
      method: POST
      path: "/<接口路径>"
      headers:
        Content-Type: application/x-www-form-urlencoded
    expression: |
      response.status == 200 && response.body.bcontains(b"<特征关键字>")
expression: r1()
detail:
  author: <作者>
  links:
    - <漏洞公告>
```

- 请求参数从抓到的真实包抄，`path` 含 querystring；`headers` 里写的值会覆盖原始包的同名头。
- `expression` 用 `&&` 叠加条件，典型是「状态码 200 且返回含关键字」；顶层 `expression: r1()` 指定最终取哪条规则。
- `bcontains` 的 `b` 表示按字节串匹配（类似 Python 的 bytes），不带 `b` 是普通字符串判断。漏掉 `b` 是最典型的「文件能载入却扫不出」：YAML 语法没问题，判定是另一回事。

## 不回显 RCE：写死域名只能人工去平台看

Zyxel 防火墙命令注入一类漏洞，响应里不带执行结果，只能让目标主动访问一个我们看得见的地址。初学者做法是把 dnslog 域名写死在注入参数里，配 `manual: true`、判定只留 `response.status == 200`。这种 POC 永远不会在工具里报漏洞：域名不归扫描器所有，它没法判断请求是否到达，只能自己登录平台刷新看记录。教材认为写死域名只适合手工验证，不适合放进自动化扫描。

## 反连对象：newReverse 与 reverse.wait

把域名换成运行时生成的值，判定交给反连平台：

```yaml
set:
  reverse: newReverse()
  reverseURL: reverse.url
  reverseDomain: reverse.domain
rules:
  r0:
    request:
      method: POST
      path: /<命令注入接口>
      body: '{"<参数>":";<受控命令> {{reverseURL}};","data":"hi"}'
    expression: reverse.wait(5)
expression: r0()
```

`newReverse()` 生成一次反连会话，`reverse.url`、`reverse.domain` 是它的两种可用形态；`reverse.wait(5)` 表示发包后等 5 秒，这段时间内平台收到回连才算命中。JNDI 场景同理，把载荷里的地址换成反连对象给出的 URL，判定靠等待回连，触发条件见 [[JNDI 注入]]。

## 反连平台的服务端与客户端要两边对齐

- 服务端：选一台目标与扫描器都能访问的机器，按官方 config 覆盖配置（开关置 true、填端口与域名），执行 `xray reverse` 起服务。
- 客户端：`config.yaml` 里的认证字段、服务端地址、端口、域名要与服务端完全一致。只在一边改认证字段是最常见的翻车，现象是平台一直收不到请求、报远程服务相关错误。
- 域名：工具会在给定域名前再随机加一级[[域名资产收集|子域名]]，hosts 把主域名指到自己 IP 只解决主域名，随机子域名解析不到，于是平台收到包、工具仍不报漏洞；教材的结论是用真实域名并配好泛解析。
- 方向：要么目标与扫描器双向可达，要么把平台独立部署在公网、由本地客户端连上去。

另外 `config.yaml` 里的反连开关默认关闭，没有平台时它会让 POC 加载报错；调单条规则先置 false，跑反连 POC 再打开。

## 命令行、调试与靶场验证

- 加载：`xray webscan --poc ./test.yaml --url https://<靶机>` 只跑这一条，加 `--log-level debug` 看加载与判定细节；不带 POC 参数时用自带规则库扫全部。
- 调试：在 `config.yaml` 里配代理，把实际发出的包导到 Burp，和「正常触发漏洞的那个包」逐字段比对，就能分清是脚本写错还是环境没配好。
- 靶场：用 Vulhub 起 MinIO（CVE-2023-28432）练回显型判定，起 Log4j2（CVE-2021-44228）练反连型判定，目标统一写 `<靶机>`。顺序是先确认靶场漏洞真实存在，再确认自己的 POC 能报出，最后关掉反连配置重扫——官方自带 POC 也报不出来，就印证了「配置决定能不能扫到」。
- 翻车顺序：YAML 解析报错（带双引号的字符串没整串包住，外层换单引号）→ 载入成功但扫不出（表达式写错、少了 `b`）→ 平台收到回连但工具不报（子域名解析或两端认证字段没对齐）。

## 生成器能覆盖的范围与自己写 POC 的收益

线上实验室页面能按模板选条件、选「全部命中 / 命中其一」生成 `expression`，也能加变量，适合状态码加关键字这类简单场景；反连、多规则串联还得手写。自写 POC 的收益是把刚披露的漏洞当天并进自己的规则库，以及弄清扫描器检测不回显漏洞依赖哪些配置。教材指出 xray 的规则更新在高版本更及时，社区版可提交自写 POC 换积分升级；同类工作也能换到 [[Nuclei PoC 开发]]、[[Afrog PoC 开发]] 的语法体系里做，字段对应关系见 [[YAML 模板匹配与提取]]。

来源：第 103 天讲义；第 108 天视频笔记。相关：[[Nuclei PoC 开发]]、[[Afrog PoC 开发]]、[[YAML 模板匹配与提取]]、[[不回显带外通信]]

[[安全|返回安全]]

![[安全概念索引#检测规则与评估|专题导航]]
