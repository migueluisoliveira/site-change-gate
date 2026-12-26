import { join } from 'node:path'
import { attr, elements, readPage, sections, text, visible } from './page.ts'
import { readPages, readSite } from './site.ts'
import { live } from './store.ts'

// Everything a model needs to propose a change. It never gets the HTML, and never has to write any.
export function brief(store: string): string {
  const site = readSite(store)
  const [language, source] = Object.entries(readPages(site, join(store, 'versions', live(store))))[0]!
  const page = readPage(source)
  const languages = Object.keys(site.pages)
  const each = `{ ${languages.map((l) => `"${l}": "..."`).join(', ')} }`
  const parts = sections(page).map((s) => {
    const id = attr(s, 'id')!
    const notes = [site.fixed.includes(id) && 'fixed', !visible(s) && 'hidden'].filter(Boolean)
    s.attrs = s.attrs.filter((a) => a.name !== 'hidden')
    return `- ${id}${notes.length ? ` (${notes.join(', ')})` : ''}: ${text(s).slice(0, 80)}`
  })
  const named = [...elements(page.tree)].filter((e) => e.tagName === 'a' && attr(e, 'id') && attr(e, 'href') !== undefined)
  return `Propose a change to a website. Answer with a JSON list and nothing else.
The site has these languages, and every change goes to all of them: ${languages.join(', ')}.

Sections, in order (texts in ${language}, cut short):
${parts.join('\n')}

Links that can be pointed elsewhere:
${named.map((a) => `- ${attr(a, 'id')}: "${text(a)}", now ${attr(a, 'href')}`).join('\n') || '- none'}

The only kinds of change:
{ "do": "hide", "section": "..." }
{ "do": "show", "section": "..." }
{ "do": "move", "section": "...", "after": "..." }
{ "do": "add", "after": "...", "title": ${each}, "text": ${each} }
{ "do": "link", "link": "...", "to": "..." }

"to" is ${Object.keys(site.keep).map((k) => `"${k}"`).join(', ')} or a section, such as "#${attr(sections(page)[0]!, 'id')}".
Fixed sections can't be hidden or moved. Use no HTML, and no numbers or promises you weren't given.`
}
