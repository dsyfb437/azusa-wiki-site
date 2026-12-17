import type { PageFrame, PageFrameProps } from "./quartz/components/frames"
import type { QuartzPluginData as Note } from "./quartz/plugins/vfile"
import { pathToRoot, resolveRelative, simplifySlug } from "./quartz/util/path"
import type { Root } from "hast"
import { aliases, catalogue, displayTitle, outline, tagged, title } from "./catalogue"
import home from "./home.json"

const icons = {
  menu: "M3 5h18M3 12h18M3 19h18",
  search: "M17 10a7 7 0 1 0-14 0 7 7 0 1 0 14 0Zm-2 5 6 6",
  close: "m5 5 14 14M5 19 19 5",
  glasses:
    "M10 14a4 4 0 1 0-8 0 4 4 0 1 0 8 0Zm12 0a4 4 0 1 0-8 0 4 4 0 1 0 8 0Zm-12 0q2-2 4 0M2 14 5 5h2m15 9-3-9h-2",
  list: "M2 5h2M2 12h2M2 19h2M8 5h14M8 12h14M8 19h14",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1Zm0 0v14",
  expand: "M3 8h13v12H3zM8 5V3h13v12h-2",
}
function Icon({ name, size = 20 }: { name: keyof typeof icons; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.9"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={icons[name]} />
    </svg>
  )
}
function Chevron() {
  return (
    <svg width="12" height="8" viewBox="0 0 12 8" aria-hidden="true">
      <path d="m1 1.5 5 5 5-5" stroke="currentColor" fill="none" stroke-width="1.6" />
    </svg>
  )
}
const options = [
  ["size", "文本", ["small", "小"], ["standard", "标准"], ["large", "大"]],
  ["width", "宽度", ["standard", "标准"], ["wide", "宽"]],
  ["tone", "颜色", ["auto", "自动"], ["light", "浅色"], ["dark", "深色"]],
] as const
function Appearance() {
  return (
    <aside class="appearance" id="appearance" aria-label="外观">
      <div class="cap">
        外观{" "}
        <button data-hide="rail" aria-label="隐藏外观">
          隐藏
        </button>
      </div>
      {options.map(([name, label, ...items]) => (
        <fieldset key={name}>
          <legend>{label}</legend>
          {items.map(([value, caption]) => (
            <label key={value}>
              <input
                type="radio"
                name={name}
                value={value}
                checked={value === "standard" || value === "auto"}
              />
              {caption}
            </label>
          ))}
        </fieldset>
      ))}
    </aside>
  )
}
const encodedPath = (path: string) => path.split("/").map(encodeURIComponent).join("/")
const onGitHub = (path: string) =>
  home.repository + "/blob/" + home.branch + "/" + encodedPath(path)
const fragment = (id: string) => "#" + encodeURIComponent(id)

function render({ componentData: data, pageBody: Content }: PageFrameProps) {
  const { fileData: note, allFiles, cfg } = data
  const slug = note.slug!
  const root = slug === "404" ? "" : pathToRoot(slug)
  const href = (other: Note) =>
    slug === "404" ? "/" + simplifySlug(other.slug!) : resolveRelative(slug, other.slug!)
  const asset = (file: string) => root + "/static/" + file
  const atHome = slug === "index"
  const toc = outline(data.tree as Root)
  const sample = tagged(note, "样稿")
  const { directories, entries, pages, parentOf, isEntry } = catalogue(allFiles)
  const topics = directories.filter((d) => !d.course)
  const courses = directories.filter((d) => d.course)
  const parents = parentOf(note)
  const incoming = allFiles.filter(
    (f) => f.slug && f.slug !== slug && !tagged(f, "样稿") && f.links?.includes(simplifySlug(slug)),
  )
  const source =
    note.relativePath &&
    (home.preview
      ? asset("markdown/" + encodedPath(note.relativePath) + ".txt")
      : onGitHub(note.relativePath))
  const searchList = pages.map((f) => ({
    title: title(f),
    url: href(f),
    slug: f.slug,
    aliases: aliases(f),
    entry: isEntry(f),
    kind: directories.find((d) => d.note === f)
      ? tagged(f, "课程")
        ? "课程目录"
        : "专题"
      : parentOf(f)
          .map((d) => title(d.note))
          .join(" / "),
  }))
  const art =
    note.frontmatter?.illustration ||
    Object.entries(home.illustrations).find(
      ([name]) => name === title(note) || aliases(note).includes(name),
    )?.[1]
  function Photo({ name, alt }: { name: string; alt: string }) {
    return (
      <picture>
        <source
          media="(prefers-color-scheme: dark)"
          srcSet={asset("azusa/" + name + "-dark.webp")}
        />
        <img class="print" src={asset("azusa/" + name + "-light.webp")} alt={alt} />
      </picture>
    )
  }
  function DirectoryLinks() {
    return (
      <>
        {directories.map((d) => (
          <a key={d.note.slug} href={href(d.note)}>
            {title(d.note)}
          </a>
        ))}
      </>
    )
  }
  const random = entries.some((f) => f.slug !== slug) && (
    <button class="random" data-random>
      随机<span class="random-label">条目</span>
    </button>
  )
  const header = (
    <header class="header">
      <button
        class="ic menu-key"
        aria-controls="main-menu"
        aria-expanded="false"
        aria-label="主菜单"
        data-menu
      >
        <Icon name="menu" size={23} />
      </button>
      <a class="site" href={root + "/"} aria-label={cfg.pageTitle + " 首页"}>
        <img src={asset("icon.png")} width="48" height="48" alt="" />
        <span class="logotype">
          {cfg.pageTitle}
          <small>个人百科全书</small>
        </span>
      </a>
      <button class="ic lens" aria-label="打开搜索">
        <Icon name="search" />
      </button>
      <form class="lookup" role="search">
        <label>
          <Icon name="search" size={17} />
          <input
            type="search"
            aria-label="搜索条目"
            placeholder="搜索条目"
            autocomplete="off"
            aria-controls="matches"
          />
        </label>
        <button class="go" type="submit">
          搜索
        </button>
        <div id="matches" class="matches popup" hidden />
      </form>
      <button class="ic shut-search" aria-label="关闭搜索">
        <Icon name="close" />
      </button>
      <button class="ic glasses" data-show="rail" aria-label="显示外观" aria-controls="appearance">
        <Icon name="glasses" size={22} />
      </button>
      <nav class="headnav" aria-label="站点导航">
        {!atHome && (
          <a class="tofront" href={root + "/"}>
            首页
          </a>
        )}
        {random}
        {atHome && (
          <a class="old" href="/old/">
            旧版 Wiki
          </a>
        )}
        <a href={home.blog.url} title={home.blog.name}>
          博客
        </a>
      </nav>
      <div id="main-menu" class="primary popup" hidden>
        <div class="group-title">导航</div>
        <a href={root + "/"}>首页</a>
        <button data-index>条目索引</button>
        {random}
        <DirectoryLinks />
        <div class="group-title">其他站点</div>
        <a href="/old/">旧版 Wiki</a>
        <a href={home.blog.url}>{home.blog.name}</a>
        <a href={home.repository}>GitHub 仓库</a>
      </div>
    </header>
  )
  function Tabs() {
    return (
      <nav class="tabs" aria-label="页面导航">
        <a href="#top" aria-current="page">
          {atHome ? "首页" : "条目"}
        </a>
        <button data-index>条目索引</button>
        {!atHome && directories.length > 0 && (
          <>
            <button class="more" data-menu aria-controls="categories" aria-expanded="false">
              分类
              <Chevron />
            </button>
            <div class="popup course-list" id="categories" hidden>
              <DirectoryLinks />
            </div>
          </>
        )}
        <a class="read" href={atHome ? "#shelves" : "#article"} aria-current="page">
          阅读
        </a>
        {source && (
          <a class="source-tab" href={source} data-source>
            查看源代码
          </a>
        )}
        <button class="more" data-menu aria-controls="tools" aria-expanded="false">
          工具
          <Chevron />
        </button>
        <div class="popup tools" id="tools" hidden>
          <button data-show="rail" aria-controls="appearance">
            外观
          </button>
          {source && (
            <a href={source} data-source>
              查看源代码
            </a>
          )}
          <button data-history>阅读历史</button>
          {!atHome && (
            <button id="read-mode" aria-pressed="false">
              专注阅读
            </button>
          )}
          <a href={home.repository + "/commits/" + home.branch + "/"}>最近修订</a>
          <a href="/old/">旧版 Wiki</a>
        </div>
      </nav>
    )
  }
  function Lesson({ page }: { page: Note }) {
    const [, number, name] = title(page).match(/^(\d+(?:\.\d+)+)\s+(.+)$/) || []
    return (
      <div class="lesson">
        {number && <span class="chapter">§ {number}</span>}
        <a href={href(page)}>{name || title(page)}</a>
      </div>
    )
  }
  function Homepage() {
    const { name, reading, about } = home.signature
    const others = entries
      .filter((f) => !parentOf(f).length)
      .sort((a, b) => title(a).localeCompare(title(b), "zh-CN"))
    return (
      <main class="azusa-home">
        <Tabs />
        <section class="banner">
          <div class="cat">
            <Photo name="window" alt="白猫枕着笔记本睡在窗边，旁边放着一副蓝色耳机" />
          </div>
          <div class="welcome">
            <h1>{cfg.pageTitle}</h1>
            <a
              class="signature"
              href={about}
              lang="ja"
              title={reading + " · 关于 · " + home.blog.name}
            >
              {name}
            </a>
          </div>
          <div class="tally">
            现有 <button data-index>{entries.length} 篇条目</button>
          </div>
        </section>
        <div id="shelves" class="shelves">
          {(topics.length > 0 || others.length > 0) && (
            <div class="subjects">
              {topics.map(({ note: topic, groups }) => (
                <section key={topic.slug}>
                  <div class="headrow">
                    <h2>{title(topic)}</h2>
                    <a href={href(topic)}>专题总览</a>
                  </div>
                  {groups
                    .filter((g) => g.items.length)
                    .map((group) => (
                      <div class="subjectgroup" key={group.id}>
                        {group.name && <h3>{group.name}</h3>}
                        <ul>
                          {group.items.map(({ note: item, caption, section }) => (
                            <li key={item.slug} class="note">
                              <a href={href(item)}>{displayTitle(item)}</a>
                              {section ? (
                                <a class="caption" href={href(item) + fragment(section)}>
                                  {caption}
                                </a>
                              ) : caption ? (
                                <span class="caption">{caption}</span>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                </section>
              ))}
              {others.length > 0 && (
                <section>
                  <div class="headrow">
                    <h2>{topics.length ? "其他条目" : "条目"}</h2>
                  </div>
                  <ul>
                    {others.map((item) => (
                      <li key={item.slug}>
                        <a href={href(item)}>{title(item)}</a>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </div>
          )}
          {courses.length > 0 && (
            <section class="syllabus">
              <div class="headrow">
                <h2>课程目录</h2>
              </div>
              {courses.map(({ note: course, groups }, i) => {
                const chapters = groups.filter((g) => g.id)
                return (
                  <div class="subject-row" key={course.slug}>
                    <div class="course-name">
                      <a href={href(course)}>{title(course).replace(/I$/, "Ⅰ")}</a>
                      {chapters.length > 0 && (
                        <button
                          aria-expanded="false"
                          data-toggle
                          aria-controls={"course-" + i}
                          aria-label={title(course) + "，" + chapters.length + " 章"}
                        >
                          <span>{chapters.length} 章</span>
                          <Chevron />
                        </button>
                      )}
                    </div>
                    <div class="lessons">
                      {groups.flatMap((group) =>
                        group.items.map((i) => <Lesson key={i.note.slug} page={i.note} />),
                      )}
                    </div>
                    <ul id={"course-" + i} class="chlist" hidden>
                      {groups.map((group) => (
                        <li key={group.id}>
                          {group.id && <a href={href(course) + fragment(group.id)}>{group.name}</a>}
                          {group.items.map((i) => (
                            <Lesson key={i.note.slug} page={i.note} />
                          ))}
                        </li>
                      ))}
                    </ul>
                  </div>
                )
              })}
              {home.materials && (
                <div class="resource-row">
                  <a href={onGitHub(home.materials)}>
                    <Icon name="book" size={17} />
                    教材与课件
                  </a>
                </div>
              )}
            </section>
          )}
        </div>
        <footer class="bottom-strip">
          <span>
            尚未迁入的条目可在 <a href="/old/">旧版 Wiki</a> 查阅。
          </span>
          <a href="#top">回到页首</a>
        </footer>
      </main>
    )
  }
  function Outline() {
    return (
      <nav id="outline" class="contents" aria-label="本页目录">
        <div class="cap">
          目录{" "}
          <button data-hide="toc" aria-label="隐藏目录">
            隐藏
          </button>
        </div>
        <div class="chapters">
          <a href="#top" aria-current="location">
            序言
          </a>
          {toc.map((h, i) => (
            <div key={h.id}>
              <div class="group-label">
                {h.children.length > 0 && (
                  <button
                    class="disclose"
                    data-toggle
                    aria-controls={"subtoc-" + i}
                    aria-expanded="true"
                    aria-label={"展开或折叠" + h.name}
                  >
                    <Chevron />
                  </button>
                )}
                <a href={fragment(h.id)}>{h.name}</a>
              </div>
              {h.children.length > 0 && (
                <div class="subtoc" id={"subtoc-" + i}>
                  {h.children.map((child) => (
                    <a href={fragment(child.id)} key={child.id}>
                      {child.name}
                    </a>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </nav>
    )
  }
  function Illustration() {
    if (art === "tab")
      return (
        <figure class="keyboard">
          <button class="enlarge" data-enlarge aria-label="放大键盘插图">
            <Photo name="tab" alt="蓝色的 Tab 键紧邻 Q 键" />
          </button>
          <figcaption>
            QWERTY 键盘上的 Tab 键
            <button data-enlarge aria-label="放大键盘插图">
              <Icon name="expand" size={15} />
            </button>
          </figcaption>
        </figure>
      )
    if (art === "function")
      return (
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
      )
    return null
  }
  function Reading() {
    return (
      <main class="main-area">
        <div class="heading">
          {toc.length > 0 && (
            <button
              class="ic open-toc"
              data-show="toc"
              aria-label="显示目录"
              aria-controls="outline"
            >
              <Icon name="list" />
            </button>
          )}
          <h1>{title(note)}</h1>
          <button class="related" data-menu aria-controls="incoming" aria-expanded="false">
            <svg
              width="18"
              height="18"
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              aria-hidden="true"
            >
              <path d="M6 5.8l6.8 6.7M5 7.3v5.5M7.5 5h5.3" />
              <circle cx="4.8" cy="4.8" r="2.6" />
              <circle cx="15.2" cy="4.8" r="2.6" />
              <circle cx="4.8" cy="15.2" r="2.6" />
              <circle cx="15.2" cy="15.2" r="2.6" />
            </svg>
            链入页面
            <Chevron />
          </button>
          <div id="incoming" class="related-list popup" hidden>
            {incoming.length ? (
              incoming.map((item) => (
                <a href={href(item)} key={item.slug}>
                  {item.slug === "index" ? "首页" : title(item)}
                </a>
              ))
            ) : (
              <span class="message">暂无链入页面</span>
            )}
          </div>
        </div>
        <Tabs />
        <div class="entry" id="article">
          <div class="origin">
            出自 <a href={root + "/"}>{cfg.pageTitle}</a>
            {sample ? (
              <span>· 本地样稿</span>
            ) : tagged(note, "待核对") ? (
              <span>· 待核对</span>
            ) : null}
            <a class="back" hidden />
          </div>
          <Illustration />
          <Content {...data} />
          {parents.map(({ note: dir, groups }) => {
            const visible = groups.filter((g) => g.items.length)
            if (visible.reduce((n, g) => n + g.items.length, 0) < 2) return null
            return (
              <details class="series" open key={dir.slug}>
                <summary>{title(dir)}</summary>
                {visible.map((g) => (
                  <div key={g.id}>
                    <b>{g.name || title(dir)}</b>
                    <span>
                      {g.items.map(({ note: item }) =>
                        item.slug === slug ? (
                          <strong key={item.slug}>{displayTitle(item)}</strong>
                        ) : (
                          <a key={item.slug} href={href(item)}>
                            {displayTitle(item)}
                          </a>
                        ),
                      )}
                    </span>
                  </div>
                ))}
              </details>
            )
          })}
          {parents.length > 0 && (
            <div class="categories">
              分类
              {parents.map(({ note: dir }) => (
                <span key={dir.slug}>
                  <a href={href(dir)}>{title(dir)}</a>
                </span>
              ))}
            </div>
          )}
        </div>
        <footer class="bottom-strip">
          <a href={root + "/"}>首页</a>
          <a href="#top">回到页首</a>
        </footer>
      </main>
    )
  }

  const missing = slug === "404"
  return (
    <div
      class="book"
      id="top"
      data-notes={JSON.stringify(searchList)}
      data-view={atHome || missing ? "home" : "entry"}
      data-toc={toc.length ? "shown" : "hidden"}
    >
      {header}
      <div class="workspace">
        {atHome ? (
          <Homepage />
        ) : missing ? (
          <main>
            <h1>找不到这一页</h1>
            <a href="/">回到首页</a>
          </main>
        ) : (
          <>
            {toc.length > 0 && <Outline />}
            <Reading />
          </>
        )}
        <Appearance />
      </div>
      <dialog aria-labelledby="dialog-title">
        <div class="dialog-head">
          <h2 id="dialog-title" />
          <button class="ic" aria-label="关闭">
            <Icon name="close" />
          </button>
        </div>
        <div class="dialog-body" />
      </dialog>
      <aside class="peek" hidden />
      <script defer src={asset("book.js")} />
    </div>
  )
}
export const book: PageFrame = { name: "azusa", render }
