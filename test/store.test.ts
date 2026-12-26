import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brief } from '../src/brief.ts'
import { Refused } from '../src/site.ts'
import { back, init, live, preview, undo, use, versions } from '../src/store.ts'
import { both, pages, site } from './make.ts'

const refused = (work: () => unknown, why: RegExp) => assert.throws(work, (e: Error) => { assert.ok(e instanceof Refused, String(e)); assert.match(e.message, why); return true })
const hide = (section: string) => JSON.stringify([{ do: 'hide', section }])

function start(t: TestContext, { settings = site as unknown, now = pages(), begin = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gate-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const folder = join(dir, 'site')
  const store = join(dir, 'store')
  mkdirSync(folder)
  for (const [l, html] of Object.entries(now)) writeFileSync(join(folder, `${l}.html`), html)
  writeFileSync(join(folder, 'site.json'), JSON.stringify(settings))
  if (begin) init(store, folder)
  return { store, folder, online: (l = 'en') => readFileSync(join(store, 'live', `${l}.html`), 'utf8') }
}

test('the first version is the site as it was, character by character', (t) => {
  const { store, folder, online } = start(t)
  assert.equal(live(store), 'v1')
  assert.deepEqual({ en: online('en'), pt: online('pt') }, pages())
  refused(() => init(store, folder), /already exists/)
})

test('a preview changes nothing on the live site', (t) => {
  const { store, online } = start(t)
  const card = preview(store, hide('three'))
  assert.deepEqual([card.name, card.from, card.open], ['p1', 'v1', true])
  assert.equal(online(), pages().en)
  assert.equal(live(store), 'v1')
})

test('a preview with a problem can not go live', (t) => {
  const { store } = start(t)
  assert.equal(preview(store, hide('two')).open, false)
  refused(() => use(store, 'p1'), /p1 can't be used:\n {2}link "booking" can't be seen: en, pt/)
  assert.equal(live(store), 'v1')
})

test('"use" checks again, and does not trust what the preview said', (t) => {
  const { store } = start(t)
  assert.equal(preview(store, hide('three')).open, true)
  writeFileSync(join(store, 'previews/p1/pt.html'), '')
  refused(() => use(store, 'p1'), /nothing to read on the page: pt/)
  rmSync(join(store, 'previews/p1/pt.html'))
  refused(() => use(store, 'p1'), /nothing to read on the page: pt/)
  assert.equal(preview(store, hide('one')).open, true)
  writeFileSync(join(store, 'site.json'), JSON.stringify({ ...site, keep: { ...site.keep, second: '#two' } }))
  refused(() => use(store, 'p2'), /link "second" can't be seen: en, pt/)
  assert.equal(live(store), 'v1')
})

test('what goes live is what was shown', (t) => {
  const { store } = start(t)
  preview(store, hide('three'))
  const file = join(store, 'previews/p1/en.html')
  writeFileSync(file, readFileSync(file, 'utf8') + '\n')
  refused(() => use(store, 'p1'), /p1 isn't what it was when it was shown: en/)
})

test('"use" is for one preview, not for the newest', (t) => {
  const { store, online } = start(t)
  preview(store, hide('three'))
  preview(store, JSON.stringify([{ do: 'move', section: 'three', after: 'top' }]))
  assert.equal(use(store, 'p1'), 'v2')
  assert.match(online(), /<section hidden id="three">/)
  assert.match(online('pt'), /<section hidden id="three">/)
  refused(() => use(store, 'p2'), /p2 was made from v1, but v2 is live now/)
})

test('a preview is used once, also after it was taken back', (t) => {
  const { store } = start(t)
  preview(store, hide('three'))
  use(store, 'p1')
  refused(() => use(store, 'p1'), /p1 was already used, it became v2/)
  undo(store, 'v2')
  refused(() => use(store, 'p1'), /p1 was already used, it became v2. v1 is live/)
})

test('taking a version back twice is the same as once', (t) => {
  const { store, online } = start(t)
  preview(store, hide('three'))
  use(store, 'p1')
  assert.equal(undo(store, 'v2'), 'v1')
  assert.equal(online(), pages().en)
  refused(() => undo(store, 'v2'), /v2 isn't live, v1 is/)
  assert.equal(live(store), 'v1')
  refused(() => undo(store, 'v1'), /first version/)
})

test('a version keeps its name, whatever is live', (t) => {
  const { store, online } = start(t)
  preview(store, hide('three'))
  use(store, 'p1')
  preview(store, JSON.stringify([{ do: 'show', section: 'three' }, { do: 'move', section: 'three', after: 'top' }]))
  assert.equal(use(store, 'p2'), 'v3')
  const third = online()
  for (const name of ['v1', 'v2', 'v3', 'v1']) assert.equal(back(store, name), name)
  refused(() => back(store, 'v1'), /already live/)
  back(store, 'v3')
  assert.equal(online(), third)
  assert.deepEqual(versions(store).map((v) => [v.name, v.from, v.preview]), [['v1', undefined, undefined], ['v2', 'v1', 'p1'], ['v3', 'v2', 'p2']])
  assert.equal(versions(store)[1]!.summary, 'hide "three"')
  back(store, 'v1')
  preview(store, hide('three'))
  assert.equal(use(store, 'p3'), 'v4')
  assert.equal(undo(store, 'v4'), 'v1')
})

test('going back works even if the rules changed since', (t) => {
  const { store } = start(t)
  preview(store, hide('three'))
  use(store, 'p1')
  writeFileSync(join(store, 'site.json'), JSON.stringify({ ...site, keep: { ...site.keep, shop: '/shop' } }))
  assert.equal(undo(store, 'v2'), 'v1')
})

test('names that are no names do not reach the disk', (t) => {
  const { store } = start(t)
  preview(store, hide('three'))
  for (const name of ['p9', 'v1', '../versions/v1', 'p1/../p1', 'p01', '']) refused(() => use(store, name), /there's no preview/)
  for (const name of ['v9', 'p1', '../v1']) { refused(() => back(store, name), /there's no version/); refused(() => undo(store, name), /there's no version/) }
})

test('numbers go on after nine', (t) => {
  const { store } = start(t)
  for (let i = 0; i < 11; i++) preview(store, hide('three'))
  assert.equal(preview(store, hide('three')).name, 'p12')
})

test('while somebody else is changing the site, nothing happens', (t) => {
  const { store } = start(t)
  preview(store, hide('three'))
  writeFileSync(join(store, 'lock'), '')
  for (const work of [() => use(store, 'p1'), () => preview(store, hide('three')), () => undo(store, 'v1'), () => back(store, 'v1')]) refused(work, /somebody else is changing the site/)
  rmSync(join(store, 'lock'))
  refused(() => use(store, 'p9'), /no preview/)
  assert.throws(() => use(join(store, 'nowhere'), 'p1'), /ENOENT/)
  assert.equal(use(store, 'p1'), 'v2')
  assert.equal(existsSync(join(store, 'lock')), false)
})

test('of ten processes that use two previews at once, exactly one gets through', async (t) => {
  const { store } = start(t)
  preview(store, hide('three'))
  preview(store, JSON.stringify([{ do: 'move', section: 'three', after: 'top' }]))
  const codes = await Promise.all(Array.from({ length: 10 }, (_, i) => new Promise<number | null>((done) => {
    spawn(process.execPath, [join(import.meta.dirname, '../src/cli.ts'), 'use', store, i % 2 ? 'p1' : 'p2']).on('close', done)
  })))
  assert.deepEqual(codes.sort(), [0, 1, 1, 1, 1, 1, 1, 1, 1, 1])
  assert.equal(live(store), 'v2')
  assert.deepEqual(readdirSync(join(store, 'versions')).sort(), ['v1', 'v2'])
})

test('a half-written version from a crash is not taken for one', (t) => {
  const { store } = start(t)
  mkdirSync(join(store, 'versions/half'))
  writeFileSync(join(store, 'versions/half/old.html'), 'x')
  writeFileSync(join(store, 'live.next'), '')
  writeFileSync(join(store, 'versions/.DS_Store'), '')
  assert.deepEqual(versions(store).map((v) => v.name), ['v1'])
  preview(store, hide('three'))
  assert.equal(use(store, 'p1'), 'v2')
  assert.deepEqual(readdirSync(join(store, 'versions/v2')).sort(), ['about.json', 'en.html', 'pt.html'])
})

test('a site the tool can not work on is refused at the start', (t) => {
  const cases: [Parameters<typeof start>[1], RegExp][] = [
    [{ now: both((h) => h.replace(/ id="(top|one|two|three)"/g, '')) }, /en: there's no <section> with an id/],
    [{ now: pages({ pt: (h) => h.replace('<p>Third</p></section>', '<p>Third</p>') }) }, /pt: the section "three" is never closed/],
    [{ now: pages({ pt: (h) => h.replace('id="book"', 'id="one"') }) }, /pt: the id "one" is there more than once/],
    [{ now: pages({ pt: (h) => h.replace('id="top"', 'id="up"') }) }, /pt: the fixed section "top" doesn't exist/],
  ]
  for (const [options, why] of cases) {
    const { store, folder } = start(t, { ...options, begin: false })
    refused(() => init(store, folder), why)
    assert.equal(existsSync(store), false)
  }
})

test('settings with a mistake are refused with the reason', (t) => {
  const cases: [unknown, RegExp][] = [
    [[], /has to be an object/],
    [null, /has to be an object/],
    [{ ...site, keep: { booking: ' ' } }, /the link "booking" has no address for en/],
    [{ ...site, address: 'shop' }, /"address"/],
    [{ ...site, address: undefined }, /"address"/],
    [{ ...site, pages: {} }, /"pages"/],
    [{ ...site, pages: ['en.html'] }, /"pages"/],
    [{ ...site, pages: { en: '../en.html' } }, /without a folder/],
    [{ ...site, pages: { en: 'about.json' } }, /\.html file/],
    [{ ...site, pages: { en: 'en.html', pt: 'en.html' } }, /two languages have the same file/],
    [{ ...site, fixed: 'top' }, /"fixed"/],
    [{ ...site, fixed: [1] }, /"fixed"/],
    [{ ...site, keep: undefined }, /"keep"/],
    [{ ...site, keep: { privacy: { en: '/privacy' } } }, /the link "privacy" has no address for pt/],
    [{ ...site, keep: { privacy: 'https://' } }, /the link "privacy" has no address for en/],
  ]
  for (const [settings, why] of cases) {
    const { store, folder } = start(t, { settings, begin: false })
    assert.throws(() => init(store, folder), why)
  }
})

test('the brief lists every section and only the links a change can name', (t) => {
  const { store } = start(t)
  preview(store, hide('three'))
  use(store, 'p1')
  const list = (text: string, title: RegExp) => text.split('\n\n').find((part) => title.test(part))!.split('\n').slice(1)
  assert.deepEqual(list(brief(store), /^Sections/), ['- top (fixed): Hello', '- one: First, 20 euros Go', '- two: Second Book', '- three (hidden): Third'])
  assert.deepEqual(list(brief(store), /^Links/), ['- go: "Go", now #two', '- book: "Book", now https://book.example/x'])
  const none = start(t, { now: both((h) => h.replace('<a id="go" href="#two">', '<a id="go">').replace('<a id="book"', '<a')) })
  assert.deepEqual(list(brief(none.store), /^Links/), ['- none'])
})
