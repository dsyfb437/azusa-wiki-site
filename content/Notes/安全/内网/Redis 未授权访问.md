---
tags: [安全, 内网, 待核对]
---

# Redis 未授权访问

Redis 未授权访问指 6379 端口可达却没有 `requirepass` 或 ACL 约束，任何人连上即可执行 `CONFIG`、`SET`、`SAVE`，借 RDB 落盘把内存值写成任意文件，成为 Linux 内网里写公钥、写计划任务和写 WebShell 的入口。

## 判定：连得上、改得动配置

`redis-cli -h <靶机>` 进得去、`ping` 返回 `PONG`，只说明端口通，还要确认三件事：

- `info` 看 `redis_version` 与 `os`：版本决定走哪条路，4.x/5.x 才有主从复制写模块的空间。
- `config get requirepass` 返回空串即没设密码；报 `NOAUTH Authentication required` 则开了认证，得先有弱口令。
- `config get dir`、`config get dbfilename` 能读回值，说明 `CONFIG` 没被禁。配置文件若写了 `rename-command CONFIG ""`，这两条直接报错，落盘路线断掉，只剩读数据。

`CONFIG` 没被禁时顺手 `config get *` 把配置全量拉一遍，再 `keys *` 配 `get` 翻业务数据——未授权本身就是信息泄漏点，session、队列消息、连接串常直接躺在里面。

`protected-mode yes` 且没配密码、没显式 `bind` 的实例只收本机回环连接，外网连不进去，这是 3.2 之后最常见的拦截点；靶场连得上，多半是放开了 `bind 0.0.0.0` 或关了保护模式。

## 落盘机制：dir 定目录，dbfilename 只给文件名

RDB 快照写到 `dir` 与 `dbfilename` 拼出的路径上。`config set dir <目标目录>` 切目录，`config set dbfilename <文件名>` 定名字，`save` 同步写、`bgsave` 后台写，两者都立刻落文件。所以「能写哪里」等价于「Redis 进程对哪里可写」：包管理器装的实例一般以 `redis` 用户运行，只写得了自己的目录；教材靶场是拿到主机后以 root 手工启动 `redis-server /etc/redis.conf`，才写得进 `/root`。

写权限看报错就够：目录不存在报 `ERR Changing directory: No such file or directory`，权限不足报 `Permission denied`；落盘持续失败后，后续写命令会直接报 `MISCONF`，提示 RDB 无法持久化，根子还是权限。`dbfilename` 一般只认文件名（较新版本会拒绝路径分隔符），所以每换一个落点都得重设 `dir`。

## 写 SSH 公钥：一次落盘换一个登录态

最省事的一条。前提是目标跑着 sshd、允许 `PubkeyAuthentication`、Redis 以目标账号（通常是 root）运行，且 `~/.ssh` 已存在——目录不在时 `config set dir` 直接失败，可以先 `config set dir /root` 试写权限。

动作四段：本地 `ssh-keygen` 生成密钥对；把 `id_rsa.pub` 全文作为一个值送进 Redis（`redis-cli -x set` 即从标准输入读整个值）；`config set dir /root/.ssh`，`dbfilename` 设成 `authorized_keys`；最后 `save` 覆盖写入。之后 `ssh -i <私钥> root@<靶机>` 即为密钥登录，不再需要口令。

易错点在 RDB 不是纯文本：文件头是 `REDIS` 加版本号，结尾带校验和，公钥前还压着类型与长度字节。sshd 逐行解析、遇非法行跳过，所以要在值里前后各补空行，把公钥顶到独立一行；少了这两行，公钥与二进制字节黏在同一行，`authorized_keys` 直接失效。

另外这一步是整文件覆盖：目标原有的 `authorized_keys` 会被全部替换，动手前先备份，失败才有得回滚。

## 写计划任务、写 Web 目录

非 root 或 `~/.ssh` 不可用时换落点：

- 计划任务：`config set dir /var/spool/cron`（Debian 系为 `/var/spool/cron/crontabs`），`dbfilename` 设为用户名如 `root`，值是若干空行加一行定时任务，到点由 cron 拉起。RDB 头会让 cron 报几行格式错误，合法那行照样执行。
- Web 目录：知道站点绝对路径（报错页、`phpinfo`、常见部署路径）且 Redis 用户可写时，`config set dir <站点目录>`、`dbfilename <文件名>.php`，值里放一段 PHP 代码。`REDIS` 开头的字节被当正文输出，脚本仍能解析；JSP、ASPX 对文件头更敏感，成功率低得多。

两条都压在同一个前提上：Redis 进程对目标目录有写权限。跑在容器里或身份受限时，`dir` 多半只能指向挂载目录，写进去的东西还得再想怎么被读到或执行。

## 主从复制：4.x/5.x 把模块推过去

`CONFIG` 被禁时还有一条：让目标当从库连到攻击机伪装的 master（`SLAVEOF <攻击机> <端口>`，新版叫 `REPLICAOF`）。全量同步时 RDB 被推到从库并落到 `dir`，再用 `MODULE LOAD` 加载其中编译好的恶意 `.so`，命令执行落在 Redis 进程里。条件很硬：版本大致到 5.0.5 为止、`MODULE` 可用、目标能反向连回攻击机，现成工具把 rogue server 与模块打包在一起。教材靶场走的是写公钥那条，这条路留给只禁 `CONFIG`、版本又老的环境。

## 从这台 Redis 主机往内网走

拿到的是一个文件写入点或一个 shell，之后接 [[Linux 横向]] 的主线：写公钥得到 SSH 登录态，再读 `~/.bash_history`、`~/.ssh/config`、应用配置里的明文口令找下一跳。若 6379 只对内网开，得先挂 [[Socks 代理]] 或做端口转发。

与 [[数据库未授权访问]] 相比，Redis 的危险点在写文件而非读库，同类的 Memcached 只能读；主机上若还有 `SUID`、`sudo` 一类面，写文件只是第一步，后续按 [[Redis 与 Memcached 提权]] 的思路走。

## 加固与留痕

修复逐层关死：`bind <本机>` 或只绑内网地址、设强 `requirepass`、保留 `protected-mode yes`、`rename-command CONFIG ""`、6.x 用 ACL 只放必要命令、非 root 运行、限制出站防止被拉成从库。排查看三处：6379 是否对外暴露、Redis 日志里来路不明的 `SLAVEOF`/`REPLICAOF` 与 `MODULE LOAD`、主机上 `authorized_keys` 与 cron 目录的异常改动。

来源：第 198 天讲义（无对应视频笔记）。相关：[[Linux 横向]]、[[数据库未授权访问]]、[[Redis 与 Memcached 提权]]、[[Socks 代理]]

[[安全|返回安全]]

![[安全概念索引#服务配置与系统基线|专题导航]]
