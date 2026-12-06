---
tags: [安全, 红队, 待核对]
---

# Gophish 钓鱼平台

Gophish 是开源的钓鱼演练平台，把发件接口、邮件模板、落地页、收件人组拆成可复用对象，由 campaign 批量投递并逐条记录打开、点击与提交事件；它只解决批量编排与效果回收，本身不绕过 SPF，能否伪造发件人取决于上游 SMTP 与 [[SPF 发件认证绕过]] 的配合。

## 四个对象拼出一次投递

- **Sending Profiles（发件接口）**：填 SMTP 主机、端口、账号密码，以及 From 的显示名与地址。这里是「看起来是谁发的」的分叉口——From 写目标域就是伪造来源，写自建域名邮箱就是真实来源，两条路的模板与话术要分开准备。
- **Email Templates（邮件模板）**：正文是 HTML，可用 `{{.FirstName}}`、`{{.URL}}` 这类占位符做称呼个性化与落地页跳转；已有的真实邮件原文可以直接粘进来，保留原始排版通常比现写更可信。
- **Landing Pages（落地页）**：模拟目标系统登录页（见 [[网页克隆钓鱼]]），勾选 Capture Submitted Data、Capture Passwords 记录表单内容，并设置提交后跳转至真实站点，降低被察觉的概率。
- **Users & Groups（收件人组）**：CSV 批量导入 First Name、Last Name、Email、Position，组里的字段就是模板变量能取到的值。

配置层面 `config.json` 把管理面和钓鱼面拆开：`admin_server.listen_url` 只监听本地或内网，`phish_server.listen_url` 对外开放，`use_tls` 与证书按落地页域名配。习惯上管理后台留在代理后面，只暴露钓鱼端口。

## Campaign 的事件链决定判断方向

活动创建时填 Launch Date 与 Send Emails By，把外发摊在时间窗内，避免同一 IP 短时间高频投递触发风控。结果页对每个收件人给出 Email Sent → Email Opened → Clicked Link → Submitted Data 的事件链，附 IP、User-Agent 与时间；打开事件来自模板里插入的追踪像素，提交事件来自落地页表单回传。

事件链断在哪一环，问题就在哪一环：全部 Sent 而没有 Opened，先怀疑进垃圾箱而不是话术；有 Opened 无 Clicked，是正文与按钮的引导问题；有 Clicked 无 Submitted，多半是落地页字段名与模板表单对不上，或 `{{.URL}}` 指向的地址从外网访问不到。模板变量渲染失败不会报错，只会输出空值，这是「页面打开一片空白」的常见原因。

单发验证一般先用 swaks 打通链路（`--to`、`--from`、`--ehlo`、`--data` 载入 EML 模板），确认 25 端口通、发件人显示正常、正文不被判垃圾，再把参数搬进 Gophish 放量。

## 自建 EwoMail 做中转

伪造发件人绕不过 SPF 时，主流做法是不伪造、改用自己控制的可信域名发信，让「这封信确实来自该域名」成为事实。EwoMail 是常被用来搭这套中转的一体化邮件系统，步骤大致如下：

1. 准备一台能出 25 端口的服务器，国内云默认封 25，需单独申请解封，最低 1H2G；先用 `telnet smtp.<域> 25` 确认出网。
2. 关掉 SELinux（`/etc/sysconfig/selinux` 改 `SELINUX=disabled`），`hostnamectl set-hostname mail.<域>`，在 `/etc/hosts` 里把 mail、smtp、imap 与 `<域>` 都指向本机；主机名与解析不一致会直接影响 EHLO 表现和收信方评分。
3. 拉取安装脚本后 `sh ./start.sh <域>` 装完；8010 是邮件管理后台，8000（部分安装为 8080）是 WebMail，先改掉出厂管理口令再添加邮箱用户。
4. DNS 要成套配齐：MX 指向 mail.<域>，A 记录同时给 mail 与 @，pop/imap/smtp 做 CNAME 到 mail，TXT 写 `v=spf1 ip4:<服务器IP> -all`。少了这条 TXT 前面全白做，`-all` 表示除本机外一律不认。
5. 回到 Gophish，把 Sending Profile 的 SMTP 指向这台机器，From 用该域名下的地址；从收件方看，这就是一封 SPF 通过、域名自洽的正常邮件。

第三方送信服务（SendCloud、smtp2go 一类）是同一思路的外包版：信誉更好、落地率更高，代价是配额、内容审核与实名，发件域名仍要按服务商要求配 SPF 与 DKIM。

## 落地时反复出现的坑

- 落地页地址必须从外网可达，`{{.URL}}` 才会指对地方；换域名或端口后要同步 `phish_server`，否则点击全是 404。
- 邮件进垃圾箱先查 SPF 记录、发送 IP 信誉、正文里外链与图片的比例，而不是反复改话术。
- 群发前用小号自测完整链路，尤其是附件和内联图片，多数客户端会直接拦。
- 中文正文要声明编码，否则收件方显示乱码，前面的伪装全部失效。
- 演练收尾按流程走：活动归档、SMTP 凭据轮换、落地页下线，残留的钓鱼页本身就是风险面。

来源：第 201、202 天讲义。相关：[[SPF 发件认证绕过]]、[[网页克隆钓鱼]]、[[钓鱼邮件定性排查]]、[[XSS 利用与钓鱼]]

[[安全|返回安全]]

![[安全概念索引#邮件与文件交付|专题导航]]
