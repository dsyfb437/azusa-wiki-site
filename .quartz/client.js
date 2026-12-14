// The custom frame is rendered by Quartz. Links remain usable with JavaScript off.
;(() => {
  const book = document.querySelector(".book")
  if (!book) return
  const notes = JSON.parse(book.dataset.notes)
  const pool = notes.filter((n) => n.entry && n.slug !== document.body.dataset.slug)
  const random = book.querySelector("#random-page")
  if (random && !pool.length) random.hidden = true
  random?.addEventListener("click", () => {
    if (pool.length) location.assign(pool[Math.floor(Math.random() * pool.length)].url)
  })

  const box = book.querySelector(".book-search")
  const input = box.querySelector("input")
  const results = box.querySelector("#matches")
  let full = {}
  const normalize = (value) => value.normalize("NFKC").toLowerCase().replaceAll(/\s/g, "")
  function show() {
    const q = normalize(input.value)
    results.replaceChildren()
    const ranked = notes
      .map((n) => {
        const names = [n.title, ...n.aliases].map(normalize)
        const rank = !q
          ? 1
          : names.includes(q)
            ? 4
            : names.some((t) => t.includes(q))
              ? 3
              : normalize(full[n.slug]?.content || "").includes(q)
                ? 2
                : 0
        return { n, rank }
      })
      .filter((x) => x.rank)
      .sort((a, b) => b.rank - a.rank)
      .slice(0, 10)
    for (const { n } of ranked) {
      const a = document.createElement("a")
      a.href = n.url
      a.textContent = n.title
      results.append(a)
    }
    if (!ranked.length) results.textContent = "没有匹配的条目"
    results.hidden = false
  }
  if (typeof fetchData !== "undefined")
    fetchData.then((index) => {
      full = index
      if (!results.hidden) show()
    })
  input.addEventListener("focus", show)
  input.addEventListener("input", show)
  input.addEventListener("click", show)
  box.addEventListener("focusout", (e) => {
    if (!box.contains(e.relatedTarget)) results.hidden = true
  })
  document.addEventListener("keydown", (e) => {
    if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return
    if (e.key === "/" && !e.target.matches("input, textarea, [contenteditable]")) {
      e.preventDefault()
      input.focus()
    }
    if (!box.contains(e.target)) return
    if (e.key === "Escape") {
      input.focus()
      input.blur()
      results.hidden = true
    }
    if (e.key === "Enter" && e.target === input && !results.hidden)
      results.querySelector("a")?.click()
    if (["ArrowUp", "ArrowDown"].includes(e.key)) {
      e.preventDefault()
      const links = [input, ...results.querySelectorAll("a")]
      links[
        (links.indexOf(e.target) + (e.key === "ArrowUp" ? -1 : 1) + links.length) % links.length
      ].focus()
    }
  })
  const page = book.querySelector(".reading-page")
  if (!page) return
  const outline = page.querySelector(".outline details")
  if (outline) {
    const media = matchMedia("(max-width: 800px)")
    const resize = () => {
      outline.open = !media.matches
    }
    resize()
    media.addEventListener("change", resize)
    const links = Array.from(outline.querySelectorAll("a"))
    const pairs = links
      .map((a) => [a, document.getElementById(decodeURIComponent(a.hash.slice(1)))])
      .filter((p) => p[1])
    let active
    const mark = () => {
      const selected =
        pairs.filter((p) => p[1].getBoundingClientRect().top < 100).at(-1)?.[0] || links[0]
      if (active === selected) return
      active?.removeAttribute("aria-current")
      active = selected
      active?.setAttribute("aria-current", "location")
    }
    mark()
    addEventListener("scroll", mark, { passive: true })
    outline.addEventListener("click", (e) => {
      if (media.matches && e.target.closest("a")) outline.open = false
    })
  }
  const sizeButtons = page.querySelectorAll("[data-size]")
  const min = -2, max = 6
  let offset = 0
  for (const button of sizeButtons) {
    button.addEventListener("click", () => {
      offset = Math.max(min, Math.min(max, offset + 2 * Number(button.dataset.size)))
      page.style.setProperty("--step", offset + "px")
      for (const control of sizeButtons) {
        control.disabled = Number(control.dataset.size) < 0 ? offset === min : offset === max
      }
    })
  }
  const mode = page.querySelector("#read-mode")
  mode.addEventListener("click", () => {
    const on = page.classList.toggle("focused")
    mode.setAttribute("aria-pressed", String(on))
    mode.textContent = on ? "退出阅读" : "阅读"
  })
  const plot = page.querySelector(".function-plot")
  plot?.querySelector("button").addEventListener("click", (e) => {
    const restricted = plot.classList.toggle("positive")
    const b = e.currentTarget
    b.setAttribute("aria-pressed", String(restricted))
    b.textContent = restricted ? "恢复整个实轴" : "把定义域限制为 x ≥ 0"
    plot.querySelector("figcaption").textContent = restricted
      ? "只剩下 2 这一个原像。"
      : "2 和 −2 的平方都是 4。"
  })
  for (const b of page.querySelectorAll("[data-width]"))
    b.addEventListener("click", () => {
      page.querySelector(".tab-example code").style.tabSize = b.dataset.width
      page
        .querySelectorAll("[data-width]")
        .forEach((s) => s.setAttribute("aria-pressed", String(s === b)))
    })
  page.querySelector(".completion button")?.addEventListener("click", (e) => {
    const b = e.currentTarget
    const done = b.parentNode.classList.toggle("accepted")
    b.textContent = done ? "重试" : "Tab ⇥"
    b.setAttribute("aria-label", done ? "重试" : "接受补全")
    b.setAttribute("aria-pressed", String(done))
  })
})()
