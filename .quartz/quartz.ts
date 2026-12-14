import { frameRegistry } from "./quartz/components/frames"
import { loadQuartzConfig, loadQuartzLayout } from "./quartz/plugins/loader/config-loader"
import { book } from "./Book"

frameRegistry.register(book.name, book, "azusa")
const config = await loadQuartzConfig()
export default config
export const layout = await loadQuartzLayout()
