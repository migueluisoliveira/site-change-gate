import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, readChanges, type Change } from '../src/change.ts'
import { Refused } from '../src/site.ts'
import { both, page, pages, parts, site } from './make.ts'

const refused = (work: () => unknown, why: RegExp) => assert.throws(work, (e: Error) => { assert.ok(e instanceof Refused, String(e)); assert.match(e.message, why); return true })
const read = (v: unknown) => readChanges(JSON.stringify(v), site)
const add = { do: 'add', after: 'one', title: { en: 'New', pt: 'Novo' }, text: { en: 'Some words', pt: 'Umas palavras' } } as const

test('only the five kinds of change get in, and nothing next to them', () => {
  refused(() => readChanges('Sure! Here is the list', site), /can't be read as JSON/)
  refused(() => readChanges('Sure!\n```json\n[]\n```', site), /can't be read as JSON/)
  refused(() => read([]), /the proposal is empty/)
  refused(() => read('hide'), /has to be a list of changes/)
  refused(() => read([{ do: ['hide'], section: 'one' }]), /"do" has to be one of/)
  refused(() => read([{ do: 'hide', section: '' }]), /"section" is missing/)
  refused(() => read({ do: 'hide', section: 'one' }), /has to be a list of changes/)
  refused(() => read(['hide']), /change 1: has to be an object/)
  refused(() => read([{ do: 'html', section: 'one' }]), /"do" has to be one of hide, show, move, add, link/)
  refused(() => read([{ do: 'toString' }]), /"do" has to be one of/)
  refused(() => read([{ section: 'one' }]), /"do" has to be one of/)
  refused(() => read([{ do: 'hide', section: 'one', style: 'color:red' }]), /"hide" has no field "style"/)
  refused(() => read([{ do: 'move', section: 'one' }]), /"after" is missing/)
  refused(() => read([{ do: 'hide', section: 7 }]), /"section" is missing/)
  assert.equal(read([{ do: 'hide', section: 'one' }, add]).length, 2)
})

test('a code fence around the whole answer is taken off', () => {
  const list = [{ do: 'hide', section: 'one' }]
  for (const fence of ['```json', '```']) assert.deepEqual(readChanges(`${fence}\n${JSON.stringify(list, null, 2)}\n\`\`\`\n`, site), list)
})

test('a new text has to be there in every language', () => {
  refused(() => read([{ ...add, text: { en: 'Some words' } }]), /"text" is missing in pt/)
  refused(() => read([{ ...add, title: { en: 'New', pt: '  ' } }]), /"title" is missing in pt/)
  refused(() => read([{ ...add, title: 'New' }]), /"title" has to be there for every language/)
  refused(() => read([{ ...add, title: { ...add.title, de: 'Neu' } }]), /a language the site doesn't have: de/)
})

test('every wrong change is named, not only the first', () => {
  refused(() => read([{ do: 'hide' }, { do: 'hide', section: 'one' }, { do: 'jump' }]), /change 1: .*\nchange 3: /)
  refused(() => apply(site, pages(), [{ do: 'hide', section: 'x' }, { do: 'show', section: 'one' }]), /change 1, en: .*"x"\nchange 1, pt: .*"x"\nchange 2, en: "one" isn't hidden/)
})

test('one wrong change refuses them all, also when only one language can\'t do it', () => {
  const now = pages({ pt: (h) => h.replace(' id="three"', '') })
  refused(() => apply(site, now, [{ do: 'hide', section: 'one' }, { do: 'hide', section: 'three' }]), /^change 2, pt: there's no section "three"$/)
})

test('hiding and showing again gives back the same page, character by character', () => {
  const hidden = apply(site, pages(), [{ do: 'hide', section: 'one' }])
  assert.equal(hidden.pt, page('pt', (h) => h.replace('<section id="one"', '<section hidden id="one"')))
  assert.deepEqual(apply(site, hidden, [{ do: 'show', section: 'one' }]), pages())
  refused(() => apply(site, hidden, [{ do: 'hide', section: 'one' }]), /already hidden/)
})

test('moving takes the whole section along', () => {
  const [en] = Object.values(apply(site, pages(), [{ do: 'move', section: 'three', after: 'top' }]))
  assert.equal(en, page('en', (h) => h.replace('\n' + parts.three, '\n').replace(parts.top, `${parts.top}\n${parts.three}`)))
  const down = apply(site, pages(), [{ do: 'move', section: 'one', after: 'three' }]).en!
  assert.equal(down, page('en', (h) => h.replace(parts.one, '').replace(parts.three, `${parts.three}\n${parts.one}`)))
  refused(() => apply(site, pages(), [{ do: 'move', section: 'one', after: 'one' }]), /after itself/)
  refused(() => apply(site, pages(), [{ do: 'move', section: 'two', after: 'one' }]), /already after "one"/)
  const apart = both((h) => h.replace(parts.three, `<div>${parts.three}</div>`))
  refused(() => apply(site, apart, [{ do: 'move', section: 'three', after: 'one' }]), /same part of the page/)
})

test('fixed sections stay, but something can go after them', () => {
  refused(() => apply(site, pages(), [{ do: 'hide', section: 'top' }]), /"top" is fixed, so nobody can hide it/)
  refused(() => apply(site, pages(), [{ do: 'move', section: 'top', after: 'one' }]), /"top" is fixed, so nobody can move it/)
  assert.ok(apply(site, pages(), [{ ...add, after: 'top' }]))
})

test('HTML in a new text comes out as text', () => {
  const now = apply(site, pages(), [{ ...add, title: { en: '<script>x()</script>', pt: ' a & "b" ' } }])
  assert.match(now.en!, /<h2>&lt;script&gt;x\(\)&lt;\/script&gt;<\/h2>/)
  assert.match(now.pt!, /<h2>a &amp; &quot;b&quot;<\/h2>/)
  assert.match(now.pt!, /<p>Umas palavras<\/p>/)
})

test('a new section gets an id nobody uses in any language', () => {
  const taken = pages({ pt: (h) => h.replace('<footer>', '<footer id="added-1">') })
  const now = apply(site, taken, [add, add])
  for (const l of ['en', 'pt']) assert.deepEqual(now[l]!.match(/<section id="added-\d"/g), ['<section id="added-3"', '<section id="added-2"'])
})

test('a link only goes to a named address or a part of the page', () => {
  const point = (to: string, link = 'go'): Change[] => [{ do: 'link', link, to }]
  const now = apply(site, pages(), point('privacy'))
  assert.match(now.en!, /<a id="go" href="\/privacy">Go/)
  assert.match(now.pt!, /<a id="go" href="\/pt\/privacidade">Go/)
  assert.match(apply(site, pages(), point('#three')).pt!, /<a id="go" href="#three">Go/)
  refused(() => apply(site, pages(), point('https://elsewhere.example')), /booking, privacy or to a "#section", not to "https:\/\/elsewhere/)
  refused(() => apply(site, pages(), point('constructor')), /not to "constructor"/)
  refused(() => apply(site, pages(), point('#nowhere')), /there's no section "nowhere"/)
  refused(() => apply(site, pages(), point('#two')), /already goes there/)
  refused(() => apply(site, pages(), point('booking', 'one')), /there's no link "one"/)
  refused(() => apply(site, both((h) => h.replace('id="book"', 'id="go"')), point('booking')), /more than one link "go"/)
  refused(() => apply(site, both((h) => h.replace('id="go" href="#two"', 'id="go"')), point('booking')), /no address to change/)
})

test('only a section with an id, outside of any other, can be named', () => {
  const now = both((h) => h.replace('<footer>', '<div id="box">x</div><footer>').replace('<p>Third</p>', '<div><section id="inner">Third</section></div>'))
  refused(() => apply(site, now, [{ do: 'hide', section: 'box' }]), /there's no section "box"/)
  refused(() => apply(site, now, [{ do: 'hide', section: 'inner' }]), /there's no section "inner"/)
})

test('a proposal that changes nothing in the end is refused', () => {
  refused(() => apply(site, pages(), [{ do: 'hide', section: 'one' }, { do: 'show', section: 'one' }]), /changes nothing/)
})
