import { serialize, serializeOuter } from 'parse5'
import { attr, byId, elements, links, readPage, sections, text, visible, type Element, type Page } from './page.ts'
import { parsed, target, type Languages, type Site } from './site.ts'
import type { Change } from './change.ts'

// A problem blocks. "Before" was already wrong on the live site, and "look" is for the person who decides.
export type Finding = { is: 'ok' | 'problem' | 'before' | 'look'; text: string }

// Compares two versions of the site in every language. It gets the pages and the proposal,
// and knows nothing about how the one was made from the other.
export function compare(site: Site, before: Languages<string>, after: Languages<string>, changes: Change[]): Finding[] {
  const languages = Object.keys(site.pages)
  const empty = languages.filter((l) => !text(readPage(after[l] ?? '').tree))
  if (empty.length) return [{ is: 'problem', text: `nothing to read on the page: ${empty.join(', ')}` }]
  const old = parsed(before)
  const now = parsed(after)
  return [
    { is: 'ok', text: `pages there: ${languages.join(', ')}` },
    ...untouched(site, before, after, changes),
    ...Object.keys(site.keep).flatMap((name) => needed(site, name, old, now)),
    ...deadLinks(old, now),
    ...sameOrder(old, now),
    ...newWords(languages, old, changes),
  ]
}

export const blocked = (findings: Finding[]): boolean => findings.some((f) => f.is === 'problem')

const names = (list: string[]) => list.map((x) => `"${x}"`).join(', ')
const idOf = (e: Element) => attr(e, 'id')!
const one = (s: string) => s.replace(/\s+/g, ' ').trim()

// Whatever no change named has to be the same as before.
function untouched(site: Site, before: Languages<string>, after: Languages<string>, changes: Change[]): Finding[] {
  const hiding = new Set(changes.flatMap((c) => (c.do === 'hide' || c.do === 'show' ? [c.section] : [])))
  const moving = new Set(changes.flatMap((c) => (c.do === 'move' ? [c.section] : [])))
  const pointing = new Set(changes.flatMap((c) => (c.do === 'link' ? [c.link] : [])))
  const adding = changes.filter((c) => c.do === 'add')
  // A page without what the changes may touch: each section on its own, and the rest.
  const take = (source: string) => {
    const page = readPage(source)
    const drop = (e: Element, name: string) => { e.attrs = e.attrs.filter((a) => a.name !== name) }
    const all = sections(page)
    for (const s of all) if (hiding.has(idOf(s))) drop(s, 'hidden')
    for (const e of elements(page.tree)) if (pointing.has(attr(e, 'id') ?? '')) drop(e, 'href')
    const parts = new Map(all.map((s) => [idOf(s), { html: serializeOuter(s), text: text(s) }]))
    for (const s of all) s.parentNode!.childNodes = s.parentNode!.childNodes.filter((n) => n !== s)
    return { parts, count: all.length, rest: one(serialize(page.tree)).replace(/> </g, '><') }
  }
  const problems = Object.keys(site.pages).flatMap((l) => {
    const was = take(before[l]!)
    const is = take(after[l]!)
    const wrong: string[] = []
    const gone = [...was.parts.keys()].filter((id) => !is.parts.has(id))
    const other = [...was.parts].filter(([id, p]) => is.parts.has(id) && is.parts.get(id)!.html !== p.html).map(([id]) => id)
    const added = [...is.parts].filter(([id]) => !was.parts.has(id))
    if (gone.length) wrong.push(`gone: ${names(gone)}`)
    if (other.length) wrong.push(`changed without being named: ${names(other)}`)
    if (is.count !== is.parts.size) wrong.push('a section is there twice')
    if (was.rest !== is.rest) wrong.push('something outside the sections changed')
    const wanted = adding.map((c) => one(`${c.title[l]} ${c.text[l]}`)).sort()
    if (JSON.stringify(added.map(([, p]) => p.text).sort()) !== JSON.stringify(wanted)) wrong.push("the new sections aren't the ones in the proposal")
    const order = (parts: Map<string, unknown>) => [...parts.keys()].filter((id) => was.parts.has(id) && !moving.has(id)).join()
    if (!gone.length && order(was.parts) !== order(is.parts)) wrong.push('sections nobody named changed places')
    return wrong.map((text): Finding => ({ is: 'problem', text: `${l}: ${text}` }))
  })
  return problems.length ? problems : [{ is: 'ok', text: 'nothing else changed' }]
}

// The booking button, the privacy link: in every language a visitor has to be able to see it.
function needed(site: Site, name: string, old: Languages<Page>, now: Languages<Page>): Finding[] {
  const has = (page: Page, l: string) => {
    const to = new URL(target(site, name, l), site.address).href
    return links(page).some((a) => URL.canParse(attr(a, 'href')!, site.address) && new URL(attr(a, 'href')!, site.address).href === to)
  }
  const missing = Object.keys(site.pages).filter((l) => !has(now[l]!, l))
  if (!missing.length) return [{ is: 'ok', text: `link "${name}" can be seen in every language` }]
  return split(missing, (l) => has(old[l]!, l), (list) => `link "${name}" can't be seen: ${list.join(', ')}`)
}

function deadLinks(old: Languages<Page>, now: Languages<Page>): Finding[] {
  const dead = (page: Page) => [...new Set(links(page).map((a) => attr(a, 'href')!).filter((h) => h.length > 1 && h.startsWith('#') && h !== '#top' && !byId(page, decode(h.slice(1))).some(visible)))]
  const found = Object.keys(now).flatMap((l) => dead(now[l]!).map((href) => ({ l, href })))
  if (!found.length) return [{ is: 'ok', text: 'every link inside the page leads to something visible' }]
  return split(found, ({ l, href }) => !dead(old[l]!).includes(href), (list) => `links that lead nowhere: ${list.map(({ l, href }) => `${l} ${href}`).join(', ')}`)
}

const decode = (s: string) => { try { return decodeURIComponent(s) } catch { return s } }

function sameOrder(old: Languages<Page>, now: Languages<Page>): Finding[] {
  const different = (pages: Languages<Page>) => new Set(Object.values(pages).map((p) => sections(p).filter(visible).map(idOf).join())).size > 1
  if (!different(now)) return [{ is: 'ok', text: 'same sections in the same order in every language' }]
  return [{ is: different(old) ? 'before' : 'problem', text: "the languages don't show the same sections in the same order" }]
}

const numbers = (s: string) => (s.match(/\d+(?:[.,:]\d+)*/g) ?? []).map((n) => n.replace(/,/g, '.'))

function newWords(languages: string[], old: Languages<Page>, changes: Change[]): Finding[] {
  return changes.filter((c) => c.do === 'add').flatMap((c) => {
    const words = (l: string) => `${c.title[l]} ${c.text[l]}`
    const [first, ...others] = languages
    const title = `"${c.title[first!]}"`
    const found: Finding[] = []
    const inOrder = (l: string) => numbers(words(l)).join(' ')
    const sorted = (l: string) => numbers(words(l)).sort().join(' ')
    const unlike = others.filter((l) => sorted(l) !== sorted(first!))
    if (unlike.length) found.push({ is: 'problem', text: `${title}: the numbers in ${unlike.join(', ')} aren't the ones in ${first}` })
    const swapped = others.filter((l) => !unlike.includes(l) && inOrder(l) !== inOrder(first!))
    if (swapped.length) found.push({ is: 'look', text: `${title}: the numbers in ${swapped.join(', ')} come in another order than in ${first}` })
    const known = new Set(Object.values(old).flatMap((p) => numbers(text(p.tree))))
    const fresh = [...new Set(numbers(words(first!)))].filter((n) => !known.has(n))
    if (fresh.length) found.push({ is: 'look', text: `${title}: numbers that aren't on the site today: ${fresh.join(', ')}` })
    const same = others.filter((l) => languages.slice(0, languages.indexOf(l)).some((k) => one(c.text[k]!) === one(c.text[l]!)))
    if (same.length) found.push({ is: 'look', text: `${title}: ${same.join(', ')} has the same text as another language, so maybe it isn't translated` })
    return found
  })
}

// What the live site already had isn't the change's fault.
function split<V>(found: V[], isNew: (v: V) => boolean, say: (list: V[]) => string): Finding[] {
  const caused = found.filter(isNew)
  const already = found.filter((v) => !isNew(v))
  return [
    ...(caused.length ? [{ is: 'problem' as const, text: say(caused) }] : []),
    ...(already.length ? [{ is: 'before' as const, text: say(already) }] : []),
  ]
}
