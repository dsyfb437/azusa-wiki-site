# 新库的本地预览

在仓库根目录打开 PowerShell，运行 `.\wiki.cmd p`。打开 [本机预览](http://127.0.0.1:8080/)，修改笔记或样式后等终端重新显示「校验通过」，刷新网页即可。按 Ctrl+C 结束预览。若要和已经运行的预览并存，可在 Ubuntu-Dev 中用 `WIKI_PORT=8081 node .quartz/run.mjs p` 启动另一个端口。

本机不带路径的 `wiki p` 仍然指向旧库。在 Linux 下，从新库根目录运行 `node .quartz/run.mjs p`。首次运行会下载并校验固定版本的 Quartz，按上游锁文件安装依赖。Windows 启动器使用已有的 Ubuntu-Dev、Node 和 npm。

`.\wiki.cmd b` 在本地构建不含样稿的版本，显示输出路径。两个命令都不推送或发布。生成文件、依赖和上游源码在 Linux 的 `~/.cache/azusa-wiki-next/` 下，设置了 XDG_CACHE_HOME 时以它为准。

## 同域名下的新旧两版

新版使用根路径，首页插画下方保留[旧版入口](http://127.0.0.1:8080/old/)。两版各有自己的搜索和导航。首页原稿中的公开地址为 `https://wiki.azusaaa.com/old/`，站点里用同域名路径 `/old/`，便于先在本机预览。

预览和正式构建都从同级仓库 `azusa-wiki-archive` 的 `snapshot/old.tar.gz` 读取 2026 年 12 月 6 日的公开快照。另一台机器上可把两个仓库并排检出，或用 `WIKI_ARCHIVE` 指定快照文件路径。快照里的目录区分大小写，解包和部署都要保留大小写。构建先验证 SHA-256，缺失或校验失败时保留上一次成功产物。

原站文章、栏目、标签和别名从原网址转往对应旧页，保留查询参数和章节锚点。新版写到相同网址时自动接管，旧文章仍可经 `/old/` 访问。归档仓库保留发布时的内容与历史，主站负责统一发布，无需为归档单独设置域名。旧站迁移完成前，保留快照、原仓库及首页入口。

## 发布

[主站仓库](https://github.com/dsyfb437/azusa-wiki-site) 的 `main` 分支更新后，[部署流程](../.github/workflows/pages.yml) 从[归档仓库](https://github.com/dsyfb437/azusa-wiki-archive) 检出固定提交，只读取其中的快照，再执行 `node .quartz/run.mjs b`。构建和链接检查通过后，GitHub Pages 发布同一份静态网站。仓库公开，未在网页展示的资料也可从仓库访问。

## 首页与正文

- 站名在 `quartz.config.yaml`。首页的日文署名、读音和关于页链接在 `home.json` 的 `greeting` 中，正文署名仍用 `author`。选读用条目标题或别名匹配。
- `art/window-light.webp` 和 `art/window-dark.webp` 随系统配色切换。站点图标 `art/azusa.png` 及 `art/klee-one/` 中的名字专用字体沿用博客资源，字体授权见同目录的 `OFL.txt`。
- 课程按根目录 `index.md` 中的链接先后排列，取带「课程」标签的目录页。课程名打开全文，右侧加号展开该页的二级标题。
- 导航和首页的博客入口由 `home.json` 中的 `blog` 控制。条目中引用随笔时，在相关段落直接链接博客原文。联合预览时先运行 `blog p`，再运行 `.\wiki.cmd p`。检测到本机博客后，预览链接自动指向它。单独预览和正式构建使用公开网址。
- `index.md` 和 `notes/` 参与构建。还没动笔的小节保留为灰色目录文字，有了正文再生成页面。只有正文链接引用到的 `sources/` 和 `assets/` 附件才会复制到输出目录。分享构建产物前也要检查这些附件。
- `example/` 里的《Tab 键》只在本地预览出现。同名正式笔记会取代样稿。
- `Book.tsx` 负责 Quartz 的页面布局，`book.scss` 管排版，`client.js` 提供检索、目录和阅读交互。修改 `run.mjs` 或启动器后需要重启。
