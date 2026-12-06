---
tags: [安全, 移动, 待核对]
---

# LSP 模块与 HOOK 绕过检测

LSP 模块与 HOOK 绕过检测是指在已 root 的安卓设备上用 Magisk 装 LSPosed，把自写的 Xposed 模块注入目标 App 进程，拦截它的检测方法与业务判断并改写返回值，从而消掉 root、模拟器、代理提示，或直接把会员字段与接口调用改成想要的结果。

## 框架选型：Xposed 止步安卓 8，高版本走 Magisk + LSPosed

Xposed 原生框架只支持到 Android 8，更高版本要换 LSPosed：Magisk 先拿到 root，LSPosed 以 Riru 或 Zygisk 方式注入 zygote，模块随后被加载进被勾选的应用进程。三处配置缺一不可：

- `AndroidManifest.xml` 里三条 meta-data：`xposedmodule`、`xposeddescription`、`xposedminversion`；
- `assets/xposed_init` 中写入口类全名，一行一个；
- 入口类实现 `IXposedHookLoadPackage`，在 `handleLoadPackage` 里按 `lpparam.packageName` 过滤目标包。

LSPosed 管理器还要在模块页勾「作用域」选定目标应用，未勾选的进程不会被注入。改完模块或换 hook 点后必须强制停止目标应用再启动——只退界面、只重开 Activity，旧进程里跑的仍是旧代码。

与改 smali 重打包相比，模块方案不动 APK、不破签名、随时开关可回退，代价是多一层 root 环境与被检测的风险；两者是同一件事的两种落点，改包版本见 [[Smali 语法与反编译重打包]]。模块属于 Xposed 一路，靠系统启动时注入；与其并列的另一条路是 Frida 运行时附着，差别与适用场景见 [[Frida 与 Xposed HOOK 框架]]。

## 从提示文案和日志反推检测方法

检测代码通常被混淆成单字母类名，但提示文案和埋点日志不会混淆。讲义里的案例，`logcat` 按 `niming` 过滤就能看到一行拼接日志：`LogUtils.b("niming", "===AppUtils.isAppRoot():" + com.blankj.utilcode.util.c.r() + " DeviceUtils.isDeviceRooted() " + w.q())`——类名 `com.blankj.utilcode.util.c`、方法名 `r()` 和 `w.q()` 直接暴露出来。

回到 JEB 找这个 `K()` 方法，判断链是一条条 if：外层 `if (!A() && !m.a(this.activity))` 成立才往下走，里面先判代理 `a((Context) this)`，命中就 `h("检测到您使用了代理软件…")` 后 return；不命中再继续，最后弹「检测到您使用的是模拟器或者设备已经root」并 return。root、模拟器、代理三类环境判断挤在一个方法里，任一条命中就停用功能，所以 hook 必须几处同时置假。

这套顺序可复用到别的 App：先在 `logcat` 或界面文案里找关键词，再在反编译结果里找引用该字符串的方法，最后看返回值类型和调用点，决定 hook 还是改 smali。

## 三个检测点各自置假的口径

| 检测点 | 讲义里的方法 | 处理口径 |
|---|---|---|
| root（应用层） | `com.blankj.utilcode.util.c.r()` | 返回 `false` |
| root（设备层） | `com.blankj.utilcode.util.w.q()` | 返回 `false` |
| 代理 | `a((Context) this)` | 返回 `false` |

讲义把 root 那两条记作 `r -> 0`、`q -> false`。`0` 与 `false` 的差别不是笔误就是当时按整型处理，实际以 smali 里方法签名末尾的返回类型为准：`Z` 给 `false`、`I` 给 `0`；类型填错，`XC_MethodReplacement.returnConstant` 会抛异常，模块在目标进程里直接失效。

除直接 hook 检测方法外，讲义另给了三种更省事的做法：

1. **自带屏蔽**：Magisk + LSPosed + 算法助手本身带屏蔽检测的开关，先用工具自带那层，省得自己逐个找方法。
2. **改包跳过分支**：反编译后在 smali 里插 `goto :end`，越过弹窗与 `return` 那段，等价于把检测结果写死。
3. **绕过代理本身**：Postern 以 VPN 方式转发流量，不写系统全局代理属性，`System.getProperty("http.proxyHost")` 与 `ConnectivityManager.getDefaultProxy()` 都读不到值；而 Charles、Fiddler 要在 WiFi 里填代理地址，这两处都有记录，必被读到。

Postern 自己就是 VPN，若目标同时判断 `TRANSPORT_VPN`，那「反代理」这条绕过了，「反 VPN」这条还会拦——两条检测要分开看，这组检测与代理层的细节见 [[反模拟器与反代理VPN检测绕过]]。

## 会员与业务逻辑：改 getter，不碰界面

第二个案例是会员制阅读应用，目标两件事：屏蔽 `/api/mv/watching` 接口调用，以及让 `user.getIs_vip()` 永远成立。hook 点落在 `com.blmvl.blvl.bean.UserBean` 的两个 getter 上：`getIsvip()` 返回 `1`、`getVip_level()` 返回 `4`。

界面逻辑解释了取值：`if (userBean.getIs_vip() == 1)` 成立后，取 `getExpired_str()` 格式化到期时间；再判 `getVip_level() == 4`，是则文案改成「永久無限觀看」，否则按普通会员显示原控件 `this.v.setVisibility(0)`。所以 `1` 与 `4` 是代码里写死的判定值，按界面分支看应属会员等级中的最高档，改的时候要跟着这个分支逻辑走，不能只把布尔判断翻成 true。

两个容易踩的点：

- **方法名对不上**：hook 目标写 `getIsvip`，判断处写 `getIs_vip()`，两个名字在同一份代码里并存；按反编译出的实际方法名与参数类型 hook，有重载要把参数类型写全。
- **接口屏蔽要落在真正发请求的那层**：`/api/mv/watching` 只是判定依据，方法在接口实现类或 OkHttp 拦截器里，hook 接口声明不生效；短路返回空响应，比改返回数据省事。

同样的效果也能在 smali 里写死：`getIsvip` 方法体换成 `const/4 v0, 0x1`，`getVip_level` 换成 `const/4 v0, 0x4`。改包要重新签名，遇到签名校验还得再处理，模块方案天然避开这一关。

## 算法解密：先抓加密调用，再回静态定位

讲义把这条路线压成一句话：算法加逆向等于找解密。算法助手这类模块通常 hook 常见密码学入口（`MessageDigest`、`Cipher`、`Base64` 一类），把入参、密钥、IV 连同调用栈打进日志；拿一组明密文对照，就能判断是摘要、对称还是非对称，再按栈帧回到 JEB 里的业务方法，确认参数怎么拼。

若算法在 so 里或自实现，日志抓不到，只能回动态调试断点看寄存器与内存，见 [[JEB 动态调试与加密算法还原]]。顺序是先定位「谁在加密」，再确认「用什么算法、密钥从哪来」，最后才是「怎么解」。

## 反检测的另一面：应用也会查 hook

root、模拟器只是被动检测，一些应用会主动查 hook 环境：能否加载 `de.robv.android.xposed.XposedBridge`、异常栈里有没有 xposed 帧、`/proc/self/maps` 里有没有注入框架的映射、关键方法是否被 native 化。命中任一条往往直接退出，比弹窗难缠。

对策是把痕迹往外挪：用 Zygisk 的 DenyList 对目标进程隐藏 root 与 Magisk，或把关键改写做到 native 层、用 inline hook 替换方法入口，绕开 Java 层检查；模块名、类名一旦暴露，先改名再试。

## 落到一次操作上的顺序

1. `logcat` 按提示文案或日志 tag 过滤，拿到检测类的类名与方法名；
2. JEB 里定位方法，读返回值类型与调用链，确定 hook 点；
3. LSPosed 勾目标应用作用域，写 hook 置假，强停进程复测；
4. 检测全过之后，再动会员字段与接口屏蔽这类业务逻辑；
5. 卡在壳、so 或 native 校验时，才转脱壳与动态调试。

一句话取舍：模块擅长解决「判断写在哪、返回值怎么改」，解决不了「方法根本不在 Java 层」的问题。

来源：第 89 天讲义；第 93 天视频笔记。相关：[[Frida 与 Xposed HOOK 框架]]、[[Smali 语法与反编译重打包]]、[[JEB 动态调试与加密算法还原]]、[[反模拟器与反代理VPN检测绕过]]

[[安全|返回安全]]

![[安全概念索引#移动应用的信任边界|专题导航]]
