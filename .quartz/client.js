// Quartz renders each URL separately. Ordinary article links and hash navigation stay native.
;(() => {
  const book = document.querySelector("#top.book")
  if (!book) return
  const $ = (s) => book.querySelector(s)
  const $$ = (s) => Array.from(book.querySelectorAll(s))
  const el = (tag, text, cls) => {
    const node = document.createElement(tag)
    if (text != null) node.textContent = text
    if (cls) node.className = cls
    return node
  }
  const link = (url, name, cls) => {
    const a = el("a", name, cls)
    a.href = url
    return a
  }
  const get = (key, fallback) => {
    try {
      return JSON.parse(localStorage.getItem("azusa.wiki." + key)) ?? fallback
    } catch {
      return fallback
    }
  }
  const save = (key, value) => {
    try {
      localStorage.setItem("azusa.wiki." + key, JSON.stringify(value))
    } catch {}
  }
  const path = (url) => new URL(url, location.href).pathname.replace(/(\.html|\/)$/, "")
  const notes = JSON.parse(book.dataset.notes)
  const byURL = new Map(notes.map((n) => [path(n.url), n]))
  const here = byURL.get(path(location.href))
  const entries = notes
    .filter((n) => n.entry)
    .sort((a, b) => a.title.localeCompare(b.title, "zh-CN"))
  const pool = entries.filter((n) => n !== here)
  for (const b of $$("[data-random]")) {
    b.hidden = !pool.length
    b.onclick = () => location.assign(pool[Math.floor(Math.random() * pool.length)].url)
  }
  const history = get("history", [])
  if (here && Array.isArray(history)) {
    save("history", [here.slug, ...history.filter((s) => s !== here.slug)].slice(0, 50))
  }
  if (document.referrer && new URL(document.referrer).origin === location.origin) {
    const previous = byURL.get(path(document.referrer))
    const back = $(".origin .back")
    if (back && previous && previous !== here) {
      back.href = document.referrer
      back.textContent = "返回" + previous.label
      back.hidden = false
      back.onclick = (e) => {
        if (
          !location.hash &&
          window.history.length > 1 &&
          !(e.ctrlKey || e.metaKey || e.shiftKey || e.altKey)
        ) {
          e.preventDefault()
          window.history.back()
        }
      }
    }
  }
  const first = $(".entry .markdown-rendered > .el-p:first-child p")
  const breadcrumb = first?.querySelector("a:only-child")
  if (
    breadcrumb &&
    first.textContent.trim() === breadcrumb.textContent.trim() &&
    $$(".categories a").some((a) => a.href === breadcrumb.href)
  ) {
    first.parentElement.classList.add("is-directory")
    const back = $(".origin .back")
    if (back.hidden || path(back.href) !== path(breadcrumb.href))
      $(".origin").append(" · ", breadcrumb.cloneNode(true))
  }

  // Offer wrap points in address cells without changing the copied URL.
  for (const code of $$(".entry td code")) {
    const url = code.textContent.match(/^(https?:\/\/)([^/:\s]+)(:\d+)?(\/\S*)?$/i)
    if (!url || code.childElementCount) continue
    code.replaceChildren(url[1], el("wbr"), url[2])
    for (const part of url.slice(3)) if (part) code.append(el("wbr"), part)
  }

  // The same controls work in sidebars and in the narrow-screen panels.
  const panels = { rail: $(".appearance"), toc: $(".contents") }
  const narrow = { rail: matchMedia("(max-width:914px)"), toc: matchMedia("(max-width:675px)") }
  const theme = matchMedia("(prefers-color-scheme: dark)")
  function setTone() {
    const tone = book.dataset.tone
    const dark = tone === "auto" ? theme.matches : tone === "dark"
    document.documentElement.dataset.tone = tone
    document.documentElement.setAttribute("saved-theme", dark ? "dark" : "light")
    for (const src of $$("picture source")) src.media = dark ? "all" : "not all"
  }
  for (const radio of $$(".appearance input")) {
    const { name, value } = radio
    const apply = () => {
      book.dataset[name] = value
      if (name === "tone") setTone()
    }
    if (get(name, null) === value) radio.checked = true
    if (radio.checked) apply()
    radio.onchange = () => {
      apply()
      save(name, value)
    }
  }
  theme.addEventListener("change", setTone)
  function displayPanel(key, visible, remember = false) {
    if (!panels[key]) return
    const mobile = narrow[key].matches
    if (!mobile && remember) save(key, visible)
    const state = mobile ? (visible ? "popup" : "hidden") : visible ? "shown" : "hidden"
    book.dataset[key] = state
    for (const b of $$('[data-show="' + key + '"]'))
      b.setAttribute("aria-expanded", String(visible))
  }
  function closePanels(except) {
    for (const key in panels)
      if (book.dataset[key] === "popup" && key !== except) displayPanel(key, false)
  }
  for (const key in panels) {
    const reset = () => displayPanel(key, !narrow[key].matches && get(key, true))
    reset()
    narrow[key].addEventListener("change", reset)
  }
  for (const control of $$("[data-show]")) {
    control.onclick = () => {
      const key = control.dataset.show
      const visible = book.dataset[key] !== "popup"
      closePanels(key)
      if (key === "rail" && book.classList.contains("focused")) readMode.click()
      displayPanel(key, visible, true)
      if (visible) panels[key].querySelector(key === "rail" ? "input:checked" : "a").focus()
    }
  }
  for (const b of $$("[data-hide]"))
    b.onclick = () => {
      const key = b.dataset.hide
      displayPanel(key, false, true)
      $(".ic[data-show=" + key + "]")?.focus({ preventScroll: true })
    }
  for (const b of $$("[data-toggle]"))
    b.onclick = () => {
      const list = document.getElementById(b.getAttribute("aria-controls"))
      list.hidden = !list.hidden
      b.setAttribute("aria-expanded", String(!list.hidden))
    }
  const readMode = $("#read-mode")

  let menu
  const controlled = (b) => document.getElementById(b.getAttribute("aria-controls"))
  function closeMenu(restore = false) {
    if (!menu) return
    controlled(menu).hidden = true
    menu.setAttribute("aria-expanded", "false")
    if (restore) menu.focus()
    menu = null
  }
  // Keep a single set of page actions when switching between inline and dropdown layouts.
  const toolsToggle = $('button[aria-controls="tools"]')
  const compact = matchMedia("(max-width: 572px)")
  function layoutTools() {
    if (!toolsToggle) return
    const tools = controlled(toolsToggle)
    const collapsed = compact.matches && !book.classList.contains("focused")
    const focusToggle = collapsed && tools.contains(document.activeElement)
    const focusAction = !collapsed && document.activeElement === toolsToggle
    if (menu === toolsToggle) closeMenu()
    toolsToggle.hidden = !collapsed
    tools.classList.toggle("popup", collapsed)
    tools.hidden = collapsed
    if (focusToggle) toolsToggle.focus({ preventScroll: true })
    if (focusAction) tools.querySelector("a,button")?.focus({ preventScroll: true })
  }
  if (readMode) {
    readMode.onclick = () => {
      const on = book.classList.toggle("focused")
      readMode.setAttribute("aria-pressed", String(on))
      readMode.textContent = on ? "退出专注阅读" : "专注阅读"
      closePanels()
      layoutTools()
      const target = !on && toolsToggle && !toolsToggle.hidden ? toolsToggle : readMode
      target.focus({ preventScroll: true })
    }
    layoutTools()
    compact.addEventListener("change", layoutTools)
  }
  for (const b of $$("[data-menu]"))
    b.onclick = () => {
      const open = menu !== b
      closeMenu()
      if (!open) return
      menu = b
      b.setAttribute("aria-expanded", "true")
      controlled(b).hidden = false
    }
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-menu]")) closeMenu()
    if (!e.target.closest(".lookup,.lens")) closeSearch()
    if (!e.target.closest(".appearance,.contents,[data-show]") || e.target.closest(".chapters a"))
      closePanels()
    if (!e.target.closest(".peek")) hidePreview()
  })
  document.addEventListener("focusin", (e) => {
    if (menu && !controlled(menu).contains(e.target) && menu !== e.target) closeMenu()
    if (!e.target.closest(".lookup,.lens,.shut-search")) matches.hidden = true
  })

  const dialog = $("dialog")
  const body = $(".dialog-body")
  function open(title, kind) {
    closeMenu()
    closePanels()
    hidePreview()
    body.replaceChildren()
    $("#dialog-title").textContent = title
    dialog.dataset.kind = kind
    dialog.showModal()
    dialog.scrollTop = 0
  }
  $(".dialog-head button").onclick = () => dialog.close()
  dialog.onclick = (e) => {
    if (e.target === dialog) dialog.close()
  }
  const showList = (label, items) => {
    open(label, "list")
    if (!items.length) body.append(el("p", "暂无记录"))
    for (const n of items) {
      const a = link(n.url, n.title)
      if (n.kind) a.append(el("small", n.kind))
      body.append(a)
    }
  }
  for (const b of $$("[data-index]")) b.onclick = () => showList("条目索引", entries)
  $("[data-history]").onclick = () => {
    const recent = get("history", [])
    showList(
      "阅读历史",
      Array.isArray(recent)
        ? recent.map((slug) => notes.find((n) => n.slug === slug)).filter(Boolean)
        : [],
    )
  }
  for (const b of $$("[data-enlarge]"))
    b.onclick = () => {
      const photo = $(".keyboard picture").cloneNode(true)
      open($(".keyboard figcaption").textContent, "image")
      body.append(photo)
    }
  for (const a of $$("[data-source]")) {
    if (a.origin !== location.origin) continue
    a.onclick = async (e) => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      open("查看源代码", "source")
      const pre = el("pre", "正在读取…")
      body.append(pre)
      try {
        const r = await fetch(a.href)
        if (!r.ok) throw Error()
        pre.textContent = await r.text()
      } catch {
        pre.textContent = "无法读取本地 Markdown。"
      }
    }
  }

  const jumps = $$(".chapters a")
    .map((a) => [a, document.getElementById(decodeURIComponent(a.hash.slice(1)))])
    .filter(([, target]) => target)
  if (jumps.length) {
    let active = jumps[0][0]
    function mark() {
      const atEnd =
        scrollY > 0 && innerHeight + scrollY >= document.documentElement.scrollHeight - 2
      const [next] = atEnd
        ? jumps.find(([a, h]) => a.hash === location.hash && h.getBoundingClientRect().top >= 0) ||
          jumps.at(-1)
        : jumps.findLast(([, h]) => h.getBoundingClientRect().top <= 76) || jumps[0]
      if (active === next) return
      active.removeAttribute("aria-current")
      active = next
      active.setAttribute("aria-current", "location")
      const panel = panels.toc
      if (!active.offsetHeight || !panel.offsetHeight) return
      const rect = active.getBoundingClientRect(),
        bounds = panel.getBoundingClientRect()
      if (rect.bottom > bounds.bottom || rect.top < bounds.top)
        panel.scrollTop += rect.top - bounds.top - 40
    }
    mark()
    addEventListener("scroll", mark, { passive: true })
    addEventListener("hashchange", mark)
    addEventListener("resize", mark)
  }

  const input = $(".lookup input")
  const matches = $("#matches")
  const normalize = (value) => value.normalize("NFKC").toLowerCase().replaceAll(/\s/g, "")
  const query = () => normalize(input.value).replace(/^§(?=\d)/, "")
  const archiveUrl = book.dataset.archive
  const oldName = book.dataset.archiveName
  const currentHits = el("div")
  const oldHits = el("div", null, "archive-hits")
  matches.append(currentHits, oldHits)
  let full = {},
    archiveRequest,
    archiveTimer
  function closeSearch() {
    clearTimeout(archiveTimer)
    matches.hidden = true
    $(".header").classList.remove("searching")
  }
  function showSearch() {
    $(".header").classList.add("searching")
    input.focus()
    search()
  }
  const score = (s, q) => (s === q ? 6 : s.startsWith(q) ? 5 : s.includes(q) ? 4 : 0)
  function currentResults(q) {
    const results = []
    for (const n of notes) {
      const rank = !q ? 1 : Math.max(...[n.title, ...n.aliases].map((s) => score(normalize(s), q)))
      if (rank) {
        results.push({ ...n, rank })
        continue
      }
      const { content = "", sections = [] } = full[n.slug] || {}
      const before = results.length
      let chapter = ""
      for (const section of sections) {
        if (!section.pending) chapter = section.name
        const name = normalize(section.name)
        if (!name.includes(q)) continue
        results.push({
          ...n,
          title: section.name,
          desc: section.pending && chapter ? n.title + " · " + chapter : n.title,
          kind: section.pending ? "待写" : n.kind,
          url: n.url + "#" + encodeURIComponent(section.id),
          rank: name === q || section.name.startsWith(q + " ") ? 3 : 2,
        })
      }
      if (results.length !== before) continue
      // Resolve the matching line against the original text offsets, even for queries
      // with inconsistent spacing, full-width characters or alternate capitalization.
      let offset = 0
      for (const line of content.split("\n")) {
        if (normalize(line).includes(q)) {
          const section = sections.findLast((s) => s.start <= offset)
          const pos = Math.max(0, line.toLowerCase().indexOf(input.value.trim().toLowerCase()) - 10)
          const snippet = (pos ? "…" : "") + line.slice(pos, pos + 68)
          results.push({
            ...n,
            url: n.url + (section ? "#" + encodeURIComponent(section.id) : ""),
            desc: section ? section.name + " · " + snippet : snippet,
            rank: 1,
          })
          break
        }
        offset += line.length + 1
      }
    }
    return results.sort((a, b) => b.rank - a.rank || Number(b.entry) - Number(a.entry))
  }
  function renderHits(container, items, limit, title) {
    for (const n of items.slice(0, limit)) {
      const a = link(n.url, null, "hit")
      const label = el("span", n.title, "label")
      if (n.desc) label.append(el("span", n.desc, "desc"))
      a.append(label)
      if (n.kind) a.append(el("span", n.kind, "kind"))
      container.append(a)
    }
    if (items.length > limit) {
      const all = el("button", "查看全部 " + items.length + " 项结果")
      all.type = "button"
      all.onclick = () => {
        closeSearch()
        showList(title, items)
      }
      container.append(all)
    }
  }
  // The archived snapshot stays independent of the live catalogue, history and random pool.
  // Only fetch it on a real query. Keep the primary results and their keyboard focus intact.
  function loadArchive() {
    return (archiveRequest ??= fetch(archiveUrl + "static/contentIndex.json")
      .then((response) => {
        if (!response.ok) throw Error()
        return response.json()
      })
      .then((index) =>
        Object.entries(index)
          .filter(([slug]) => slug.startsWith("notes/"))
          .map(([slug, page]) => ({
            title: page.title,
            key: normalize(page.title),
            text: normalize(page.content || ""),
            url: archiveUrl + slug.split("/").map(encodeURIComponent).join("/"),
          })),
      )
      .catch(() => {
        archiveRequest = null
        return null
      }))
  }
  async function searchArchive(q) {
    const archive = await loadArchive()
    if (matches.hidden || query() !== q) return
    oldHits.replaceChildren()
    if (!archive) {
      oldHits.append(link(archiveUrl, "暂时无法检索，前往" + oldName, "fallback"))
      return
    }
    const items = []
    for (const n of archive) {
      const rank = score(n.key, q) || (n.text.includes(q) ? 1 : 0)
      if (rank) items.push({ title: n.title, url: n.url, rank })
    }
    if (!items.length) {
      if (!currentHits.querySelector("a"))
        currentHits.querySelector(".emptyhit").textContent = "没有匹配的条目"
      return
    }
    items.sort((a, b) => b.rank - a.rank)
    oldHits.append(el("div", oldName, "group-title"))
    renderHits(oldHits, items, 3, oldName + " · 搜索结果")
  }
  function renderCurrent(q) {
    currentHits.replaceChildren()
    const results = currentResults(q)
    renderHits(currentHits, results, q ? 6 : 10, "搜索结果")
    if (!results.length)
      currentHits.append(el("div", archiveUrl ? "新版暂无匹配条目" : "没有匹配的条目", "emptyhit"))
  }
  function search() {
    const q = query()
    clearTimeout(archiveTimer)
    renderCurrent(q)
    oldHits.replaceChildren()
    matches.hidden = false
    matches.scrollTop = 0
    if (archiveUrl && q) {
      if (archiveRequest) searchArchive(q)
      else
        archiveTimer = setTimeout(() => {
          oldHits.append(el("div", "正在检索" + oldName + "…", "emptyhit"))
          searchArchive(q)
        }, 220)
    }
  }
  const indexReady =
    typeof fetchData !== "undefined" &&
    fetchData.then((index) => {
      full = index || {}
      if (!matches.hidden && !currentHits.contains(document.activeElement)) renderCurrent(query())
    })
  $(".lens").onclick = showSearch
  $(".shut-search").onclick = closeSearch
  matches.addEventListener("click", (e) => {
    if (e.target.closest("a")) closeSearch()
  })
  input.onfocus = input.oninput = input.onclick = search
  $(".lookup").onsubmit = async (e) => {
    e.preventDefault()
    const q = query()
    if (!q) return showSearch()
    if (matches.hidden) search()
    await indexReady
    if (matches.hidden || query() !== q) return
    if (!currentHits.querySelector("a") && archiveUrl) {
      clearTimeout(archiveTimer)
      await searchArchive(q)
    }
    if (!matches.hidden && query() === q) matches.querySelector("a.hit")?.click()
  }
  document.addEventListener("keydown", (e) => {
    if (e.isComposing || e.altKey || e.metaKey || e.ctrlKey || dialog.open) return
    if (e.key === "Escape") {
      if (!$(".peek").hidden) {
        hidePreview()
        return
      }
      if (menu) {
        closeMenu(true)
        return
      }
      if (!matches.hidden || $(".header").classList.contains("searching")) {
        input.blur()
        closeSearch()
        return
      }
      if (book.classList.contains("focused")) readMode.click()
      closePanels()
    }
    if (e.key === "/" && !e.target.matches("input,textarea,[contenteditable]")) {
      e.preventDefault()
      if (book.classList.contains("focused")) readMode.click()
      showSearch()
    }
    if (e.target.closest(".lookup") && ["ArrowDown", "ArrowUp"].includes(e.key)) {
      e.preventDefault()
      if (matches.hidden) search()
      const list = [input, ...matches.querySelectorAll("a,button")]
      const next = list.indexOf(e.target) + (e.key === "ArrowUp" ? -1 : 1)
      list[(next + list.length) % list.length].focus()
    }
  })

  // Previews use the actual lead paragraph from the destination, never example data.
  const peek = $(".peek")
  let timer, anchor
  const summaries = new Map()
  function hidePreview() {
    clearTimeout(timer)
    peek.hidden = true
    anchor = null
  }
  function delayHide() {
    clearTimeout(timer)
    timer = setTimeout(hidePreview, 200)
  }
  async function excerpts(a) {
    const response = await fetch(a.href)
    if (!response.ok) return new Map()
    const doc = new DOMParser().parseFromString(await response.text(), "text/html")
    const snippets = new Map()
    let section = ""
    for (const node of doc.querySelectorAll(".markdown-rendered :is(h2,h3,h4,.el-p p)")) {
      if (node.tagName !== "P") {
        section = node.id
        continue
      }
      const s = node.textContent.trim()
      if (!s || s === node.querySelector("a:only-child")?.textContent.trim()) continue
      if (!snippets.has("")) snippets.set("", s)
      if (section && !snippets.has(section)) snippets.set(section, s)
    }
    return snippets
  }
  async function preview(a) {
    const samePage = path(a.href) === path(location.href) && a.hash
    const target = samePage && document.getElementById(decodeURIComponent(a.hash.slice(1)))
    const page = byURL.get(path(a.href))
    let caption, copy, action
    if (target && a.closest("sup")) {
      caption = "参考资料 " + a.textContent
      copy = target.textContent.trim().replace(/^[\^↑]\s*/, "")
      action = "查看引文"
    } else if (target && target.matches("h2,h3,h4")) {
      caption = target.textContent.trim()
      copy = target.parentElement.nextElementSibling?.querySelector("p")?.textContent
      action = "跳至本节"
    } else if (!samePage && page) {
      const key = page.slug
      if (!summaries.has(key))
        summaries.set(
          key,
          excerpts(a).catch(() => new Map()),
        )
      caption = page.title
      const snippets = await summaries.get(key)
      copy = snippets.get(decodeURIComponent(a.hash.slice(1))) || snippets.get("")
      action = a.hash ? "阅读本节" : "阅读全文"
    }
    if (!copy || anchor !== a) return
    const panel = el("div", null, "peek-body")
    const header = el("div", caption, "peek-head")
    const close = el("button", "×", "ic")
    close.setAttribute("aria-label", "关闭预览")
    close.onclick = hidePreview
    header.append(close)
    const foot = el("div", null, "peek-go")
    foot.append(el("span", samePage ? "本页" : page.kind), link(a.href, action))
    panel.append(header, el("p", copy.length > 112 ? copy.slice(0, 112) + "…" : copy), foot)
    peek.replaceChildren(panel)
    peek.hidden = false
    const r = a.getBoundingClientRect(),
      box = book.getBoundingClientRect()
    const x = r.left + r.width / 2
    const left = Math.max(
      10 - box.left,
      Math.min(x - box.left - 65, innerWidth - box.left - peek.offsetWidth - 14),
    )
    const over = innerHeight - r.bottom < peek.offsetHeight + 22 && r.top > peek.offsetHeight + 18
    peek.classList.toggle("over", over)
    peek.style.left = left + "px"
    peek.style.top = (over ? r.top - peek.offsetHeight - 12 : r.bottom + 12) - box.top + "px"
    peek.style.setProperty(
      "--px",
      Math.max(14, Math.min(peek.offsetWidth - 26, x - box.left - left - 6)) + "px",
    )
  }
  for (const a of $$(".shelves a, .entry article a:not([role]), .series a")) {
    if (a.origin !== location.origin || a.closest(".backref")) continue
    function schedule(e) {
      if (e.pointerType === "touch" || (e.type === "focus" && !a.matches(":focus-visible"))) return
      hidePreview()
      anchor = a
      timer = setTimeout(() => preview(a), 380)
    }
    a.onpointerenter = a.onfocus = schedule
    a.onpointerleave = a.onblur = delayHide
  }
  for (const event of ["pointerenter", "focusin"])
    peek.addEventListener(event, () => clearTimeout(timer))
  for (const event of ["pointerleave", "focusout"]) peek.addEventListener(event, delayHide)
  addEventListener("resize", hidePreview)
  addEventListener("scroll", hidePreview, { passive: true })
  const plot = $(".function-plot")
  plot?.querySelector("button").addEventListener("click", (e) => {
    const restricted = plot.classList.toggle("positive")
    const b = e.currentTarget
    b.setAttribute("aria-pressed", String(restricted))
    b.textContent = restricted ? "恢复整个实轴" : "把定义域限制为 x ≥ 0"
    plot.querySelector("figcaption").textContent = restricted
      ? "只剩下 2 这一个原像。"
      : "2 和 −2 的平方都是 4。"
  })

  const specimen = $(".specimen")
  if (specimen) {
    const chart = $(".chart")
    const steps = $$(".spaces [data-step]")
    function draw(step) {
      chart.replaceChildren()
      for (let col = 0; col < 12; col++)
        chart.append(el("span", col, "tick" + (col % step === 0 ? " major" : "")))
      const positions = []
      for (const prefix of ["a", "abc", "abcd"]) {
        const dest = (Math.floor(prefix.length / step) + 1) * step
        positions.push(dest)
        for (const letter of prefix) chart.append(el("span", letter, "letter"))
        const gap = el("span", "", "gap")
        gap.style.gridColumn = "span " + (dest - prefix.length)
        chart.append(gap, el("span", "x", "letter result"))
        const rest = el("span")
        rest.style.gridColumn = "span " + (11 - dest)
        chart.append(rest)
      }
      for (const b of steps) b.setAttribute("aria-pressed", String(+b.dataset.step === step))
      $(".readout").textContent = "x 所在列　" + positions.join("、")
      chart.setAttribute(
        "aria-label",
        "间距 " + step + " 格，三行 x 分别在第 " + positions.join("、") + " 列",
      )
      $(".explain").replaceChildren(
        "当制表位间距为 " + step + " 格时，",
        el("code", "a"),
        " 后要前进 " + (step - 1) + " 格，",
        el("code", "abc"),
        " 后只需前进 " + (step - 3) + " 格。",
      )
    }
    for (const b of steps) b.onclick = () => draw(+b.dataset.step)
    draw(4)
  }
  const accept = $(".accept")
  if (accept) {
    accept.onclick = () => {
      const done = $(".sentence").classList.toggle("filled")
      accept.textContent = done ? "重试" : "Tab ⇥"
      accept.setAttribute("aria-label", done ? "重试" : "接受补全示例")
    }
    accept.onkeydown = (e) => {
      if (e.key === "Tab" && !e.shiftKey && !$(".sentence").classList.contains("filled")) {
        e.preventDefault()
        accept.click()
      }
    }
  }
})()
