import type { PageFrame, PageFrameProps } from "./quartz/components/frames"
import type { QuartzPluginData as Note } from "./quartz/plugins/vfile"
import { pathToRoot, resolveRelative, simplifySlug } from "./quartz/util/path"
import type { Root } from "hast"
import { visit } from "unist-util-visit"
import home from "./home.json"

function title(note: Note) {
  return String(note.frontmatter?.title || note.slug)
}
function tagged(note: Note, tag: string) {
  return note.frontmatter?.tags?.includes(tag)
}
function aliases(note: Note): string[] {
  const a = note.frontmatter?.aliases
  return Array.isArray(a) ? a.map(String) : []
}
function contents(tree: Root) {
  const headings: { depth: string; id: string; name: string }[] = []
  if (!tree) return headings
  visit(tree, "element", (node) => {
    if (!/^h[23]$/.test(node.tagName) || !node.properties.id) return
    let label = ""
    visit(node, "text", (t) => {
      label += t.value
    })
    headings.push({ depth: node.tagName, id: String(node.properties.id), name: label.trim() })
  })
  return headings
}

function render({ componentData: data, pageBody: Content }: PageFrameProps) {
  const { fileData: note, allFiles, cfg } = data
  const slug = note.slug!
  const root = slug === "404" ? "" : pathToRoot(slug)
  const href = (other: Note) =>
    slug === "404" ? "/" + simplifySlug(other.slug!) : resolveRelative(slug, other.slug!)
  const asset = (file: string) => root + "/static/" + file
  const art = (name: string) => asset("azusa/" + name)
  const atHome = slug === "index"
  const toc = contents(data.tree as Root)
  const byName = (name: string) =>
    allFiles.find((f) => title(f) === name || aliases(f).includes(name))
  const index = allFiles.find((f) => f.slug === "index")
  const linked = (index?.links ?? [])
    .map((link) => allFiles.find((f) => simplifySlug(f.slug!) === link))
    .filter((f): f is Note => !!f)
  const courses = linked.filter((f) => tagged(f, "课程"))
  const topics = linked.filter((f) => tagged(f, "专题"))
  const directories = [...courses, ...topics]
  const isEssay = tagged(note, "随笔")
  const course = courses.find((f) => f.slug === slug)
  const parent = directories.find((f) => f.links?.includes(simplifySlug(slug)))
  const featured = home.featured.flatMap((f) => {
    const target = byName(f.name)
    return target ? [{ ...f, target }] : []
  })
  const current = featured.find((f) => f.target.slug === slug)
  const incoming = allFiles.filter(
    (f) =>
      f.slug !== slug &&
      f.slug !== index?.slug &&
      f.slug !== parent?.slug &&
      f.links?.includes(simplifySlug(slug)),
  )
  const searchList = allFiles
    .filter((f) => f.slug && f.slug !== "index" && f.slug !== "404")
    .map((f) => ({
      title: title(f),
      url: href(f),
      slug: f.slug,
      aliases: aliases(f),
      entry: !directories.includes(f) && !tagged(f, "随笔"),
    }))
  function Photo({ name, alt }: { name: string; alt: string }) {
    return (
      <picture>
        <source media="(prefers-color-scheme: dark)" srcSet={art(name + "-dark.webp")} />
        <img src={art(name + "-light.webp")} alt={alt} />
      </picture>
    )
  }
  const header = (
    <header class="mast">
      <a href={root + "/"} aria-label={atHome ? undefined : "回到首页"} class="sign">
        <img class="portrait" src={asset("icon.png")} alt="" width="44" height="44" />
        {atHome ? <h1>{cfg.pageTitle}</h1> : <span>{cfg.pageTitle}</span>}
      </a>
      <div class="book-search" role="search">
        <label>
          <svg
            width="17"
            height="17"
            viewBox="0 0 20 20"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            aria-hidden="true"
          >
            <circle cx="8.5" cy="8.5" r="6.5" />
            <path d="m13.3 13.3 5 5" />
          </svg>
          <input
            type="search"
            autocomplete="off"
            aria-label="搜索条目"
            placeholder="搜索条目"
            aria-controls="matches"
          />
          <kbd>/</kbd>
        </label>
        <div id="matches" hidden />
      </div>
      <nav aria-label="站点导航">
        <a aria-current={atHome ? "page" : undefined} href={root + "/"}>
          首页
        </a>
        {searchList.some((f) => f.entry) && (
          <button type="button" id="random-page">
            随机<span>条目</span>
          </button>
        )}
        <a href={home.blog.url} title={home.blog.name} class="to-blog">
          博客<span aria-hidden="true">↗</span>
        </a>
      </nav>
    </header>
  )

  function Homepage() {
    const { name, reading, about } = home.signature
    return (
      <main class="azusa-home">
        <div class="welcome">
          <Photo name="window" alt="白猫枕着笔记本睡在窗边，旁边放着一副蓝色耳机" />
          <a class="signature" href={about} lang="ja" title={`${reading} · 关于 · 朝西的窗`}>
            {name}
          </a>
        </div>
        <p class="archive-note">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
            stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l3 2" />
          </svg>
          <span>尚未迁入的条目可在<a href="/old/">旧版 Wiki</a>查阅。</span>
        </p>
        <div class="homecolumns">
          <section class="featured">
            <h2>条目选读</h2>
            {featured.map(({ name, art, intro, target }) => (
              <div class="entry-row" key={name}>
                <a class="thumb" href={href(target)} aria-label={"阅读" + name}>
                  <Photo name={art} alt="" />
                </a>
                <div>
                  <h3>
                    <a class="internal" href={href(target)}>
                      {name}
                    </a>
                  </h3>
                  <p>{intro}</p>
                </div>
              </div>
            ))}
          </section>
          <aside class="shelf">
            <h2>课程目录</h2>
            {courses.map((item, i) => (
              <details class="course-row" key={item.slug}>
                <summary>
                  <span class="counter">{String(i + 1).padStart(2, "0")}</span>
                  <a href={href(item)}>{title(item).replace(/I$/, "Ⅰ")}</a>
                  <span class="opener" aria-hidden="true"></span>
                </summary>
                <div class="chapters">
                  {contents(item.htmlAst as Root)
                    .filter((h) => h.depth === "h2")
                    .map((h) => (
                      <a key={h.id} href={href(item) + "#" + encodeURIComponent(h.id)}>
                        {h.name}
                      </a>
                    ))}
                </div>
              </details>
            ))}
            {topics.length > 0 && (
              <section class="shelf-links">
                <h2>专题</h2>
                <div>
                  {topics.map((item) => (
                    <a key={item.slug} href={href(item)}>{title(item)}</a>
                  ))}
                </div>
              </section>
            )}
            <section class="shelf-links">
              <h2>博客</h2>
              <a class="to-blog" href={home.blog.url}>
                {home.blog.name}<span aria-hidden="true">↗</span>
              </a>
            </section>
          </aside>
        </div>
      </main>
    )
  }

  function Sidebar() {
    if (current?.art === "tab" && tagged(note, "样稿"))
      return (
        <aside class="illustration">
          <figure>
            <Photo name="tab" alt="蓝色的 Tab 键位于 Q 键左侧" />
            <figcaption>QWERTY 键盘左侧的 Tab 键</figcaption>
          </figure>
        </aside>
      )
    if (current?.art === "function")
      return (
        <aside class="illustration">
          <figure class="function-plot">
            <svg viewBox="0 0 264 193" role="img" aria-label="平方函数与直线 y 等于 4 的交点">
              <defs>
                <pattern
                  id="grid"
                  width="16"
                  height="16"
                  patternUnits="userSpaceOnUse"
                  x="132"
                  y="164"
                >
                  <path d="M0 16V0H16" fill="none" stroke="var(--hair)" stroke-width=".7" />
                </pattern>
              </defs>
              <rect width="264" height="193" fill="url(#grid)" />
              <path
                d="M10 164H254m-6 -3 6 3-6 3M132 182V10m-3 6 3-6 3 6"
                stroke="currentColor"
                fill="none"
              />
              <g fill="none" stroke="var(--blue)" stroke-width="2.9">
                <path class="negative" d="M42 6 Q87 164 132 164" />
                <path d="M132 164 Q177 164 222 6" />
              </g>
              <path
                d="M14 36H250M213 36V164"
                fill="none"
                stroke="var(--red)"
                stroke-dasharray="4 3"
              />
              <g fill="var(--red)" text-anchor="middle" font-size="15">
                <g class="negative">
                  <circle cx="51" cy="36" r="4" />
                  <path d="M51 36V164" stroke="var(--red)" stroke-dasharray="4 3" />
                  <text x="51" y="181">
                    −2
                  </text>
                </g>
                <circle cx="213" cy="36" r="4" />
                <text x="213" y="181">
                  2
                </text>
                <text x="121" y="31">
                  4
                </text>
              </g>
              <text fill="var(--blue)" font-size="16" font-style="italic" x="197" y="128">
                y = x²
              </text>
            </svg>
            <figcaption aria-live="polite">2 和 −2 的平方都是 4。</figcaption>
            <button type="button" aria-pressed="false">
              把定义域限制为 x ≥ 0
            </button>
          </figure>
        </aside>
      )
    return null
  }
  function Reading() {
    return (
      <div
        class={
          "reading-page" +
          (current ? " illustrated" : "") +
          (course ? " syllabus" : "") +
          (isEssay ? " essay" : "")
        }
      >
        {toc.length > 0 && (
          <nav class="outline" aria-label="本页目录">
            <details open>
              <summary>目录</summary>
              <div>
                <a href="#top">概述</a>
                {toc.map((h) => (
                  <a href={"#" + encodeURIComponent(h.id)} class={h.depth} key={h.id}>
                    {h.name}
                  </a>
                ))}
              </div>
            </details>
          </nav>
        )}
        <main class="read-body">
          <div class="entry-header">
            <h1>{title(note)}</h1>
            <div class="tools">
              <button type="button" data-size="-1" aria-label="缩小字号">
                A−
              </button>
              <button type="button" data-size="1" aria-label="放大字号">
                A+
              </button>
              <button type="button" id="read-mode" aria-pressed="false">
                阅读
              </button>
            </div>
          </div>
          {(isEssay || tagged(note, "样稿") || tagged(note, "待核对")) && (
            <div class="status">
              {isEssay && <span>{home.author}　/　随笔</span>}
              {tagged(note, "样稿") && <span>本地样稿</span>}
              {tagged(note, "待核对") && <span>待核对</span>}
            </div>
          )}
          <Sidebar />
          <Content {...data} />
          {incoming.length > 0 && (
            <section class="incoming">
              <h2>引用本页</h2>
              {incoming.map((f) => (
                <a href={href(f)} key={f.slug}>
                  {title(f)}
                </a>
              ))}
            </section>
          )}
          <div class="return">
            <a href={root + "/"}>← 首页</a>
            {parent && <a href={href(parent)}>返回 {title(parent)}</a>}
          </div>
        </main>
      </div>
    )
  }
  return (
    <div class="book" id="top" data-notes={JSON.stringify(searchList)}>
      {header}
      {atHome ? (
        <Homepage />
      ) : slug === "404" ? (
        <main>
          <h1>找不到这一页</h1>
          <a href="/">回到首页</a>
        </main>
      ) : (
        <Reading />
      )}
      <script defer src={asset("book.js")} />
    </div>
  )
}

export const book: PageFrame = { name: "azusa", render }
