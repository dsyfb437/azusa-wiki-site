---
title: Tab 键
tags: [样稿, 待核对]
illustration: assets/figures/tab-light.webp
figureCaption: QWERTY 键盘上的 Tab 键
---

**Tab 键**（<i lang="en">Tab key</i>）又称**制表键**，在常见的 [QWERTY 键盘](https://zh.wikipedia.org/zh-cn/QWERTY)上位于字母 Q 左侧。它在文本编辑器中常用于[缩进](#文本缩进)，在网页中则常用于移动[键盘焦点](#焦点移动)。

“制表”一名源自打字机。排印价目表时，打字员可以把价格栏的起点设为[制表位](#制表位)（<i lang="en">tab stop</i>）。打完品名，按一下制表键，字车就会移到预定位置。这样，每行的价格都能从同一列开始。<sup id="cite-1"><a href="#ref-1">[1]</a></sup>

## 制表位

在保留空白的等宽文本里，一个[水平制表符](https://zh.wikipedia.org/zh-cn/制表符)（HT，`U+0009`）会把后面的字符推到下一个制表位。两个完全相同的制表符，显示出来的宽度可以不同。<sup id="cite-2"><a href="#ref-2">[2]</a></sup>

下图中，字母 `x` 前各有一个制表符，行首记作第 0 列。<span class="explain">当制表位间距为 4 格时，`a` 后要前进 3 格，`abc` 后只需前进 1 格。</span>

<figure class="specimen" aria-label="等宽文本中的制表位">
  <div class="chart" role="img" aria-label="制表位间距示意图"></div>
  <figcaption>
    <span>制表位间距</span>
    <div class="spaces" role="group" aria-label="制表位间距"><button type="button" data-step="4" aria-pressed="true">4 格</button><span>·</span><button type="button" data-step="8" aria-pressed="false">8 格</button></div>
    <span class="readout" aria-live="polite"></span>
  </figcaption>
</figure>

## 用途

### 文本缩进

在行首按一次 <kbd>Tab</kbd>，编辑器可以插入一个制表符，也可以插入若干个空格。例如，一行代码以一个制表符开头，另一行以四个空格开头。制表位间距为 4 格时，两行恰好对齐。改成 8 格后，只有第一行会向右移。

在 Visual Studio Code 中，状态栏的 <samp>Spaces: 4</samp> 与 <samp>Tab Size: 4</samp> 分别表示用空格和制表符缩进。单击这里可以修改缩进设置，也可以转换文件中已有的缩进。<sup id="cite-3"><a href="#ref-3">[3]</a></sup>

### 焦点移动

浏览网页时，按 <kbd>Tab</kbd> 通常将焦点移到下一个可操作的元素，按 <kbd>Shift</kbd> + <kbd>Tab</kbd> 则反向移动。遇到一组单选按钮时，通常用 <kbd>Tab</kbd> 进入这一组，再用方向键切换选项。<sup id="cite-4"><a href="#ref-4">[4]</a></sup>

本页的<button type="button" data-show="rail" aria-controls="appearance">外观</button>设置就是一例。焦点落在「文本」一组时，按方向键可改字号，再按 <kbd>Tab</kbd> 就会进入「宽度」一组。

### 自动补全

有些编辑器会在光标之后用浅色显示[自动补全](https://zh.wikipedia.org/zh-cn/自动补全)的建议。以 VS Code 中的 GitHub Copilot 为例，建议出现时，按 <kbd>Tab</kbd> 接受这段文字，按 <kbd>Esc</kbd> 则将其关闭。<sup id="cite-5"><a href="#ref-5">[5]</a></sup>

<figure class="sentence">
  <div class="phrase" aria-live="polite">一本按照自己的兴趣<span class="caret" aria-hidden="true"></span><span class="ghost">编纂的个人百科全书。</span></div>
  <figcaption><span>行内补全示例</span><button type="button" class="accept" aria-label="接受补全示例">Tab ⇥</button></figcaption>
</figure>

## 参见

- [制表符分隔值](https://en.wikipedia.org/wiki/Tab-separated_values)（TSV）用制表符区分表格中的各个字段。
- [空格与制表符](#文本缩进)可以排出相同的缩进，改变制表位间距后，两者的差别就显现出来了。

## 参考资料

<ol class="bibliography">
  <li id="ref-1"><a class="backref" href="#cite-1" aria-label="返回引文 1">^</a> <a href="https://zh.wikipedia.org/zh-cn/制表键">制表键</a>．维基百科．</li>
  <li id="ref-2"><a class="backref" href="#cite-2" aria-label="返回引文 2">^</a> W3C．<a href="https://www.w3.org/TR/css-text-3/#white-space-phase-2">CSS Text Module Level 3</a>，§ 4.1.2、§ 4.2．</li>
  <li id="ref-3"><a class="backref" href="#cite-3" aria-label="返回引文 3">^</a> Microsoft．<a href="https://code.visualstudio.com/docs/editing/codebasics#_indentation">Basic editing in Visual Studio Code</a>，Indentation．</li>
  <li id="ref-4"><a class="backref" href="#cite-4" aria-label="返回引文 4">^</a> W3C．<a href="https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/">Developing a Keyboard Interface</a>．</li>
  <li id="ref-5"><a class="backref" href="#cite-5" aria-label="返回引文 5">^</a> Microsoft．<a href="https://code.visualstudio.com/docs/editing/ai-powered-suggestions">Inline suggestions from GitHub Copilot in VS Code</a>．</li>
</ol>

补全示例中的句子引自朝霧杏沙的随笔[《我为什么还要做一个 Wiki？》](https://azusaaa.com/posts/why-a-wiki/#一点有趣的地方)。

<details class="series" open>
  <summary>键盘输入与文本编辑</summary>
  <div><b>键盘</b><span><a href="https://zh.wikipedia.org/zh-cn/QWERTY">QWERTY 布局</a><strong>Tab 键</strong><a href="#焦点移动">键盘焦点</a></span></div>
  <div><b>文本</b><span><a href="#制表位">水平制表符</a><a href="https://en.wikipedia.org/wiki/Tab-separated_values">TSV</a><a href="#自动补全">自动补全</a></span></div>
</details>
