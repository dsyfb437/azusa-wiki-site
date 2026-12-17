;(() => {
  const image = document.querySelector('.illustration img[src$="/square.svg"]')
  if (!image) return
  const full = image.src
  const plot = image.closest("figure")
  const caption = plot.querySelector("figcaption")
  const original = image.alt
  const button = document.createElement("button")
  button.type = "button"
  button.className = "domain"
  button.setAttribute("aria-pressed", "false")
  button.textContent = "把定义域限制为 x ≥ 0"
  plot.classList.add("function-plot")
  caption.setAttribute("aria-live", "polite")
  plot.append(button)
  button.addEventListener("click", () => {
    const restricted = button.getAttribute("aria-pressed") !== "true"
    image.src = full + (restricted ? "#positive" : "")
    image.alt = restricted ? "只剩下 2 这一个原像。" : original
    plot.querySelector(".enlarge").setAttribute("aria-label", "放大插图 · " + image.alt)
    caption.firstChild.textContent = image.alt
    button.setAttribute("aria-pressed", String(restricted))
    button.textContent = restricted ? "恢复整个实轴" : "把定义域限制为 x ≥ 0"
  })
})()
