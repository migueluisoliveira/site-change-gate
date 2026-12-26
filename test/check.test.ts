import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apply, type Change } from '../src/change.ts'
import { blocked, compare, type Finding } from '../src/check.ts'
import type { Languages } from '../src/site.ts'
import { booking, both, pages, parts, privacy, site } from './make.ts'

const look = (after: Languages<string>, changes: Change[] = [], before = pages()) => compare(site, before, after, changes)
const not = (found: Finding[], is: Finding['is'] = 'problem') => found.filter((f) => f.is === is).map((f) => f.text)
const made = (changes: Change[], before = pages()) => look(apply(site, before, changes), changes, before)
const add = (en: string, pt: string): Change => ({ do: 'add', after: 'one', title: { en: 'New', pt: 'Novo' }, text: { en, pt } })

test('an ordinary change of every kind has no problem', () => {
  const found = made([{ do: 'hide', section: 'three' }, { do: 'move', section: 'two', after: 'top' }, add('Some words', 'Umas palavras'), { do: 'link', link: 'go', to: 'booking' }])
  assert.deepEqual(found.map((f) => f.is), ['ok', 'ok', 'ok', 'ok', 'ok', 'ok'])
})

test('a page that is empty or gone is a problem, not an all fine', () => {
  assert.deepEqual(not(look({ en: '', pt: '' })), ['nothing to read on the page: en, pt'])
  assert.deepEqual(not(look({ en: pages().en! })), ['nothing to read on the page: pt'])
  assert.deepEqual(not(look(pages({ pt: (h) => h.replace('<body>', '<body hidden>') }))), ['nothing to read on the page: pt'])
  assert.deepEqual(not(look(pages({ pt: () => '<html><head><title>Error</title></head><body><script>x</script></body></html>' }))), ['nothing to read on the page: pt'])
})

test('a booking button missing in one language is found, though English is fine', () => {
  const before = pages({ en: (h) => h.replace('<h1>', booking.replace(' id="book"', '') + '<h1>') })
  const found = made([{ do: 'hide', section: 'two' }, { do: 'link', link: 'go', to: '#three' }], before)
  assert.deepEqual(not(found), [`link "booking" can't be seen: pt`])
  assert.deepEqual(not(found, 'before'), [])
})

test('a link nobody can see does not count as there', () => {
  const link = privacy.en
  const hidden: [string, string][] = [
    ['hidden', link.replace('<a', '<a hidden')],
    ['in something hidden', `<div hidden><p>${link}</p></div>`],
    ['display: none', `<div style="color:red; display : none">${link}</div>`],
    ['visibility: hidden', `<div style="visibility:hidden">${link}</div>`],
    ['hidden, with a label', '<a hidden href="/privacy" aria-label="Privacy"></a>'],
    ['no address', '<a>Privacy</a>'],
    ['an empty thing inside', '<a href="/privacy"><b></b></a>'],
    ['nothing to click on', '<a href="/privacy"> </a>'],
    ['only a hidden picture', '<a href="/privacy"><img hidden src="x.png"></a>'],
    ['in a comment', `<!-- ${link} -->`],
    ['in a script', `<script>'${link}'</script>`],
    ['not a link', '<span href="/privacy">Privacy</span>'],
    ['another address', '<a href="/privacy-old">Privacy</a>'],
    ['broken address', '<a href="https://">Privacy</a>'],
  ]
  for (const [name, html] of hidden) assert.ok(not(look(pages({ en: (h) => h.replace(link, html) }))).includes(`link "privacy" can't be seen: en`), name)
  for (const html of ['<a href="https://shop.example/privacy">P</a>', '<a href="/privacy"><img src="x.png"></a>', '<a href="/privacy" aria-label="Privacy"></a>', '<a href="/privacy"><svg></svg></a>'])
    assert.ok(look(pages({ en: (h) => h.replace(link, html) })).some((f) => f.is === 'ok' && f.text.startsWith('link "privacy"')), html)
})

test('what was already wrong is said, and does not block', () => {
  const before = pages({ pt: (h) => h.replace(privacy.pt, '').replace('href="#two"', 'href="#gone"').replace(parts.top, '').replace(parts.three, parts.top + parts.three) })
  const found = made([{ do: 'hide', section: 'three' }], before)
  assert.deepEqual(not(found), [])
  assert.deepEqual(not(found, 'before'), [`link "privacy" can't be seen: pt`, 'links that lead nowhere: pt #gone', "the languages don't show the same sections in the same order"])
  assert.equal(blocked(found), false)
})

test('an old mistake in one language does not hide a new one in the other', () => {
  const before = pages({ pt: (h) => h.replace(privacy.pt, '') })
  const found = look(pages({ en: (h) => h.replace(privacy.en, ''), pt: (h) => h.replace(privacy.pt, '') }), [], before)
  assert.ok(not(found).includes(`link "privacy" can't be seen: en`))
  assert.deepEqual(not(found, 'before'), [`link "privacy" can't be seen: pt`])
})

test('a link to a part of the page that is gone or hidden leads nowhere', () => {
  assert.ok(not(made([{ do: 'hide', section: 'two' }])).includes('links that lead nowhere: en #two, pt #two'))
  const with_ = (href: string) => both((h) => h.replace('<h1>', `<a href="${href}">x</a><h1>`))
  for (const href of ['#', '#top', '#three', '/other#gone']) assert.deepEqual(not(look(with_(href), [], with_(href)), 'before'), [], href)
  const noTop = (h: string) => h.replace('id="top"><h1>', 'id="up"><a href="#top">x</a><h1>')
  assert.deepEqual(not(look(both(noTop), [], both(noTop)), 'before'), [])
  const accent = (h: string) => h.replace('<h1>', '<a href="#pre%C3%A7os">x</a><h1 id="preços">')
  assert.deepEqual(not(look(both(accent), [], both(accent)), 'before'), [])
  assert.deepEqual(not(look(with_('#50%'), [], with_('#50%')), 'before'), ['links that lead nowhere: en #50%, pt #50%'])
})

test('whatever no change named has to be the same', () => {
  const hide: Change[] = [{ do: 'hide', section: 'three' }]
  const good = apply(site, pages(), hide).pt!
  const wrong = (pt: string, changes = hide) => not(look({ en: apply(site, pages(), changes).en!, pt }, changes))
  assert.deepEqual(wrong(good), [])
  assert.ok(wrong(good.replace('20 euros', '10 euros')).includes('pt: changed without being named: "one"'))
  assert.ok(wrong(good.replace('Third', 'Fourth')).includes('pt: changed without being named: "three"'))
  assert.ok(wrong(good.replace('<section id="one"', '<section hidden id="one"')).includes('pt: changed without being named: "one"'))
  assert.ok(wrong(good.replace('href="#two"', 'href="#three"')).includes('pt: changed without being named: "one"'))
  assert.ok(wrong(good.replace('<script>count("visit")</script>', '')).includes('pt: something outside the sections changed'))
  assert.ok(wrong(good.replace(parts.one, '')).includes('pt: gone: "one"'))
  assert.ok(wrong(good.replace(parts.one, parts.one + parts.one)).includes('pt: a section is there twice'))
  assert.ok(wrong(good.replace(parts.one, '').replace(parts.two, parts.two + parts.one)).includes('pt: sections nobody named changed places'))
  assert.ok(wrong(good.replace('</main>', '<section id="extra">Buy now</section></main>')).includes("pt: the new sections aren't the ones in the proposal"))
  assert.ok(!wrong(good.replace(parts.one, '')).includes('pt: sections nobody named changed places'))
  const loose = (words: string) => both((h) => h.replace('</main>', `<p>${words}</p></main>`))
  assert.ok(not(look(loose('Closed'), [], loose('Open'))).includes('en: something outside the sections changed'))
  // A move may only move, and a hide may only hide.
  const move: Change[] = [{ do: 'move', section: 'three', after: 'top' }]
  assert.ok(wrong(apply(site, pages(), move).pt!.replace('<section id="three"', '<section hidden id="three"'), move).includes('pt: changed without being named: "three"'))
  assert.ok(wrong(apply(site, pages(), [...hide, ...move]).pt!).includes('pt: sections nobody named changed places'))
  const link: Change[] = [{ do: 'link', link: 'go', to: 'booking' }]
  assert.ok(wrong(apply(site, pages(), link).pt!.replace('>Go<', '>Stop<'), link).includes('pt: changed without being named: "one"'))
})

test('a new section has to say what the proposal says, in its own language', () => {
  const changes = [add('Some words', 'Umas palavras')]
  const now = apply(site, pages(), changes)
  assert.deepEqual(not(look(now, changes)), [])
  assert.deepEqual(not(look({ ...now, pt: now.pt!.replace('Umas palavras', 'Some words') }, changes)), ["pt: the new sections aren't the ones in the proposal"])
})

test('several new sections can come in any order', () => {
  assert.deepEqual(not(made([add('B words', 'B palavras'), add('A words', 'A palavras')])), [])
  assert.deepEqual(not(made([add('A words', 'A palavras'), add('B words', 'B palavras')])), [])
})

test('a page without line breaks can get a new section too', () => {
  const flat = both((h) => h.replace(/\n/g, ''))
  assert.deepEqual(not(made([add('Some words', 'Umas palavras')], flat)), [])
})

test('sections in another order in one language are a problem', () => {
  const changes: Change[] = [{ do: 'move', section: 'three', after: 'top' }]
  const now = apply(site, pages(), changes)
  assert.deepEqual(not(look({ en: now.en!, pt: pages().pt! }, changes)), ["the languages don't show the same sections in the same order"])
  const hidden = pages({ pt: (h) => h.replace('id="three"', 'hidden id="three"') })
  assert.equal(not(look(hidden, [], hidden), 'before').length, 1)
})

test('numbers have to be the same in every language, and new ones are pointed out', () => {
  const swapped = made([add('5 bowls for 20 euros', '20 taças por 5 euros')])
  assert.deepEqual(not(swapped), [])
  assert.ok(not(swapped, 'look').includes('"New": the numbers in pt come in another order than in en'))
  assert.deepEqual(not(made([add('Only 20 euros', 'Só 25 euros')])), ['"New": the numbers in pt aren\'t the ones in en'])
  assert.deepEqual(not(made([add('Only 20 euros', 'Só 25 euros')]), 'look'), [])
  assert.deepEqual(not(made([add('Only 20 euros', 'Só vinte euros')])), ['"New": the numbers in pt aren\'t the ones in en'])
  assert.deepEqual(not(made([add('Only 1,5 euros', 'Só 1.5 euros')])), [])
  assert.deepEqual(not(made([add('Only 20 euros, 30 and 30 days', 'Só 20 euros, 30 e 30 dias')]), 'look'), [`"New": numbers that aren't on the site today: 30`])
})

test('the same text in two languages is pointed out, not blocked', () => {
  const found = made([add('Some words', 'Some  words')])
  assert.deepEqual(not(found), [])
  assert.deepEqual(not(found, 'look'), ['"New": pt has the same text as another language, so maybe it isn\'t translated'])
})
