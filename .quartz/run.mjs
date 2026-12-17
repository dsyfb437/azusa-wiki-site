// Run from either the Obsidian vault or its .quartz directory. Nothing is pushed.
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { createServer } from "node:http"
import { createRequire } from "node:module"
import { homedir } from "node:os"
import { dirname, join, resolve, relative, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { existsSync } from "node:fs"
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises"

const theme = dirname(fileURLToPath(import.meta.url))
const vault = dirname(theme)
const preview = ["p", "preview"].includes(process.argv[2])
const port = Number(process.env.WIKI_PORT || 8080)
const version = "5.5.0"
const expected = "165c81c35d4ec9c3a163ccce1aada77a8e0f239a8eb49ca46d8dc8f35f3a7c48"
const cache = join(process.env.XDG_CACHE_HOME || join(homedir(), ".cache"), "azusa-wiki-next")
const engine = join(cache, "quartz-" + version)
const requireQuartz = createRequire(join(engine, "package.json"))
const run = (exe, args, cwd) => execFileSync(exe, args, { cwd, stdio: "inherit" })

async function bootstrap() {
  await mkdir(cache, { recursive: true })
  const archive = engine + ".tgz"
  if (!existsSync(archive)) {
    run(
      "curl",
      [
        "-fsSL",
        "--retry",
        "2",
        "https://codeload.github.com/jackyzha0/quartz/tar.gz/refs/tags/v" + version,
        "-o",
        archive + ".part",
      ],
      cache,
    )
    await rename(archive + ".part", archive)
  }
  if (
    createHash("sha256")
      .update(await readFile(archive))
      .digest("hex") !== expected
  )
    throw Error("Quartz 压缩包校验失败，请检查 " + archive)
  if (!existsSync(join(engine, "quartz/bootstrap-cli.mjs"))) run("tar", ["-xzf", archive], cache)
  if (!existsSync(join(engine, "node_modules/.package-lock.json")))
    run("npm", ["ci", "--no-audit", "--no-fund", "--prefer-offline"], engine)
}

async function list(dir) {
  const files = await readdir(dir, { withFileTypes: true, recursive: true })
  return files.filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name))
}

// Only Markdown under notes, the index and referenced attachments enter the build.
// Blank chapter files remain in Obsidian; render their labels without dead links.
async function exportVault(input) {
  const files = [
    join(vault, "index.md"),
    ...(await list(join(vault, "notes"))).filter((f) => f.endsWith(".md")),
  ]
  const pages = new Map(
    await Promise.all(files.map(async (f) => [f, (await readFile(f, "utf8")).trim()])),
  )
  const assets = new Set(),
    errors = []
  const pending = new Set([...pages.keys()].filter((f) => !pages.get(f)))
  for (const [src, body] of pages) {
    if (!body) continue
    const file = relative(vault, src)
    const output = join(input, file)
    const sections = new Set()
    const text = body
      .replace(/^(---\r?\n[\s\S]*?\r?\n---\s*)?# [^\r\n]+\r?\n/, "$1")
      .replace(
        /(!?)\[([^\]\r\n]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g,
        (whole, embed, title, url, offset, markdown) => {
          if (/^(?:https?:|mailto:|#|\/\/)/i.test(url)) return whole
          const target = resolve(dirname(src), decodeURIComponent(url.split("#")[0]))
          const path = relative(vault, target)
          if (pending.has(target)) {
            // Keep numbered syllabus entries addressable without publishing empty files.
            const standalone = /^[ \t]*(?:\r?\n|$)/.test(markdown.slice(offset + whole.length))
            const number = standalone && title.match(/^(\d+(?:\.\d+)+)\s/)?.[1]
            const id = number && !sections.has(number) ? ' id="section-' + number + '"' : ""
            if (number) sections.add(number)
            return (
              '<span class="pending" title="待写"' +
              id +
              ">" +
              title.replaceAll("&", "&amp;").replaceAll("<", "&lt;") +
              "</span>"
            )
          }
          if (pages.has(target)) return whole
          if (
            (path.startsWith("assets" + sep) || path.startsWith("sources" + sep)) &&
            existsSync(target)
          ) {
            assets.add(path)
          } else errors.push(file + " → " + url)
          return whole
        },
      )
    if (/(?:file:\/\/|(?:^|[\s(])[a-z]:[\\/]|\/mnt\/[a-z]\/)/im.test(text))
      errors.push(file + " 存在本机路径")
    await mkdir(dirname(output), { recursive: true })
    await writeFile(output, text + "\n")
  }
  if (errors.length) throw Error(errors.join("\n"))
  for (const path of assets) {
    const source = join(vault, path)
    const meta = await stat(source)
    if (!meta.isFile()) throw Error("附件并非文件 " + path)
    await cp(source, join(input, path))
  }
  if (preview && !files.some((f) => f.endsWith("/Tab 键.md"))) {
    await cp(join(theme, "example"), join(input, "example"), { recursive: true })
  }
  console.log(
    "新库",
    vault,
    "· 正文及目录",
    pages.size - pending.size,
    "· 空白小节",
    pending.size,
    "· 引用附件",
    assets.size,
  )
}

// Only local previews follow the companion blog's dev server. Verify its canonical
// URL first so a different app using that port cannot claim the blog links.
async function linkBlogPreview(out) {
  const { blog } = JSON.parse(await readFile(join(theme, "home.json"), "utf8"))
  if (!blog.preview) return
  const local = new URL(blog.preview)
  if (local.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(local.hostname))
    throw Error("博客预览地址需要指向本机")
  try {
    const response = await fetch(local, { redirect: "error", signal: AbortSignal.timeout(1500) })
    if (!response.ok || !(await response.text()).includes(`rel="canonical" href="${blog.url}"`))
      return
  } catch {
    return // A standalone Wiki preview keeps the public URLs.
  }
  for (const file of (await list(out)).filter((f) => f.endsWith(".html"))) {
    const html = await readFile(file, "utf8")
    const linked = html.replaceAll(`href="${blog.url}`, `href="${local.href}`)
    if (linked !== html) await writeFile(file, linked)
  }
  console.log("博客预览", local.href)
}

// Check Quartz's actual output as well as Markdown, including the custom home and navigation.
async function audit(out, html) {
  const { fromHtml } = await import(pathToFileURL(requireQuartz.resolve("hast-util-from-html")))
  const { visit } = await import(pathToFileURL(requireQuartz.resolve("unist-util-visit")))
  const indexPath = join(out, "static/contentIndex.json")
  const index = JSON.parse(await readFile(indexPath, "utf8"))
  const errors = new Set(),
    links = [],
    ids = new Map()
  for (const file of html) {
    const path = "/" + relative(out, file)
    const root = fromHtml(await readFile(file, "utf8"))
    const anchors = new Set()
    const page = index[relative(out, file).replace(/\.html$/, "")]
    if (page) page.sections = []
    const lines = page ? "\n" + page.content + "\n" : ""
    let cursor = 0
    ids.set(path, anchors)
    visit(root, "element", (node) => {
      const { href, src, id } = node.properties
      if (page && id) {
        // Use the rendered anchor, not a second implementation of Quartz's slug rules.
        const pending = node.properties.className?.includes("pending")
        const name = pending ? node.children[0]?.value : node.properties.dataHeading
        if (name) {
          const start = lines.indexOf("\n" + name + "\n", cursor)
          if (start >= 0) {
            page.sections.push({ id, name, start, ...(pending && { pending: true }) })
            cursor = start + name.length
          }
        }
      }
      if (node.properties.dataNotes) {
        const candidates = JSON.parse(String(node.properties.dataNotes))
        if (candidates.some((n) => !n.slug || n.slug === "404" || n.slug === "index"))
          errors.add(path + " 的条目索引含系统页")
      }
      if (node.properties.dataMmlNode === "merror") errors.add(path + " 存在公式错误")
      if (id) anchors.add(id)
      const link = node.tagName === "a" || node.tagName === "link" ? href : src
      if (!link || typeof link !== "string" || /^(https?:|mailto:|data:|\/\/)/.test(link)) return
      const url = new URL(link, "http://localhost" + encodeURI(path))
      if (url.protocol !== "http:") errors.add(path + " → " + link)
      else
        links.push([path, decodeURIComponent(url.pathname), decodeURIComponent(url.hash.slice(1))])
    })
  }
  for (const [source, path, hash] of links) {
    const dest = path.endsWith("/")
      ? path + "index.html"
      : ids.has(path + ".html")
        ? path + ".html"
        : path
    if (!existsSync(join(out, dest)) || (hash && ids.has(dest) && !ids.get(dest).has(hash)))
      errors.add(source + " → " + path + (hash ? "#" + hash : ""))
  }
  if (
    !ids.has("/index.html") ||
    !(await readFile(join(out, "index.html"), "utf8")).includes("azusa-home")
  )
    throw Error("未生成新库首页")
  if (errors.size) throw Error("生成后断链\n" + [...errors].join("\n"))
  await writeFile(indexPath, JSON.stringify(index))
  console.log("校验通过 · " + html.length + " 页 · " + links.length + " 个站内链接与资源")
}

async function build() {
  const scratch = await mkdtemp(join(engine, "book-"))
  const input = join(scratch, "vault")
  const out = join(scratch, "public")
  try {
    for (const f of ["quartz.ts", "quartz.config.yaml", "Book.tsx", "catalogue.ts"])
      await cp(join(theme, f), join(engine, f))
    const home = JSON.parse(await readFile(join(theme, "home.json"), "utf8"))
    if (home.archive) home.archive.url = "/old/"
    if (!home.materials || !existsSync(join(vault, home.materials))) home.materials = ""
    await writeFile(join(engine, "home.json"), JSON.stringify({ ...home, preview }))
    await cp(join(theme, "book.scss"), join(engine, "quartz/styles/custom.scss"))
    await cp(join(theme, "client.js"), join(engine, "quartz/static/book.js"))
    await cp(join(theme, "art"), join(engine, "quartz/static/azusa"), { recursive: true })
    await cp(join(theme, "art/azusa.png"), join(engine, "quartz/static/icon.png"))
    await cp(join(theme, "art/azusa.png"), join(engine, "quartz/static/og-image.png"))
    await exportVault(input)
    run(
      process.execPath,
      [
        "quartz/bootstrap-cli.mjs",
        "build",
        "--concurrency",
        "1",
        "-d",
        relative(engine, input),
        "-o",
        relative(engine, out),
      ],
      engine,
    )
    if (preview) {
      // Local edits and examples need not exist on GitHub. Only expose the Markdown
      // that passed exportVault, and only on the loopback preview.
      for (const path of await list(input)) {
        if (!path.endsWith(".md")) continue
        const file = relative(input, path)
        const original = file.startsWith("example/") ? path : join(vault, file)
        await cp(original, join(out, "static/markdown", file + ".txt"))
      }
      await linkBlogPreview(out)
    }
    const current = (await list(out)).filter((f) => f.endsWith(".html"))
    if (home.archive) {
      const { mountArchive } = await import("./archive.mjs")
      await mountArchive(out)
    }
    await audit(out, current)
    const target = join(cache, preview ? "preview" : "public")
    const previous = join(scratch, "previous")
    if (existsSync(target)) await rename(target, previous)
    try {
      await rename(out, target)
    } catch (err) {
      if (existsSync(previous)) await rename(previous, target)
      throw err
    }
    console.log("产物", target)
    return target
  } finally {
    // Both the staging directory and any previous generated output belong to this cache.
    await rm(scratch, { recursive: true, force: true })
  }
}

async function serve(out) {
  const handler = requireQuartz("serve-handler")
  // A URL without a trailing slash would resolve the archive's relative resources at the site root.
  const folders = new Set(
    (existsSync(join(out, "old")) ? await list(join(out, "old")) : [])
      .filter((file) => file.endsWith("/index.html"))
      .map((file) => "/" + encodeURI(relative(out, dirname(file)))),
  )
  const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store")
    const path = req.url.split("?")[0]
    if (folders.has(path)) {
      res.writeHead(308, { Location: path + "/" + req.url.slice(path.length) })
      return res.end()
    }
    return handler(req, res, { public: out, cleanUrls: true, directoryListing: false })
  })
  server.listen(port, "127.0.0.1", () => console.log("本地预览 http://127.0.0.1:" + port + "/"))
  const { watch } = await import(pathToFileURL(requireQuartz.resolve("chokidar")))
  const paths = ["index.md", "notes", "assets", "sources", ".quartz"].map((f) => join(vault, f))
  let timer,
    rebuilding = false,
    repeat = false
  async function refresh() {
    if (rebuilding) {
      repeat = true
      return
    }
    rebuilding = true
    do {
      repeat = false
      try {
        await build()
      } catch (e) {
        console.error(e.message)
      }
    } while (repeat)
    rebuilding = false
  }
  watch(paths, { ignoreInitial: true, usePolling: true, interval: 1500 }).on("all", () => {
    clearTimeout(timer)
    timer = setTimeout(refresh, 350)
  })
}
await bootstrap()
const output = await build()
if (preview) await serve(output)
