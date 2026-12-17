;(() => {
  const book = document.querySelector("#top.book")
  if (!book || !book.querySelector(".specimen")) return
  const $ = (s) => book.querySelector(s)
  const $$ = (s) => Array.from(book.querySelectorAll(s))
  const el = (tag, text, cls) => {
    const node = document.createElement(tag)
    if (text != null) node.textContent = text
    if (cls) node.className = cls
    return node
  }
  const image = $(".illustration img")
  if (image?.src.endsWith("/tab-light.webp")) {
    const light = image.src
    const dark = new URL("tab-dark.webp",document.currentScript.src).href
    const media = matchMedia("(prefers-color-scheme: dark)")
    const switchImage = () => {
      const tone = book.dataset.tone
      image.src = (tone === "dark" || (tone === "auto" && media.matches)) ? dark : light
    }
    media.addEventListener("change", switchImage)
    new MutationObserver(switchImage).observe(book, { attributes: true, attributeFilter: ["data-tone"] })
    switchImage()
  }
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
