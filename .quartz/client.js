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
      back.textContent = "返回" + previous.title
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
    $(".origin").append(" · ", breadcrumb.cloneNode(true))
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
  if (readMode)
    readMode.onclick = () => {
      const on = book.classList.toggle("focused")
      readMode.setAttribute("aria-pressed", String(on))
      readMode.textContent = on ? "退出专注阅读" : "专注阅读"
    }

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
  if (toolsToggle) {
    const tools = controlled(toolsToggle)
    const compact = matchMedia("(max-width: 572px)")
    const layoutTools = () => {
      const focusToggle = compact.matches && tools.contains(document.activeElement)
      const focusAction = !compact.matches && document.activeElement === toolsToggle
      if (menu === toolsToggle) closeMenu()
      toolsToggle.hidden = !compact.matches
      tools.classList.toggle("popup", compact.matches)
      tools.hidden = compact.matches
      if (focusToggle) toolsToggle.focus({ preventScroll: true })
      if (focusAction) tools.querySelector("a,button")?.focus({ preventScroll: true })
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
  let full = {}
  function closeSearch() {
    matches.hidden = true
    $(".header").classList.remove("searching")
  }
  function showSearch() {
    $(".header").classList.add("searching")
    input.focus()
    search()
  }
  function search() {
    const q = normalize(input.value)
    matches.replaceChildren()
    const results = notes
      .map((n) => {
        const names = [n.title, ...n.aliases].map(normalize)
        const rank = !q
          ? 1
          : names.includes(q)
            ? 5
            : names.some((t) => t.startsWith(q))
              ? 4
              : names.some((t) => t.includes(q))
                ? 3
                : normalize(full[n.slug]?.content || "").includes(q)
                  ? 2
                  : 0
        return { n, rank }
      })
      .filter((r) => r.rank)
      .sort((a, b) => b.rank - a.rank || Number(b.n.entry) - Number(a.n.entry))
    for (const { n, rank } of results.slice(0, 10)) {
      const a = link(n.url, null, "hit")
      const label = el("span", n.title, "label")
      if (rank === 2) {
        const content = full[n.slug].content
        const pos = Math.max(
          0,
          content.toLowerCase().indexOf(input.value.trim().toLowerCase()) - 10,
        )
        label.append(el("span", (pos ? "…" : "") + content.slice(pos, pos + 60), "desc"))
      }
      a.append(label, el("span", n.kind, "kind"))
      matches.append(a)
    }
    if (!results.length) matches.append(el("div", "没有匹配的条目", "emptyhit"))
    if (results.length > 10) {
      const all = el("button", "查看全部 " + results.length + " 项结果")
      all.type = "button"
      all.onclick = () => {
        closeSearch()
        showList(
          "搜索结果",
          results.map((r) => r.n),
        )
      }
      matches.append(all)
    }
    matches.hidden = false
  }
  if (typeof fetchData !== "undefined")
    fetchData.then((index) => {
      full = index || {}
      if (!matches.hidden) search()
    })
  $(".lens").onclick = showSearch
  $(".shut-search").onclick = closeSearch
  input.onfocus = input.oninput = input.onclick = search
  $(".lookup").onsubmit = (e) => {
    e.preventDefault()
    if (!input.value.trim()) {
      showSearch()
      return
    }
    if (matches.hidden) search()
    matches.querySelector("a")?.click()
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
