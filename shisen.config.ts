import { readdirSync } from "node:fs"
import { mountArchive } from "./scripts/archive.mjs"
import { linkBlogPreview } from "./scripts/blog.mjs"

const repository = "https://github.com/dsyfb437/azusa-wiki-site"

// A real article takes the place of the local layout sample.
const hasTabArticle = () =>
  readdirSync(new URL("./notes/", import.meta.url), { recursive: true })
    .some((name) => name === "Tab 键.md" || name.endsWith("/Tab 键.md"))

export default ({ preview }: { preview: boolean }) => ({
  title: "azusa’s wiki",
  subtitle: "个人百科全书",
  signature: "朝霧杏沙",
  url: "https://wiki.azusaaa.com/",
  repository,
  branch: "main",
  logo: "assets/site/azusa.png",
  navigation: [{ label: "博客", url: "https://azusaaa.com/" }],
  volumesTitle: "课程目录",
  volumesLink: { label: "教材与课件", url: repository + "/blob/main/sources/课程资料.md" },
  previousStoragePrefix: "azusa.wiki.",
  companion: {
    label: "旧版 Wiki",
    url: "old/",
    search: true,
    footer: "尚未迁入的条目可在 {link} 查阅。",
  },
  siteAssets: [
    "assets/personal.css",
    "assets/site/klee-one/about-name-600.woff2",
    "assets/site/klee-one/OFL.txt",
    "assets/figures/square.js",
    ...(preview ? ["assets/figures/tab.css", "assets/figures/tab.js", "assets/figures/tab-dark.webp"] : []),
  ],
  previewPages: preview && !hasTabArticle() ? ["example/Tab 键.md"] : [],
  async afterRender({ out, prefix }: { out: string; prefix: string }) {
    if (prefix) throw Error("当前归档固定在 /old/，请从站点根目录构建")
    if (preview) await linkBlogPreview(out)
    await mountArchive(out)
  },
})
