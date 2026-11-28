import fs from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';

const settings = JSON.parse(await fs.readFile('.openai/vault-local.json', 'utf8'));
const root = path.resolve(settings.path);
const output = path.resolve('content');
const exists = async (p) => fs.access(p).then(() => true, () => false);
async function walk(dir, accept, skip = new Set()) {
  const all = [];
  if (!await exists(dir)) return all;
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) all.push(...await walk(full, accept, skip));
    else if (entry.isFile() && accept(full)) all.push(full);
  }
  return all;
}
const isNote = (p) => p.toLowerCase().endsWith('.md');
const candidates = [path.join(root, 'index.md'), ...await walk(path.join(root, 'Notes'), isNote)];
const pages = new Map();
for (const file of candidates) {
  const content = await fs.readFile(file, 'utf8');
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (match && YAML.parse(match[1])?.publish === false) throw Error('Move private draft to Inbox or Sources: ' + file);
  pages.set(file, content);
}

const assets = new Set(await walk(path.join(root, 'Assets'), () => true));
for (const file of assets) {
  if (isNote(file)) throw Error('Put Markdown pages in Notes: ' + file);
  if ((await fs.stat(file)).size > 20 * 1024 * 1024) throw Error('Attachment exceeds 20 MiB: ' + file);
}
const privateFolders = ['Sources', 'Inbox', 'Templates', 'Archive'];
const privateNames = new Set(['Home', '使用说明', 'CLAUDE', 'README']);
for (const dir of privateFolders) {
  for (const file of await walk(path.join(root, dir), isNote, new Set(['原件']))) privateNames.add(path.basename(file, path.extname(file)));
}
for (const file of pages.keys()) privateNames.delete(path.basename(file, path.extname(file)));
const unfinished = [];
const rewritten = new Map();
const localLinks = [];
const bareLocalPaths = [];
const isLocalPath = (href) => /^(?:file:\/\/|~\/|\/|[A-Za-z]:[\\/])/.test(href);
for (const [file, content] of pages) {
  let text = content.replace(/!?\[\[([^\]\n]+)\]\]/g, (original, inside) => {
    const [target, label] = inside.split('|');
    const name = target.split('#')[0].replace(/\.md$/i, '');
    const relative = path.relative(root, path.resolve(path.dirname(file), name));
    const first = (name.includes('/') && !name.startsWith('.') ? name : relative).split(/[\\/]/)[0];
    if (privateFolders.includes(first) || (!name.includes('/') && privateNames.has(name))) {
      return label || path.basename(name);
    }
    return original;
  });
  for (const match of content.matchAll(/(!?)\[([^\]\n]*)\]\(([^)\n]+)\)/g)) {
    let href = match[3].trim();
    if (/^(?:https?:|mailto:|#)/i.test(href)) continue;
    if (isLocalPath(href)) {
      // 本机路径不进站点：链接降级成纯文本，记一条警告，不拦发布
      localLinks.push({ page: path.relative(root, file), href });
      text = text.split(match[0]).join(match[2]);
      continue;
    }
    href = decodeURIComponent(href.split('#')[0]);
    if (!href) continue;
    const target = path.resolve(path.dirname(file), href);
    if (!target.startsWith(root + path.sep)) throw Error('Link outside vault: ' + href);
    const relative = path.relative(root, target);
    if (privateFolders.includes(relative.split(path.sep)[0])) {
      text = text.split(match[0]).join(match[2]);
      continue;
    }
    if (target.endsWith('.md')) {
      if (pages.has(target)) continue;
      const rel = path.relative(root, target);
      const kept = /^Notes[\\/]/.test(rel);
      unfinished.push({ from: path.relative(root, file), to: rel, kept });
      if (!kept) text = text.split(match[0]).join(match[2]);
    } else {
      if (!target.startsWith(path.join(root, 'Assets') + path.sep)) throw Error('Attachment outside Assets: ' + href);
      if (!await exists(target)) throw Error('Missing attachment: ' + href);
      if ((await fs.stat(target)).size > 20 * 1024 * 1024) throw Error('Attachment exceeds 20 MiB: ' + href);
      if (!assets.has(target)) throw Error('Unavailable public attachment: ' + href);
    }
  }
  const bare = text.match(/(?:file:\/\/|\/home\/dsyfb437)[^\s)\]]*/g);
  if (bare) bareLocalPaths.push({ page: path.relative(root, file), samples: bare.slice(0, 3) });
  rewritten.set(file, text);
}
if (output !== path.resolve(process.cwd(), 'content')) throw Error('Unexpected staging directory.');
const temp = path.resolve('.sites-runtime/public-content-next');
await fs.rm(temp, { recursive: true, force: true });
await fs.mkdir(temp, { recursive: true });
for (const [file, text] of rewritten) {
  const target = path.join(temp, path.relative(root, file));
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, text);
}
for (const file of assets) {
  const target = path.join(temp, path.relative(root, file));
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.copyFile(file, target);
}
await fs.rm(output, { recursive: true, force: true });
await fs.rename(temp, output);
const manifest = {
  pages: [...pages.keys()].map((file) => path.relative(root, file)),
  assets: [...assets].map((file) => path.relative(root, file)),
  sourceNotes: pages.size,
  unfinished,
  localLinks,
  bareLocalPaths,
};
await fs.writeFile('.sites-runtime/publish-manifest.json', JSON.stringify(manifest, null, 2));
console.log('Exported ' + pages.size + ' public pages and ' + assets.size + ' public assets; ' + unfinished.length + ' links to unfinished pages.');
for (const item of localLinks) console.log('  · 本机路径链接已降级为纯文本: ' + item.page + ' → ' + item.href);
for (const item of bareLocalPaths) console.log('  ⚠ 正文里还有本机路径（没拦）: ' + item.page + ' → ' + item.samples.join(', '));
