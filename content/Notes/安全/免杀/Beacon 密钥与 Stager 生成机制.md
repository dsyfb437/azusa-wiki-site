---
tags: [安全, 免杀, 待核对]
---

# Beacon 密钥与 Stager 生成机制

Stager 是被控端上线前先下载的那段分阶段 beacon 载荷，由服务端用一个固定的单字节 XOR 密钥即时混淆生成；本词条拆的是 checksum8 如何决定它的下载路径、密钥如何决定它的字节，以及要换掉这两个特征时必须遵守的改动顺序。

## checksum8 把 URI 折算成一个 0~255 的数

`common/CommonUtils.java` 里的 `checksum8(String text)` 只做四步：长度小于 4 直接返回 `0`；把字符串里的 `/` 去掉；逐字符取 `charAt(x)` 的整数值累加；最后 `sum % 256`。它原本的作用是让服务端判断「这个请求是不是来取 Stager 的」。

判定落在两个函数上：`isStager` 判 32 位、`isStagerX64` 判 64 位，条件分别是 `checksum8(uri) == 92L` 与 `== 93L`。于是原版 CS 的流量特征可以压成两条：URI 末段是 4 位、由 `A-Z a-z 0-9` 组成；这 4 位换算结果恒为 92（32 位）或 93（64 位）。反复生成、换上传方式都不改变这些值，因为源码里的常量没动。

改的时候不能只换 92/93：判定函数被多处调用，决定实际路径的固定返回值在 `common/CommonUtils.java`，请求校验在 `cloudstrike/WebServer.java`；路径改成 `logo.jpg` 一类后，访问形态变成 `http://<靶机>:<端口>/logo.jpg`，代码里「长度是否为 4」的判断也要一并去掉，否则仍然过不了。替换 jar 的完整流程见[[CS 二开与流量特征消除]]。

## 上线链把两处特征串在一起

Windows Execute 模块生成出来的就是 Stager。执行后的顺序是：EXE 访问一个符合 checksum8 的 URI → 服务端校验通过后回一份约 260KB 的 Stager → 载荷在内存里解密执行 → beacon 上线。这条链因此暴露两个可被抓的点：URI 的校验规则，以及「访问 URL 下载一份文件」这个动作本身。

实践中常见的困惑由此解释：shellcode 分离项目编译出的 EXE 本地不被杀、也能正常上线，但进程很快消失——不是加载器写得不好，而是它必下的那份 Stager 一落地就被杀软标记。两个不同来源的 EXE 下载回来的 Stager 逐字节相同，说明这份产物与调用方无关，完全由服务端的生成逻辑决定。

## 产物固定，因为 beacon_obfuscate 用的是固定密钥

Stager 的字节来自 `beacon` 目录下的 beacon DLL（`beacon.x64.dll` 等，32 位另有对应文件）。`beacon/BeaconPayload.java#beacon_obfuscate` 读取 DLL 字节、逐字节异或一个单字节密钥后返回，这就是 Stager 的内容。

密钥按大版本固定：讲义写 3.x 用 `0x69`（十进制 105），4.x 用 `0x2E`（十进制 46）；视频演示里则是按 `0x21` 去二进制中定位并 patch。这几处口述在录像里前后不一致，动手时应以自己那份 DLL 里实际搜到的值为准，不要照抄。密钥固定带来两个后果：产物字节固定，杀软可以直接按文件特征标记；解析脚本也能用同一个密钥把它解回明文。

## 换密钥必须走完「解密 → patch → 改常量 → 加密回去」

只改代码里的密钥，生成流程会和 DLL 内部对不上，所以四步顺序不能省：

1. **解密**：用与版本匹配的解密脚本（CrackSleeve 一类按 4.0–4.9 分版本）把 jar 里被加密的 DLL 批量导出，命令形态是 `javac -encoding UTF-8 -classpath cobaltstrike.jar <脚本>.java`，再执行 `<脚本> decode`。key 必须与版本对应，网文里流传的 key 大多对不上，这一步最容易白耗时间。
2. **patch**：64 位 IDA 打开明文 DLL，搜二进制密钥值、选「发现所有」，定位到异或指令后改成新值（演示改成 `0x58`）。
3. **改常量**：把 `beaconPayload` 一侧的密钥常量写成新值的十进制（`0x58` 对应 `88`），进制写错就上不了线。
4. **加密回去**：执行 `encode` 输出到 encode 目录，再用密文覆盖回原目录。直接拿明文 DLL 覆盖，文件与代码逻辑就不一致了。

收尾是重建工程、同名替换 jar（先删后拷、大小写一致）。客户端与服务端两份 jar 必须同时换：只换客户端会出现路径已改、日志 4xx、始终不上线。32 位替换后仍不上线的常见原因是 beacon DLL 那侧密钥没同步。

## 验证要看字节，也要看流量解析

静态侧：改完的落地文件仍在 260KB 左右，对比偏移附近的字节已经不同，上线正常。流量侧：把抓包交给 CS 流量解析脚本（`parse_beacon_config.py` 一类），原版 Stager 能解析出上线地址、端口与请求路径，换成新密钥后的产物解析失败。讲义认为，解析不出来，按这套技术体系检测的流量设备就判不了是 CS。判断时要放大核对输出——演示中出现过「以为改后也能解析、实际是失败」的误判。

同一条密钥线还牵着一批 DLL：除 64 位 beacon 外，32 位、DNS 协议上线用的、`inject` 与 mimikatz 一类功能模块的 DLL，都用同一个固定密钥混淆。所以敏感命令被拦往往不是外层 loader 的问题，而是被调用的那份内置 DLL 被识别，这也正是[[ShellCode 生成提取与 Loader 开发]]里动态对抗思路的延伸。

## 把混淆接进 PowerShell 生成逻辑

模板是 `resources/template.x64.ps1` 与 x86 各一份；生成入口在 `common/ResourceUtils.java#_buildPowerShellNoHint`，按架构取对应模板，模板表在 `encoders/Transforms.java`。改法是让生成时不再直接读资源模板：用 `Runtime.getRuntime().exec` 调当前目录下的 `AES-Encoder.ps1`，先 `Import-Module` 再对模板做 AES 加密并输出，随后代码读加密后的文件写出。两个依赖文件（加密脚本与免杀模板）放进 CS 包当前目录即可。加代码时缺 import 与 try-catch 会编译失败；跑通后导出的 PowerShell 脚本本身就是加密版本，接的是[[PowerShell 无文件落地与 C Sharp 参数调用]]里那套做法。

来源：第 164 天讲义；第 171 天视频笔记。相关：[[CS 二开与流量特征消除]]、[[PowerShell 无文件落地与 C Sharp 参数调用]]、[[ShellCode 生成提取与 Loader 开发]]、[[C2 工具流量与 JA3 指纹]]

[[安全|返回安全]]
