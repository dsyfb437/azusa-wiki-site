---
tags: [安全, 蓝队, 待核对]
---

# Web 内存马查杀

Web 内存马查杀是在磁盘上找不到后门文件的前提下，从运行中的 JVM 已加载类与容器注册项里定位后门、反编译定性，再摘除注册或重部署清掉的应急处置动作，是 [[Webshell 查杀]] 在内存侧的另一半，也是 [[无文件内存马]] 的对位防守手段。

## 先定中间件与框架，才知道该翻哪张注册表

落点跟着容器走：原生 Servlet 容器加在 `StandardContext` 的 Filter、Servlet、Listener 上；Spring MVC 多出来的 Controller 进映射表、Interceptor 进拦截器链；Spring WebFlux 与 Netty 走 `WebFilter`；Tomcat 可能直接在 `Pipeline` 上挂 Valve。所以顺序是先摸架构（中间件、框架、war 包还是可执行 jar、前置有没有代理），再列这个架构下「合法组件有哪些、由谁注册」，最后才选工具；跳过前两步直接上扫描器，只会拿到一堆无法定性的类名。摸架构的做法与 [[Web 入侵应急分析入口]] 一致。

## 定性判据：文件对不上，路由却照样回 200

D 盾、河马、在线多引擎这类文件查杀工具对内存马无效，判据只能落在「行为与文件不匹配」上：

- 删掉或改名某个 jsp 后，对应 URL 仍可访问、仍有回显。
- 日志里出现请求路径在磁盘上不存在、状态码却是 200 的记录——把提取出的可疑路径比对访问日志找「文件不存在但返回 200」，是讲义给的主线。
- 返回空白、无异常栈，但请求确实被处理过。
- 同一地址在进程重启后失效，说明它驻留于内存。

重启即销毁证据，不能为了验证就重启，要先把类导出来。

## arthas 挂上去做五件事

arthas 是监控诊断产品，attach 后能看 load、内存、gc 与线程；查内存马只用它的类操作：

- `sc` 列已加载类：`sc *.Filter`、`sc *.Servlet`、`sc *.Valve`；框架型用 `sc * | grep Controller`、`sc * | grep Interceptor`、`sc * | grep Memshell`。
- `mbean | grep "name=/"` 列 URL 路由，Servlet 型多出来的映射会以 `name=/…` 暴露。
- `jad --source-only <类全名>` 反编译指定已加载类。
- `dump <类全名>` 把字节码导到目录，当落盘证据。
- `classloader` 看继承树、urls 与类加载信息，判断类从哪来。

筛选用后门触发关键字 `memshell`、`shell`、`os`、`runtime` 叠加上下文。类名包名可以随机化，关键字只当线索；不同内存马类型的特征不同，有的靠固定后缀与类名，有的只能靠方法体内关键字，最后都要落到反编译上定性。

## 把 Class 提出来，离开容器再看

`jad --source-only` 会砍掉行号与调试信息，不足以当证据。用 `dump` 导出后，拿 `javap`、CFR、Procyon 本地反编译，与 `jad` 结果互校；每份导出物记录类全名、classloader、导出时间与哈希。`classloader` 若显示某类来自临时目录、没有对应 jar，或由运行期字节码定义，基本可按内存加载处理——Agent 型与字节码改写型就在这层露出来。

## 框架型：多出来的 Controller 与拦截器

Spring MVC 的 Controller 在映射表、Interceptor 在拦截链，正常业务类都在自己的包名下。反编译看两处即可定性：方法里是否从 `getParameter` 一类入口直接走到 `Runtime`、`ProcessBuilder`；以及源码树里有没有对应的 `.java`。WebFlux 型注册的是 `WebFilter`，`sc * | grep Memshell` 对自带命名的样本有效，改过名的靠路由反查。这类内存马无文件可删，清除只能重部署或重启。

## 中间件型：Valve 与全局组件替换

Valve 挂在 `StandardContext` 的 Pipeline 上，执行先于 Filter 与 Servlet，`sc *.Valve` 能列出来。要留意 JSP 里动态注册 Valve 的写法：实现类往往不是显式命名的类，而是 JSP 转译出的匿名内部类，形如 `org.apache.jsp.<页面名>_jsp$1`，正常业务极少直接注册 Valve，见到这种名字就该反编译。Tomcat 还有 Upgrade、Executor、Poller，替换全局组件比新增 Filter 更隐蔽，表现是容器自带类被改写或出现非官方实现。讲义给的清除方式是从 Jar 包中删掉对应 class 文件后重新打包，实务上先导证据再动 Jar。

## 工具各自能覆盖到哪一层

| 工具 | 形态 | 能覆盖 | 代价 |
|---|---|---|---|
| java-memshell-scanner | jsp 脚本 | Filter、Servlet、Listener | 扫完可直接清，比 agent 温和 |
| shell-analyzer | GUI | 上述三类加 Valve | 实时监控、一键反编译与查杀 |
| arthas | 命令行 attach | 几乎所有类型 | 覆盖最广，但要人工定性 |
| cop.jar | jar | 几乎主流类型 | 自动提取，仍需逐个排查 |

jsp 脚本工具要往站点里放一个 jsp 才能跑，属于「温和但有痕迹」；GUI 与 jar 型对运行中的业务有扰动。工具只把候选类摊开，是不是内存马仍看反编译。

## 清除顺序：先固证，再摘注册，最后回溯入口

1. 导出可疑类的字节码、反编译源码、路由清单、日志片段与 `classloader` 输出留存。
2. 按类型清除：容器组件型摘注册项或重启进程；类来自 Jar 内的删 class 后重打包；有 agent 痕迹的查 `-javaagent` 启动参数与 attach 记录，处理随行 jar。
3. 重启或重部署后复扫，确认注册项与可疑类都消失。
4. 回溯入口：内存马是结果不是原因，上游多是[反[序列化](https://docs.oracle.com/javase/tutorial/jndi/objects/serial.html)](https://cheatsheetseries.owasp.org/cheatsheets/Deserialization_Cheat_Sheet.html)、表达式注入、[文件上传](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)或组件漏洞，入口不补会被再次植入；同时确认没有文件型后门做二次注入。

日志多数不存 POST 正文，参数与工具指纹要靠流量侧补，见 [[流量包捕获与解密]]。内存马本身的形态与植入方式见 [[内存马]]。

来源：第 220、221 天讲义；无视频笔记。相关：[[内存马]]、[[无文件内存马]]、[[Webshell 查杀]]、[[Web 入侵应急分析入口]]

[[安全|返回安全]]
