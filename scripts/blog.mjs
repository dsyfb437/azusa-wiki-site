import { readFile, readdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

// Only link to a local companion if its homepage declares the expected canonical URL.
export async function linkBlogPreview(out) {
  const remote = "https://azusaaa.com/"
  const local = "http://127.0.0.1:4322/"
  try {
    const response = await fetch(local, { redirect: "error", signal: AbortSignal.timeout(1200) })
    if (!response.ok || !(await response.text()).includes(`rel="canonical" href="${remote}"`))
      return
  } catch {
    return
  }
  for (const name of await readdir(out, { recursive: true })) {
    if (!name.endsWith(".html")) continue
    const file = join(out, name)
    const html = await readFile(file, "utf8")
    const linked = html.replaceAll(`href="${remote}`, `href="${local}`)
    if (linked !== html) await writeFile(file, linked)
  }
}
