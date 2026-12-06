---
tags: [安全, 代码审计, 待核对]
---

# CodeQL 静态审计

CodeQL 是 GitHub 开源的语义化代码分析引擎：把项目编译抽取成一份可查询的代码数据库，再用类 SQL 的 QL 语言在库上跑规则，沿数据流列出从可控输入到危险函数的路径，补上商业 SAST 规则锁死、单语言工具只强一门的缺口。

## 通用 SAST 的短板正好是它的位置

Fortify、Checkmarx 这类工具语言覆盖广、源码拖进去就能扫，问题在于规则库被官方锁死：扫描时只能挑规则集，内容改不了。语言支持也不等于检测能力——同一批靶场源码，JS 站点只报出 1 条高危，Python 站点高危 0 条，等于让人自己看代码。

单语言工具是另一条路：Python 用 Bandit、Go 用 gosec、JS 用 NodeJsScan，各自都准，换语言却得换工具。CodeQL 的差别是把规则以文件形式摊开，能读、能改、能自己写，检测严密程度由规则决定。教材认为工具能挖多深全看规则写得多好，这也是招聘里常写「熟练使用 CodeQL」的原因。

它不扫依赖组件，那块交给 [[SCA 组件依赖分析]] 一类的 IDE 插件。

## 装两样东西，规则库必须和 CLI 同层

- 命令行引擎 codeql-cli：解压后把含可执行文件的目录加进 PATH。
- 官方规则库：解压到与 codeql-cli 同级的目录，CLI 把同层目录当作规则查找路径，放别处就找不到标准库。
- 规则库按语言分目录（cpp、csharp、go、java、javascript、python、ruby 等），`<语言>/ql/src` 下 `.qll` 是库、`.ql` 是查询规则本身。
- IDE 插件能看规则，但教材实测卡得厉害，最后仍走命令行。

## 建库：codeql database create 得先编译得动

命令结构是 `codeql database create <库名> --language=<语言> [--command=<构建命令>] --source-root=<源码目录> --overwrite`，逐项都有讲究：

- 编译型语言（Java、C/C++、C#、Go）靠构建过程插桩抽取，`--command` 必须是真实能跑通的构建命令，扫 Java 的写法是 `mvn clean install --file pom.xml -Dmaven.test.skip=true`；maven 没进 PATH，第一步就报错。
- 解释型语言（Python、JavaScript）不用构建，`--command` 可以省掉。
- `--language` 写错不会自动猜，直接报没有对应的 extractor。
- `--source-root` 指向源码根目录，`--overwrite` 覆盖同名旧库。演示前会清掉旧编译产物与旧扫描结果，只留 `src` 和 `pom.xml` 减少噪声；清理时连源码一起删倒是常见翻车。

机制一句话：项目 → 数据库 → 在库里查。数据库是快照，代码一改就得重建。

## 跑规则：analyze 改的只有两个路径

`codeql database analyze <库路径> <规则路径> --format=csv --output=result.csv`。

规则路径可以指单个 `.ql`、某个目录，或 codeql-suites 下的 `.qls` 套件。套件是官方预设的组合：`java-code-scanning.qls` 只跑安全类，`security-and-quality` 连带代码质量一起跑。全量加载整个规则目录会极慢甚至报错，先引单个规则或小套件，跑通再扩。

CSV 一行一条告警，给的是规则名、severity、message、文件与起止行。演示结果里能看到路径穿越、反序列化；换成 `security-and-quality` 后条目从几条涨到 232 条，多出日志注入、不安全 API、无用参数一类。输出也可以给 `--format=sarif-latest` 交给 GitHub code scanning 一类平台；教材提到的 LGTM 在线站已停止独立服务。

## 一条规则由三块拼成

`.ql` 文件的结构固定：

1. 头部注释的元数据 `@name`、`@description`、`@kind`（problem 或 path-problem）、`@id`、`@severity`，决定这条规则在报告里的显示名与分级。
2. `import java` 一类语句引入语言库，写污点跟踪再引 `semmle.code.java.dataflow.TaintTracking`。
3. `from` 声明变量并绑定类型，`where` 写约束，`select` 决定输出哪几条结果、用什么文案。

漏洞规则的主体是污点跟踪：定义 source（外部可控输入，如 `getParameter`）和 sink（危险调用，如 `execute`），让引擎沿数据流找可达路径。官方库已把 JDK、Spring、MyBatis 的多数入口和危险函数建模好，写规则多数是在这些类上补条件；难点不是语法，而是把业务语义翻译成约束——教材说 QL 像 SQL，说的正是这一层。

## 官方规则不够用，就重写规则包

同一个项目上，原生 CodeQL 只报出 5 个[反序列化](https://cheatsheetseries.owasp.org/cheatsheets/Deserialization_Cheat_Sheet.html)点和几个 [XSS](https://owasp.org/www-community/attacks/xss/)，[SQL 注入](https://portswigger.net/web-security/sql-injection)一条没有。换成 CodeQLpy 这类重写升级官方 Java 规则的规则包，Fastjson 反序列化、文件上传、路径穿越、MyBatis SQL 注入（见 [[Java 持久层注入]]）、Log4j 全被翻出来。

用法还是建库加查询，脚本包了一层：`-t <源码目录> -c` 初始化、生成数据库、`-d <库路径>` 检测，一次十几分钟起步。这印证了一点：CodeQL 的价值不在开箱即用，而在 SDK 与规则库开放，谁都能按需改写规则。

## 报出来的是可疑点，不是漏洞

静态扫描误报率高，结果只能当线索。教材的做法是把 CodeQL 调出的可疑点交给 [[IAST 与 DevSecOps]] 的 Agent 在同项目上逐个触发验证，确认打得通再跟调用链、写报告；从可疑点走到证书的链路就是这么来的。只数条数、不验误报，等于没做审计。

来源：第 129 天讲义；第 130 天视频笔记。

## 关联

- **对比** [[SCA 组件依赖分析]]：SCA 只解析 `pom.xml` 与 `WEB-INF/lib` 里的组件坐标，从不进函数体；CodeQL 在源码上从 `getParameter` 追到 `execute` 走污点数据流，两份报告不能互替。
- **后续** [[IAST 与 DevSecOps]]：CodeQL 报出的反序列化、路径穿越只是可疑点，要交给洞态 Agent 在项目跑起来时逐个触发，请求真流到 sink、污点落进调用链，才算确认成漏洞。
- **特例** [[Java 持久层注入]]：CodeQLpy 重写官方 Java 规则后翻出 MyBatis 注入：新规则把 mapper XML 里的 `${}` 当 sink、`getParameter` 当 source，沿数据流判拼接是否可控。
- **对比** [[1day 漏洞挖掘与关键搜索]]：1day 挖掘靠搜 `$_FILES`、`unlink` 这类危险函数名定位入口，函数被封装就漏搜；CodeQL 沿 source 到 sink 的数据流找路径，绕开函数名这一层。

[[安全|返回安全]]

![[安全概念索引#检测规则与评估|专题导航]]
