import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'

export type Element = T.Element
export type Page = { source: string; tree: T.Document }

export const readPage = (source: string): Page => ({ source, tree: parse(source, { sourceCodeLocationInfo: true }) })

export const attr = (e: Element, name: string): string | undefined => e.attrs.find((a) => a.name === name)?.value

const isElement = (n: T.Node): n is Element => 'tagName' in n
const parentOf = (e: Element): Element | undefined => (e.parentNode && isElement(e.parentNode) ? e.parentNode : undefined)

export function* elements(from: T.ParentNode): Generator<Element> {
  for (const n of from.childNodes) {
    if (!isElement(n)) continue
    yield n
    yield* elements(n)
  }
}

export const byId = (page: Page, id: string): Element[] => [...elements(page.tree)].filter((e) => attr(e, 'id') === id)

// The parts a change may name: a <section> with an id that isn't inside another one.
export const sections = (page: Page): Element[] =>
  [...elements(page.tree)].filter((e) => e.tagName === 'section' && attr(e, 'id') && !inside(e, 'section'))

function inside(e: Element, tag: string): boolean {
  for (let p = parentOf(e); p; p = parentOf(p)) if (p.tagName === tag) return true
  return false
}

// As far as the HTML says. A stylesheet can hide more.
export function visible(e: Element): boolean {
  for (let p: Element | undefined = e; p; p = parentOf(p)) {
    if (attr(p, 'hidden') !== undefined || /display\s*:\s*none|visibility\s*:\s*hidden/i.test(attr(p, 'style') ?? '')) return false
  }
  return true
}

const silent = new Set(['script', 'style', 'template', 'noscript', 'head'])

// What a visitor can read, on one line.
export function text(from: T.ParentNode): string {
  const read = (n: T.Node): string => {
    if (n.nodeName === '#text') return (n as T.TextNode).value
    if (!('childNodes' in n)) return ''
    if (isElement(n) && (silent.has(n.tagName) || !visible(n))) return ''
    return n.childNodes.map(read).join(' ')
  }
  return read(from).replace(/\s+/g, ' ').trim()
}

// Links a visitor can see and use: not hidden, and with something to click on.
export const links = (page: Page): Element[] =>
  [...elements(page.tree)].filter((e) => e.tagName === 'a' && attr(e, 'href') !== undefined && visible(e) && (text(e) || shows(e)))

const shows = (a: Element): boolean => Boolean(attr(a, 'aria-label')) || [...elements(a)].some((e) => ['img', 'svg'].includes(e.tagName) && visible(e))
