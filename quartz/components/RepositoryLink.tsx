const owner = "dsyfb437"
const repository = "azusa-wiki-site"
const slug = `${owner}/${repository}`

async function readCounts() {
  try {
    const response = await fetch(`https://api.github.com/repos/${slug}`, {
      signal: AbortSignal.timeout(3000),
    })
    if (!response.ok) return
    const { stargazers_count: stars, forks_count: forks } = await response.json()
    if (Number.isSafeInteger(stars) && Number.isSafeInteger(forks)) return { stars, forks }
  } catch {
    // Offline builds still render a working repository link.
  }
}

const counts = await readCounts()

export function RepositoryLink() {
  return (
    <a
      class="repository-link"
      title={slug}
      href={`https://github.com/${slug}`}
      aria-label={`在 GitHub 查看 ${slug}${counts ? `，${counts.stars} 星标，${counts.forks} 个分支仓库` : ""}`}
    >
      <svg class="repository-mark" viewBox="0 0 32 32" aria-hidden="true">
        <rect
          x="4"
          y="4"
          width="24"
          height="24"
          rx="3"
          transform="rotate(45 16 16)"
          fill="currentColor"
        />
        <g stroke="var(--light)" stroke-width="2" fill="var(--light)">
          <path d="M8 7l14 14m-9-9v12" fill="none" />
          <circle cx="13" cy="12" r="1.7" />
          <circle cx="13" cy="24" r="1.7" />
          <circle cx="22" cy="21" r="1.7" />
        </g>
      </svg>
      <span class="repository-details">
        <span class="repository-name">{repository}</span>
        <span class="repository-stats">
          GitHub
          {counts ? (
            <>
              <span title="Star">
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="m8 1.5 2 4.1 4.5.7-3.2 3.2.7 4.5-4-2.1L4 14l.7-4.5-3.2-3.2 4.5-.7Z" />
                </svg>
                {counts.stars}
              </span>
              <span title="Fork">
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <circle cx="4" cy="3" r="1.6" />
                  <circle cx="12" cy="3" r="1.6" />
                  <circle cx="8" cy="13" r="1.6" />
                  <path d="M4 4.6V6c0 2 4 1.5 4 4v1.4M12 4.6V6c0 2-4 1.5-4 4" />
                </svg>
                {counts.forks}
              </span>
            </>
          ) : null}
        </span>
      </span>
    </a>
  )
}
