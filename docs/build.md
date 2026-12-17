# 本地预览与发布

[在线阅读](https://wiki.azusaaa.com/) · [旧版 Wiki](https://wiki.azusaaa.com/old/) · [主仓库](https://github.com/dsyfb437/azusa-wiki-site) · [归档仓库](https://github.com/dsyfb437/azusa-wiki-archive)

用 Obsidian 阅读或编辑 Markdown，只需打开主仓库根目录。以下步骤用于预览和构建网页。

## 首次预览

在 Linux 或 WSL 中准备 Git、Node.js 24、npm 10.9.2 或更高版本、curl 和 tar。旧站的 `Notes/` 和 `notes/` 是两组不同的网址，构建缓存应放在区分大小写的文件系统上。

从同一个父目录检出两个仓库。已有主仓库时跳过第一行，进入实际的主仓库目录即可。

```sh
git clone --depth 1 https://github.com/dsyfb437/azusa-wiki-site.git
git clone --depth 1 https://github.com/dsyfb437/azusa-wiki-archive.git
cd azusa-wiki-site
npm ci --ignore-scripts
npm run dev
```

`npm ci` 按[锁文件](../package-lock.json)安装指定提交的 [Shisen](https://github.com/dsyfb437/shisen)。首次构建时，Shisen 下载并校验 Quartz，再按锁文件安装依赖。看到「校验通过」和预览地址后即可打开[新版首页](http://127.0.0.1:8080/)或[旧版首页](http://127.0.0.1:8080/old/)。编辑笔记或样式后，等构建结束再刷新网页。按 `Ctrl+C` 停止服务。

如果归档仓库放在别处，可用 `WIKI_ARCHIVE` 指定快照文件。端口被占用时可用 `WIKI_PORT` 指定其他端口。

```sh
WIKI_ARCHIVE="$HOME/azusa-wiki-archive/snapshot/old.tar.gz" WIKI_PORT=8081 npm run dev
```

## 日常命令

在主仓库根目录运行。Windows 的 [wiki.cmd](../wiki.cmd) 使用名为 `Ubuntu-Dev` 的 WSL 发行版。其他发行版可直接在各自的终端运行 Linux 命令。PowerShell 中保留 `.\` 前缀，避免调用同名的旧库命令。

| 操作 | Linux / WSL | PowerShell |
| --- | --- | --- |
| 预览并监听修改 | `npm run dev` | `.\wiki.cmd p` |
| 检查正式构建 | `npm run build` | `.\wiki.cmd b` |

两个命令都只在本地运行。只做校验可以用 `npm run check`。正式构建在区分大小写的文件系统中写入 `dist/`。从 WSL 中的 Windows 盘构建时，[构建脚本](../scripts/build.mjs)会改用 `~/.cache/azusa-wiki-site/dist/`，设置了 `XDG_CACHE_HOME` 时以它为缓存根目录。

站点在 [package.json](../package.json) 中固定 Shisen 的完整提交号。升级时将依赖地址末尾换成已验收的提交号，运行 `npm install --package-lock-only --ignore-scripts` 和 `npm ci --ignore-scripts`，再预览、构建。一起提交清单和锁文件。

## 写作与页面

- [首页原稿](../index.md)中指向「专题」和「课程」目录的链接决定两栏各自的顺序。增删条目时直接编辑对应目录的 Markdown。Shisen 读取 Quartz 解析后的标题和链接，同一目录内多次提到同一条目时只列第一次。
- 专题按二级标题分组，组内按正文中首次链接的顺序排列。首页条目旁的小字默认选取正文中的小标题，点击可直达该节。想另写一句说明时，可在目录的 Markdown 链接中加标题，或在条目的 frontmatter 中写 `caption`，链接标题优先。
- 课程按二级标题计章，展开可跳到各章。课名用条目的 `title`，网址由文件名决定。已写的小节直接出现在课程名下。首页计数、条目索引和随机条目共用一份清单，排除首页、目录、样稿、随笔和空白页。尚未归入目录的正文也会列在首页。
- [条目](../notes/)使用相对链接。空白小节以灰色标题保留在课程目录里，写入内容后才会生成页面。与已有章节互相引用时，可以先看[这篇条目的源文件](../notes/微积分/01%20函数、极限与连续/1.1%20映射与函数.md)。
- 搜索先按标题和别名匹配，再查小标题和正文。命中正文时，链接指向所在小节。目录中带编号的空白小节会标明「待写」，点击后定位到目录中的对应行。例如，搜索「泰勒公式」可以直接找到微积分Ⅰ的 §2.8。
- `assets/` 放插图等附件，[sources/](../sources/课程资料.md) 放参考原件。网页构建只复制已引用的附件、条目配图和站点配置中列出的资源。路径中的空格写成 `%20`。仓库本身公开，未被引用的文件也可以从 GitHub 访问。
- [站点配置](../shisen.config.ts)保存署名、博客、仓库、课程资料和旧版入口。条目用 `illustration` 和 `figureCaption` 指定配图和图注。本站的[样式](../assets/personal.css)和[插图](../assets/figures/)随仓库维护。通用布局与交互在 [Shisen](https://github.com/dsyfb437/shisen) 中维护。修改 [scripts/](../scripts/) 下的构建脚本后，重启预览。
- 插画默认随系统明暗模式切换。字号、宽度、颜色和最近浏览的页面记录保存在当前浏览器中。头像和落款用字沿用博客资源，Klee One 字体的授权见 [OFL.txt](../assets/site/klee-one/OFL.txt)。

### 预览与正式版的区别

[《Tab 键》样稿](../example/Tab%20键.md)仅在预览时加入。写入正式的同名笔记后会优先采用正式条目。联合预览时先启动博客，再启动 Wiki。只有在本机博客的规范网址与配置一致时，预览才把博客链接改到本机。正式构建保留公开网址。

本地预览中的「查看源代码」打开当前页面的 Markdown。正式构建链接到 GitHub 仓库中的对应文件，不附带预览用的 Markdown 副本。

## 发布和旧网址

[主仓库部署流程](../.github/workflows/pages.yml)在 `main` 收到推送或手动触发时运行。它检出[已固定的归档快照](https://github.com/dsyfb437/azusa-wiki-archive/tree/d13bfa6f149b6ef125a0c82cb35a15681a4fb6ed/snapshot)，运行正式构建，检查站内链接和资源，再由 GitHub Pages 发布两个版本。可在[部署记录](https://github.com/dsyfb437/azusa-wiki-site/actions/workflows/pages.yml)查看结果。

旧站保留在同一域名的 `/old/`，使用独立的样式、搜索和导航。原文章、目录和别名会转到对应旧页，保留查询参数和章节锚点。新版写到同一网址时会自动接管该网址，旧文章仍可从 `/old/` 访问。迁移完成前保留归档、旧网址和首页入口。

本站在 [shisen.config.ts](../shisen.config.ts) 中启用 `companion`，由[归档脚本](../scripts/archive.mjs)校验并挂载旧站。输入搜索词后，浏览器按需读取旧站索引，将匹配的条目单列在「旧版 Wiki」下。旧版条目不计入新版篇数、条目索引和随机条目。`companion.search` 只控制搜索分组，关闭后仍可通过旧版入口查阅。

如果构建报告快照缺失，先检查主仓库旁边的 `azusa-wiki-archive/snapshot/old.tar.gz` 或 `WIKI_ARCHIVE`。如果 SHA-256 不匹配，核实快照来自部署流程固定的提交。构建失败会保留上一次成功生成的站点。
