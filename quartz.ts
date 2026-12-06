import { HomeNavigation } from "./quartz/components/HomeNavigation"
import { NoteBacklinks } from "./quartz/components/NoteBacklinks"
import { loadQuartzConfig, loadQuartzLayout } from "./quartz/plugins/loader/config-loader"
import { registerCondition } from "./quartz/plugins/loader/conditions"

// 布局条件：只有首页（index）才渲染，配置里用 condition: is-index 引用
registerCondition("is-index", (props) => props.fileData.slug === "index")

const config = await loadQuartzConfig()
export default config
const siteLayout = await loadQuartzLayout()
// Some page types have a separate left toolbar; preserve explicitly empty slots (e.g. 404).
const sidebars = Object.fromEntries(
  Object.entries(siteLayout.byPageType)
    .filter(([, page]) => page?.left?.length)
    .map(([type, page]) => [type, { left: [...page!.left!, HomeNavigation] }]),
)
export const layout = await loadQuartzLayout({
  defaults: {
    left: [...(siteLayout.defaults.left ?? []), HomeNavigation],
  },
  byPageType: {
    ...sidebars,
    ...Object.fromEntries(
      (["content", "folder"] as const).map((type) => {
        const afterBody = siteLayout.byPageType[type]?.afterBody ?? siteLayout.defaults.afterBody ?? []
        return [type, { ...sidebars[type], afterBody: [...afterBody, NoteBacklinks] }]
      }),
    ),
  },
})
