import { attr, byId, readPage, sections, type Element, type Page } from './page.ts'
import { isObject, Refused, target, type Languages, type Site } from './site.ts'

export type Change =
  | { do: 'hide'; section: string }
  | { do: 'show'; section: string }
  | { do: 'move'; section: string; after: string }
  | { do: 'add'; after: string; title: Languages<string>; text: Languages<string> }
  | { do: 'link'; link: string; to: string }

const fields = {
  hide: ['section'],
  show: ['section'],
  move: ['section', 'after'],
  add: ['after', 'title', 'text'],
  link: ['link', 'to'],
} as const

// The proposal comes from outside, often from a model. Anything that isn't exactly one of the five kinds is refused.
export function readChanges(raw: string, site: Site): Change[] {
  let list: unknown
  // Models like to put a code fence around their answer. That's the only thing taken off.
  const bare = raw.trim().replace(/^```(?:json)?\n([\s\S]*)\n```$/, '$1')
  try { list = JSON.parse(bare) } catch { throw new Refused("the proposal can't be read as JSON") }
  if (!Array.isArray(list)) throw new Refused('the proposal has to be a list of changes')
  if (!list.length) throw new Refused('the proposal is empty: nothing to change, or it can\'t be done with the five kinds of change')
  const wrong = list.flatMap((c, i) => { const why = problem(c, site); return why ? [`change ${i + 1}: ${why}`] : [] })
  if (wrong.length) throw new Refused(wrong.join('\n'))
  return list
}

function problem(c: unknown, site: Site): string | undefined {
  if (!isObject(c)) return 'has to be an object'
  if (typeof c.do !== 'string' || !Object.hasOwn(fields, c.do)) return `"do" has to be one of ${Object.keys(fields).join(', ')}`
  const wanted: readonly string[] = fields[c.do as Change['do']]
  const extra = Object.keys(c).filter((k) => k !== 'do' && !wanted.includes(k))
  if (extra.length) return `"${c.do}" has no field "${extra[0]}"`
  for (const field of wanted) {
    const value = c[field]
    if (field !== 'title' && field !== 'text') {
      if (typeof value !== 'string' || !value) return `"${field}" is missing`
      continue
    }
    if (!isObject(value)) return `"${field}" has to be there for every language`
    const languages = Object.keys(site.pages)
    const missing = languages.find((l) => typeof value[l] !== 'string' || !(value[l] as string).trim())
    if (missing) return `"${field}" is missing in ${missing}`
    const unknown = Object.keys(value).find((l) => !languages.includes(l))
    if (unknown) return `"${field}" has a language the site doesn't have: ${unknown}`
  }
  return undefined
}

type Cut = { from: number; to: number; put: string }

// The page is cut at exact places in its source. Everything else stays as it is, character by character.
const cut = (source: string, cuts: Cut[]): string =>
  cuts.sort((a, b) => b.from - a.from).reduce((s, { from, to, put }) => s.slice(0, from) + put + s.slice(to), source)

const escape = (s: string) => s.trim().replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

export function apply(site: Site, pages: Languages<string>, changes: Change[]): Languages<string> {
  const wrong: string[] = []
  let now = pages
  changes.forEach((change, i) => {
    const id = freeId(now)
    const next: Languages<string> = {}
    for (const [language, source] of Object.entries(now)) {
      try {
        next[language] = one(site, language, readPage(source), change, id)
      } catch (error) {
        if (!(error instanceof Refused)) throw error
        wrong.push(`change ${i + 1}, ${language}: ${error.message}`)
        next[language] = source
      }
    }
    now = next
  })
  if (wrong.length) throw new Refused(wrong.join('\n'))
  if (Object.keys(pages).every((l) => pages[l] === now[l])) throw new Refused('the proposal changes nothing')
  return now
}

// The same free id in every language.
function freeId(pages: Languages<string>): string {
  const all = Object.values(pages).map(readPage)
  let n = 1
  while (all.some((p) => byId(p, `added-${n}`).length)) n++
  return `added-${n}`
}

function one(site: Site, language: string, page: Page, change: Change, id: string): string {
  const { source } = page
  if (change.do === 'link') return point(site, language, page, change)
  const after = 'after' in change ? find(page, change.after) : undefined
  if (change.do === 'add') {
    const block = `\n<section id="${id}">\n  <h2>${escape(change.title[language]!)}</h2>\n  <p>${escape(change.text[language]!)}</p>\n</section>`
    const end = after!.sourceCodeLocation!.endOffset
    return cut(source, [{ from: end, to: end, put: block }])
  }
  const section = find(page, change.section)
  if (site.fixed.includes(change.section)) throw new Refused(`"${change.section}" is fixed, so nobody can ${change.do} it`)
  const at = section.sourceCodeLocation!
  if (change.do === 'move') {
    if (after === section) throw new Refused(`"${change.section}" can't be moved after itself`)
    if (after!.parentNode !== section.parentNode) throw new Refused(`"${change.section}" and "${change.after}" aren't in the same part of the page`)
    const all = sections(page)
    if (all.indexOf(section) === all.indexOf(after!) + 1) throw new Refused(`"${change.section}" is already after "${change.after}"`)
    const end = after!.sourceCodeLocation!.endOffset
    return cut(source, [
      { from: at.startOffset, to: at.endOffset, put: '' },
      { from: end, to: end, put: '\n' + source.slice(at.startOffset, at.endOffset) },
    ])
  }
  const hidden = at.attrs?.hidden
  if (change.do === 'hide') {
    if (hidden) throw new Refused(`"${change.section}" is already hidden`)
    const name = at.startOffset + '<section'.length
    return cut(source, [{ from: name, to: name, put: ' hidden' }])
  }
  if (!hidden) throw new Refused(`"${change.section}" isn't hidden`)
  return cut(source, [{ from: hidden.startOffset - 1, to: hidden.endOffset, put: '' }])
}

function find(page: Page, id: string): Element {
  const found = sections(page).find((s) => attr(s, 'id') === id)
  if (!found) throw new Refused(`there's no section "${id}"`)
  return found
}

function point(site: Site, language: string, page: Page, change: Change & { do: 'link' }): string {
  const found = byId(page, change.link).filter((e) => e.tagName === 'a')
  if (found.length !== 1) throw new Refused(found.length ? `there's more than one link "${change.link}"` : `there's no link "${change.link}"`)
  const href = found[0]!.sourceCodeLocation!.attrs?.href
  if (!href) throw new Refused(`"${change.link}" has no address to change`)
  const part = change.to.startsWith('#')
  if (part) find(page, change.to.slice(1))
  else if (!Object.hasOwn(site.keep, change.to)) throw new Refused(`a link can go to ${Object.keys(site.keep).join(', ')} or to a "#section", not to "${change.to}"`)
  const to = part ? change.to : target(site, change.to, language)
  if (attr(found[0]!, 'href') === to) throw new Refused(`"${change.link}" already goes there`)
  return cut(page.source, [{ from: href.startOffset, to: href.endOffset, put: `href="${escape(to)}"` }])
}
