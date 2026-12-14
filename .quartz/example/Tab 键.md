---
title: Tab 键
tags: [样稿, 待核对]
---

**Tab 键**又称**制表键**，在常见的 QWERTY 键盘上位于字母 Q 左侧。它可以插入水平制表符。浏览网页时，它还能用来切换焦点。

## 制表位

一个制表符占几格，取决于它离下一个制表位有多远。用等宽字体排下面两行，`a` 和 `abc` 后面各放一个制表符，两个 `x` 恰好对齐。

<div class="tab-example"><pre><code>a&#9;x
abc&#9;x</code></pre><div role="group" aria-label="制表间距"><button type="button" data-width="4" aria-pressed="true">4 格</button><button type="button" data-width="8" aria-pressed="false">8 格</button></div></div>

## 自动补全

在 VS Code 里，GitHub Copilot 会用浅色文字预览建议。按 Tab 接受建议，按 Esc 取消。

<div class="completion"><span>一本按照自己的兴趣<span class="suggestion">编纂的个人百科全书。</span></span><button type="button" aria-label="接受补全" aria-pressed="false">Tab ⇥</button></div>

> 这次讨论中，甚至有几段我发给 AI 的话是通过 Tab 自动补全的。
>
> ——朝雾杏沙，[《我为什么还要做一个 Wiki？》](https://azusaaa.com/posts/why-a-wiki/#一点有趣的地方)

## 参考资料

- [W3C，CSS Text Module Level 3，制表位](https://www.w3.org/TR/css-text-3/#tab-size-property)
- [W3C WAI，键盘导航](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/)
- [Microsoft，VS Code 中的行内建议](https://code.visualstudio.com/docs/editing/ai-powered-suggestions)
