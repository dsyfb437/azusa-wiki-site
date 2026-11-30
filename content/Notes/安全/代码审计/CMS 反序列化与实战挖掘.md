---
tags: [安全, 代码审计, 待核对]
---

# CMS 反序列化与实战挖掘

面向 PHP 框架类 CMS 的[反[序列化](https://docs.oracle.com/javase/tutorial/jndi/objects/serial.html)](https://cheatsheetseries.owasp.org/cheatsheets/Deserialization_Cheat_Sheet.html)挖掘，核心是把框架自带的利用链与业务代码里那个真正的反序列化入口接起来，并用版本与源码特征确定影响面。

## 链不是漏洞，入口才是

教材认为，Yii、ThinkPHP 这类框架里公开的 `__destruct` 链本身不构成漏洞，只是**利用条件**；真正让漏洞成立的是业务代码里某一处 `unserialize()` 接收了外部可控变量。所以顺序是：认框架与版本 → 查该版本有无公开链 → 只搜业务目录（排除框架目录）里的反序列化函数 → 按「谁引用它」反推数据从哪个参数、哪个请求头进来。

利用条件只有两类：可控变量交给 `unserialize()`；可控文件被 `file_get_contents()`、`unlink()` 这类文件函数处理，走 phar 反序列化。魔法函数的起点、跳板、终点划分与 [[PHP 反序列化与 POP 链]] 中一致，框架里只是把节点换成了具体类。

## 在本地给 Yii 补一个入口再跟链

纯框架源码没有任何入口，必须先补一个才能验证链。环境为 PHP 7.4.3 + Apache + Yii 2.0.37，站点根目录指向 `web`，教材称本地要用 IP 地址访问、用域名起不来。新建 `controllers/TestController.php`，继承 `yii\web\Controller`，写 `actionTest($data)`，内部只做 `base64_decode($data)` 再 `unserialize()`，访问 `http://<靶机>/index.php?r=test/test&data=<base64>`。Yii 的对应关系是控制器文件 `<名字>Controller.php`、方法固定 `action` 前缀、视图在 `views/<控制器>/<视图名>.php`；这与 ThinkPHP 的 `/index.php/index/goods/goods/pid/6` 路径式路由不同，找入口时按各自约定定位文件。

补好入口后，从终点反推：全局搜 `__destruct`，记下文件、类名、命名空间；跟进去发现只调了 `close()` 且实现为空，链断了；于是找跳板，让可控成员变量指向另一对象、调一个**不存在的方法**触发 `__call`；再搜 `call_user_func` / `call_user_func_array` 找终点。

## 三条可复用的 Yii POP 链

- 链一：`yii\db\BatchQueryResult::__destruct()` → `reset()` → `close()`，可控属性 `$_dataReader` 指向 `GuzzleHttp\Psr7\FnStream`，其 `close()` 里执行 `call_user_func($this->_fn_close)`，函数名就是属性值。
- 链二：`\yii\rest\IndexAction::run()` 中执行 `call_user_func($this->checkAccess, $this->id)`，函数名与命令各占一个可控属性；再用 `Faker\Generator::__call()` → `format()` → `call_user_func_array($this->formatters['close'])` 把 `$formatters['close']` 换成 `[IndexAction 对象, 'run']` 接上去。
- 链三：结构同链二，目标换成 `\yii\rest\CreateAction::run()`，只改类名、目标文件与 `use` 引用。

写生成脚本的模板固定：`namespace` 照抄记录 → `class` 同名 → `use` 引入下一段的类 → 声明并改写要控制的属性 → 在 `__construct` 中赋值 → `serialize()` 后 `base64_encode()` 输出。每段链的文件都不同，必须逐段补 `use`；`use` 沿用上一条链的类是报错最常见的原因。生成后在入口、`__destruct`、`__call`、`call_user_func` 处下断点，确认值一路传到终点再发包。

## 版本差异对比定链，源码渠道定能不能审

公开链靠**版本差异对比**确认：从官方仓库把前后两个版本都拉下来比 diff，从改动处判断修复点与影响区间，这也是 [[文件对比法]] 在框架上的用法。CVE-2020-15148 即 Yii 2.0.x 的反序列化链，本地装 2.0.37 即可复现，公开变体已有五六种。

成品 CMS 的源码获取另有一套限制：正版要购买，网上流传的多为盗版，存在侵权与钓鱼维权风险，教材因此只讲审计过程、不搭环境；违法盘类系统的源码则在小圈子内私下流通，拿到后同样先起本地靶场再审。加密源码（如通达 OA）要先停掉服务再用解密工具解，否则读不到业务代码。环境按官方建议配 PHP 版本、改 `application/database.php`、导入自带 SQL、补伪静态，把站跑通再审计。

## 通达 OA：二次开发断了公开链

通达 OA 用 Yii 2.0.13，落在影响区间，但框架经二次开发删过文件，公开链跟到 `__call` 后找不到下一跳，得自己重跟：`__call` → 另一处 → `release` 里的方法 → `run`，最后落到一个写文件动作。

入口定位更值得记：全局搜反序列化函数时只搜业务代码；入口在某处 `request`/`action` 方法，值来自 `load`，按「谁引用它」反推 `grid` → `loadCSF` → 视图文件，确认数据来自 `Cookie`，payload 就放在该请求头。这类洞黑盒基本发现不了，只能从源码审。教材给出的影响范围是低于 12.4 的版本，演示环境为 11.9 与 11.10。

## 某商城：decode 方法里直接套链

某小程序商城系统据称约两万站点在用，源码里某个 `decode` 方法调用了反序列化，入口成立；程序同样基于 Yii，作者直接把链一、链二套上去生成 payload，按方法参数塞值即可执行，两个洞提交给了 CNVD。链不用重写，只需换一个入口，这是框架链最大的复用价值。

## 用源码特征回推受影响资产

挖到洞后要回答「哪些站用了这套程序」。用网络空间测绘引擎按特征检索，候选特征按辨识度取舍：后台登录路径（如 `admin`）太常见，不可用；页面固定加载的 JS 路径可用「网页包含某路径」这类语法筛；系统名称同类程序太多，容易误报；**favicon 图标**最可靠，从页面源码取图标地址上传比对。特征必须足够独特，与报名字要加限定条件同理。

## 版本有洞不等于有入口

ThinkPHP 项目按两条路线走：框架自身的版本漏洞，与开发者没按手册写的不安全写法。以 5.0.5 为例，对照漏洞库逐条验证，五个版本洞里只有命令执行真正可用，其余都是「有漏洞、没入口」：

| 漏洞 | 版本条件 | 本项目为何打不了 |
|---|---|---|
| 版本 SQL 注入 | where 条件里出现 EXP 操作符 | 全库没有把外部值用于 EXP 的写法 |
| 文件包含 | 5.0 ~ 5.0.18 | 被渲染的变量全来自数据库，不可控 |
| 缓存 | 需调用缓存设置 | `application` 目录没有 `Cache::set` 调用 |
| 反序列化 | 5.0.24 等版本，5.0.5 不在范围 | 文章所述不成立，实测排除 |
| 命令执行 | 5.0.5 存在 | 可用 |

判断入口是否存在，比判断版本号重要：版本对了而条件不满足，洞就释放不出来，这套流程正是 [[1day 漏洞挖掘与关键搜索]] 的落地。反序列化入口搜不到时，可转找文件上传点或用 phar 触发，也可继续看写死的鉴权（如 `login` cookie 为固定 MD5）与存储型 XSS 这类逻辑缺陷。

来源：第 112、113 天讲义；第 112、113 天视频笔记。相关：[[PHP 反序列化与 POP 链]]、[[ThinkPHP 反序列化利用链]]、[[1day 漏洞挖掘与关键搜索]]、[[文件对比法]]

[[安全|返回安全]]
