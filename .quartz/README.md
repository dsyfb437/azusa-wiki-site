# 本地预览与发布

[在线阅读](https://wiki.azusaaa.com/) · [旧版 Wiki](https://wiki.azusaaa.com/old/) · [主仓库](https://github.com/dsyfb437/azusa-wiki-site) · [归档仓库](https://github.com/dsyfb437/azusa-wiki-archive)

用 Obsidian 阅读或编辑 Markdown，只需打开主仓库根目录。以下步骤用于预览和构建网页。

## 首次预览

在 Linux 或 WSL 中准备 Git、Node.js 22.22 或更高版本、npm 10.9.2 或更高版本、curl 和 tar。旧站的 `Notes/` 和 `notes/` 是两组不同的网址，构建缓存应放在区分大小写的文件系统上。

从同一个父目录检出两个仓库。已有主仓库时跳过第一行，进入实际的主仓库目录即可。

```sh
git clone --depth 1 https://github.com/dsyfb437/azusa-wiki-site.git
git clone --depth 1 https://github.com/dsyfb437/azusa-wiki-archive.git
cd azusa-wiki-site
node .quartz/run.mjs p
```

第一次运行会下载并校验 Quartz，再按上游锁文件安装依赖。看到「校验通过」和预览地址后即可打开[新版首页](http://127.0.0.1:8080/)或[旧版首页](http://127.0.0.1:8080/old/)。编辑笔记或样式后，等构建结束再刷新网页。按 `Ctrl+C` 停止服务。

如果归档仓库放在别处，可用 `WIKI_ARCHIVE` 指定快照文件。端口被占用时可用 `WIKI_PORT` 指定其他端口。

```sh
WIKI_ARCHIVE="$HOME/azusa-wiki-archive/snapshot/old.tar.gz" WIKI_PORT=8081 node .quartz/run.mjs p
```

## 日常命令

在主仓库根目录运行。Windows 的 [wiki.cmd](../wiki.cmd) 使用名为 `Ubuntu-Dev` 的 WSL 发行版。其他发行版可直接在各自的终端运行 Linux 命令。PowerShell 中保留 `.\` 前缀，避免调用同名的旧库命令。

| 操作 | Linux / WSL | PowerShell |
| --- | --- | --- |
| 预览并监听修改 | `node .quartz/run.mjs p` | `.\wiki.cmd p` |
| 检查正式构建 | `node .quartz/run.mjs b` | `.\wiki.cmd b` |

两个命令都只在本地运行。生成文件默认位于 `~/.cache/azusa-wiki-next/` 下的 `preview/` 或 `public/`，设置了 `XDG_CACHE_HOME` 时以它为缓存根目录。具体位置以终端打印的「产物」为准。

## 写作与页面

- [首页原稿](../index.md)决定课程和专题的排列顺序。链接到带「课程」标签的目录页后，首页会列出课程名，展开后显示该页的二级标题。带「专题」标签的目录页单独列在「专题」下。
- [条目](../notes/)使用相对链接。空白小节以灰色标题保留在课程目录里，写入内容后才会生成页面。与已有章节互相引用时，可以先看[这篇条目的源文件](../notes/微积分/01%20函数、极限与连续/1.1%20映射与函数.md)。
- `assets/` 放插图等附件，[sources/](../sources/课程资料.md) 放参考原件。网页构建只复制首页和条目以 Markdown 相对链接引用的附件。路径中的空格写成 `%20`。仓库本身公开，未被引用的文件也可以从 GitHub 访问。
- [首页配置](home.json)中的 `signature` 控制插图落款、读音和关于页链接，`featured` 按标题或别名选取条目，`blog` 设置博客地址。站名和配色见 [Quartz 配置](quartz.config.yaml)。
- [页面布局](Book.tsx)、[排版](book.scss)和[阅读交互](client.js)分别负责页面结构、样式与浏览器行为。修改[构建脚本](run.mjs)、[归档脚本](archive.mjs)或启动器后需要重启预览。
- 首页插画随系统明暗模式切换。头像和落款用字沿用博客资源，Klee One 字体的授权见 [OFL.txt](art/klee-one/OFL.txt)。

### 预览与正式版的区别

[《Tab 键》样稿](example/Tab%20键.md)仅在预览时加入。写入正式的同名笔记后会优先采用正式条目。联合预览时先启动博客，再启动 Wiki。只有在本机博客的规范网址与配置一致时，预览才把博客链接改到本机。正式构建保留公开网址。

## 发布和旧网址

[主仓库部署流程](../.github/workflows/pages.yml)在 `main` 收到推送或手动触发时运行。它检出[已固定的归档快照](https://github.com/dsyfb437/azusa-wiki-archive/tree/d13bfa6f149b6ef125a0c82cb35a15681a4fb6ed/snapshot)，运行正式构建，检查站内链接和资源，再由 GitHub Pages 发布两个版本。可在[部署记录](https://github.com/dsyfb437/azusa-wiki-site/actions/workflows/pages.yml)查看结果。

旧站保留在同一域名的 `/old/`，使用独立的样式、搜索和导航。原文章、目录和别名会转到对应旧页，保留查询参数和章节锚点。新版写到同一网址时会自动接管该网址，旧文章仍可从 `/old/` 访问。迁移完成前保留归档、旧网址和首页入口。

如果构建报告快照缺失，先检查主仓库旁边的 `azusa-wiki-archive/snapshot/old.tar.gz` 或 `WIKI_ARCHIVE`。如果 SHA-256 不匹配，核实快照来自部署流程固定的提交。构建失败会保留上一次成功生成的站点。
