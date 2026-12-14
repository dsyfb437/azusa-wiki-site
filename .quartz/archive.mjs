import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { cp, mkdir, readFile, readdir, writeFile } from "node:fs/promises"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"

// azusa-wiki-archive @ d13bfa6f149b6ef125a0c82cb35a15681a4fb6ed
// Keep the frozen pages out of Quartz's content graph, search and random entries.
const digest = "3559cf01e8d86cf7f58afb9349dedf4ffbaac9de39528b8b39d537376831b882"
const sibling = fileURLToPath(new URL("../../azusa-wiki-archive/snapshot/old.tar.gz", import.meta.url))

function forward(url) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<title>旧版 Wiki</title><meta name="robots" content="noindex">
<link rel="canonical" href="${url}">
<script>location.replace(${JSON.stringify(url)}+location.search+location.hash)</script>
<noscript><meta http-equiv="refresh" content="0;url=${url}"></noscript>
</head><body><a href="${url}">前往旧版条目</a></body></html>\n`
}

export async function mountArchive(out) {
  const source = process.env.WIKI_ARCHIVE || sibling
  if (!existsSync(source)) throw Error("缺少旧站快照，请检查 WIKI_ARCHIVE 或 " + source)
  const snapshot = await readFile(source)
  if (createHash("sha256").update(snapshot).digest("hex") !== digest)
    throw Error("旧站快照 SHA-256 不符，已停止构建")
  const root = join(out, "old")
  await mkdir(root) // This URL is reserved. Never merge into an existing new page.
  execFileSync("tar", ["-xzf", "-", "--no-same-owner", "-C", root], { input: snapshot })
  const index = JSON.parse(await readFile(join(root, "static/contentIndex.json"), "utf8"))
  if (!existsSync(join(root, "index.html")) || !index.index || Object.keys(index).length !== 559)
    throw Error("旧站首页或搜索索引不完整")

  const base = new URL("https://wiki.azusaaa.com/old/")
  const files = (await readdir(root, { recursive: true, withFileTypes: true }))
    .filter((f) => f.isFile()).map((f) => relative(root, join(f.parentPath, f.name)))
  let redirects = 0, assets = 0, taken = 0
  for (const file of files) {
    const dest = join(out, file)
    if (file.startsWith("assets/")) {
      if (!existsSync(dest)) {
        await cp(join(root, file), dest)
        assets++
      }
      continue
    }
    if (!file.endsWith(".html") || file === "index.html" || file === "404.html") continue
    // A real new article always wins, including an equivalent folder URL.
    const slug = file.replace(/(\/index)?\.html$/, "")
    if (existsSync(join(out, slug + ".html")) || existsSync(join(out, slug, "index.html"))) {
      taken++
      continue
    }
    const page = await readFile(join(root, file), "utf8")
    const path = file.split("/").map(encodeURIComponent).join("/")
    const url = new URL(path, base)
    // Resolve the original uppercase aliases in one hop, retaining fragments and queries.
    const alias = page.includes('http-equiv="refresh"')
      ? page.match(/<link rel="canonical" href="([^"]+)"/)?.[1]
      : null
    const target = alias ? new URL(alias, url) : url
    if (target.origin !== base.origin || !target.pathname.startsWith(base.pathname))
      throw Error("旧站跳转目标越界 " + file)
    const link = target.pathname.replace(/\/index\.html$/, "/").replace(/\.html$/, "")
    const filename = decodeURIComponent(link) + (link.endsWith("/") ? "index.html" : ".html")
    if (!existsSync(join(out, filename))) throw Error("旧站跳转目标不存在 " + link)
    await mkdir(dirname(dest), { recursive: true })
    await writeFile(dest, forward(link), { flag: "wx" })
    redirects++
  }
  console.log("旧版 /old/ · 旧网址跳转", redirects, "· 新版接管", taken, "· 兼容附件", assets)
}
