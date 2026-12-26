import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { attr, byId, readPage, sections, type Page } from './page.ts'

export type Languages<V> = Record<string, V>

export interface Site {
  address: string
  pages: Languages<string>
  // Sections nobody may hide or move.
  fixed: string[]
  // Links every page needs, and the only addresses a link may be pointed to.
  keep: Record<string, string | Languages<string>>
}

export class Refused extends Error {}

export const target = (site: Site, name: string, language: string): string => {
  const to = site.keep[name]!
  return typeof to === 'string' ? to : to[language]!
}

export const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

export function readSite(folder: string): Site {
  const file = join(folder, 'site.json')
  const wrong = (why: string) => new Error(`${file}: ${why}`)
  const s = JSON.parse(readFileSync(file, 'utf8'))
  if (!isObject(s)) throw wrong('has to be an object')
  if (!isText(s.address) || !URL.canParse(s.address)) throw wrong('"address" has to be the address of the site')
  if (!isObject(s.pages) || !Object.keys(s.pages).length) throw wrong('"pages" has to name a file for every language')
  for (const f of Object.values(s.pages)) if (!isText(f) || !/^[\w-][\w.-]*\.html?$/.test(f)) throw wrong('a page has to be an .html file, without a folder')
  if (new Set(Object.values(s.pages)).size !== Object.keys(s.pages).length) throw wrong('two languages have the same file')
  if (!Array.isArray(s.fixed) || !s.fixed.every(isText)) throw wrong('"fixed" has to be a list of sections')
  if (!isObject(s.keep)) throw wrong('"keep" has to name the links every page needs')
  for (const [name, to] of Object.entries(s.keep)) {
    for (const language of Object.keys(s.pages)) {
      const href = isObject(to) ? to[language] : to
      if (!isText(href) || !URL.canParse(href, s.address)) throw wrong(`the link "${name}" has no address for ${language}`)
    }
  }
  return s as unknown as Site
}

export function readPages(site: Site, folder: string): Languages<string> {
  return Object.fromEntries(Object.entries(site.pages).map(([language, file]) => [language, readFileSync(join(folder, file), 'utf8')]))
}

// Every page has to be one the tool can work on. Said at the start, not at the first change.
export function mustFit(site: Site, pages: Languages<string>): void {
  for (const [language, source] of Object.entries(pages)) {
    const page = readPage(source)
    const all = sections(page)
    if (!all.length) throw new Refused(`${language}: there's no <section> with an id`)
    for (const s of all) {
      const id = attr(s, 'id')!
      if (byId(page, id).length > 1) throw new Refused(`${language}: the id "${id}" is there more than once`)
      if (!s.sourceCodeLocation?.endTag) throw new Refused(`${language}: the section "${id}" is never closed`)
    }
    for (const id of site.fixed) if (!all.some((s) => attr(s, 'id') === id)) throw new Refused(`${language}: the fixed section "${id}" doesn't exist`)
  }
}

export const parsed = (pages: Languages<string>): Languages<Page> => Object.fromEntries(Object.entries(pages).map(([l, source]) => [l, readPage(source)]))
