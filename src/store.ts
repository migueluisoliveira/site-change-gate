import { createHash } from 'node:crypto'
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readlinkSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { apply, readChanges } from './change.ts'
import { blocked, compare, type Finding } from './check.ts'
import type { Change } from './change.ts'
import { mustFit, readPages, readSite, Refused, type Languages, type Site } from './site.ts'

// store/site.json        what the site has to keep
// store/versions/v3/     the pages of a version, and about.json. Never changed afterwards
// store/previews/p5/     the same for a preview
// store/live             a link to one of the versions

export interface Version { name: string; from?: string; preview?: string; summary: string }
interface Preview { from: string; changes: Change[]; seen: Languages<string>; used?: string }
export interface Card { name: string; from: string; changes: Change[]; findings: Finding[]; open: boolean }

const folderOf = (store: string, name: string) => join(store, name.startsWith('p') ? 'previews' : 'versions', name)
const about = (store: string, name: string) => join(folderOf(store, name), 'about.json')
const readAbout = <V>(store: string, name: string): V => JSON.parse(readFileSync(about(store, name), 'utf8'))
const writeAbout = (store: string, name: string, v: unknown) => writeFileSync(about(store, name), JSON.stringify(v, null, 2) + '\n')
const hash = (s: string) => createHash('sha256').update(s).digest('hex')
const hashes = (pages: Languages<string>) => Object.fromEntries(Object.entries(pages).map(([l, s]) => [l, hash(s)]))

export const live = (store: string): string => basename(readlinkSync(join(store, 'live')))

const numbersIn = (folder: string) => readdirSync(folder).filter((f) => /^[vp]\d+$/.test(f)).map((f) => Number(f.slice(1))).sort((a, b) => a - b)

export const versions = (store: string): Version[] => numbersIn(join(store, 'versions')).map((n) => ({ name: `v${n}`, ...readAbout<Omit<Version, 'name'>>(store, `v${n}`) }))

// One at a time: looking and changing belong together.
function alone<V>(store: string, work: () => V): V {
  const lock = join(store, 'lock')
  try {
    closeSync(openSync(lock, 'wx'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    throw new Refused(`somebody else is changing the site right now. If that can't be, delete ${lock}`)
  }
  try { return work() } finally { rmSync(lock) }
}

function save(store: string, kind: 'v' | 'p', site: Site, pages: Languages<string>, facts: unknown): string {
  const parent = join(store, kind === 'p' ? 'previews' : 'versions')
  const name = `${kind}${(numbersIn(parent).at(-1) ?? 0) + 1}`
  const half = join(parent, 'half')
  rmSync(half, { recursive: true, force: true })
  mkdirSync(half)
  for (const [l, file] of Object.entries(site.pages)) writeFileSync(join(half, file), pages[l]!)
  writeFileSync(join(half, 'about.json'), JSON.stringify(facts, null, 2) + '\n')
  renameSync(half, join(parent, name))
  return name
}

// A rename is one step, so a visitor gets the old site or the new one, never half of each.
function switchTo(store: string, version: string): void {
  const next = join(store, 'live.next')
  rmSync(next, { force: true })
  symlinkSync(join('versions', version), next)
  renameSync(next, join(store, 'live'))
}

export function init(store: string, folder: string): string {
  if (existsSync(store)) throw new Refused(`${store} already exists`)
  const site = readSite(folder)
  const pages = readPages(site, folder)
  mustFit(site, pages)
  mkdirSync(join(store, 'versions'), { recursive: true })
  mkdirSync(join(store, 'previews'))
  copyFileSync(join(folder, 'site.json'), join(store, 'site.json'))
  const name = save(store, 'v', site, pages, { summary: 'the site as it was' })
  switchTo(store, name)
  return name
}

export function preview(store: string, proposal: string): Card {
  return alone(store, () => {
    const site = readSite(store)
    const from = live(store)
    const before = readPages(site, folderOf(store, from))
    const changes = readChanges(proposal, site)
    const after = apply(site, before, changes)
    const findings = compare(site, before, after, changes)
    const name = save(store, 'p', site, after, { from, changes, seen: hashes(after) } satisfies Preview)
    return { name, from, changes, findings, open: !blocked(findings) }
  })
}

const exists = (store: string, name: string, kind: 'v' | 'p') => {
  if (!new RegExp(`^${kind}[1-9]\\d*$`).test(name) || !existsSync(about(store, name))) throw new Refused(`there's no ${kind === 'p' ? 'preview' : 'version'} "${name}"`)
}

// Checks again instead of trusting what was found when the preview was made.
export function use(store: string, name: string): string {
  return alone(store, () => {
    exists(store, name, 'p')
    const site = readSite(store)
    const p = readAbout<Preview>(store, name)
    const now = live(store)
    if (p.used) throw new Refused(`${name} was already used, it became ${p.used}. ${now} is live`)
    if (p.from !== now) throw new Refused(`${name} was made from ${p.from}, but ${now} is live now. Make a new preview`)
    const after = Object.fromEntries(Object.entries(site.pages).map(([l, file]) => {
      const path = join(folderOf(store, name), file)
      return [l, existsSync(path) ? readFileSync(path, 'utf8') : '']
    }))
    const problems = compare(site, readPages(site, folderOf(store, now)), after, p.changes).filter((f) => f.is === 'problem')
    if (problems.length) throw new Refused(`${name} can't be used:\n${problems.map((f) => `  ${f.text}`).join('\n')}`)
    const other = Object.keys(after).filter((l) => hash(after[l]!) !== p.seen[l])
    if (other.length) throw new Refused(`${name} isn't what it was when it was shown: ${other.join(', ')}. Make a new preview`)
    const version = save(store, 'v', site, after, { from: now, preview: name, summary: p.changes.map(describe).join('; ') })
    writeAbout(store, name, { ...p, used: version })
    switchTo(store, version)
    return version
  })
}

// Takes one version back, by name. Asked twice, the second time changes nothing.
export function undo(store: string, name: string): string {
  return alone(store, () => {
    exists(store, name, 'v')
    const now = live(store)
    if (now !== name) throw new Refused(`${name} isn't live, ${now} is. Nothing was changed`)
    const { from } = readAbout<Version>(store, name)
    if (!from) throw new Refused(`${name} is the first version, there's nothing before it`)
    switchTo(store, from)
    return from
  })
}

// Without checks: the way back has to work, whatever the rules are today.
export function back(store: string, name: string): string {
  return alone(store, () => {
    exists(store, name, 'v')
    if (live(store) === name) throw new Refused(`${name} is already live`)
    switchTo(store, name)
    return name
  })
}

export function describe(c: Change): string {
  if (c.do === 'move') return `move "${c.section}" after "${c.after}"`
  if (c.do === 'add') return `add "${Object.values(c.title)[0]}" after "${c.after}"`
  if (c.do === 'link') return `point "${c.link}" to ${c.to}`
  return `${c.do} "${c.section}"`
}
