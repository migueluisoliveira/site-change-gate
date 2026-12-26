import type { Languages, Site } from '../src/site.ts'

export const site: Site = {
  address: 'https://shop.example',
  pages: { en: 'en.html', pt: 'pt.html' },
  fixed: ['top'],
  keep: { booking: 'https://book.example/x', privacy: { en: '/privacy', pt: '/pt/privacidade' } },
}

const booking = '<a id="book" href="https://book.example/x">Book</a>'
const parts = {
  top: '<section id="top"><h1>Hello</h1></section>',
  one: '<section id="one" class="wide"><p>First, 20 euros</p><a id="go" href="#two">Go</a></section>',
  two: `<section id="two"><p>Second</p>${booking}</section>`,
  three: '<section id="three"><p>Third</p></section>',
}
export const privacy = { en: '<a href="/privacy">Privacy</a>', pt: '<a href="/pt/privacidade">Privacidade</a>' }

export const page = (language: 'en' | 'pt', change: (html: string) => string = (h) => h): string =>
  change(`<!doctype html>
<html><head><title>Shop</title><script>count("visit")</script></head>
<body><main>
${Object.values(parts).join('\n')}
</main>
<footer>${privacy[language]}</footer></body></html>
`)

export const pages = (change: { en?: (h: string) => string; pt?: (h: string) => string } = {}): Languages<string> => ({ en: page('en', change.en), pt: page('pt', change.pt) })
export const both = (change: (h: string) => string) => pages({ en: change, pt: change })
export { booking, parts }
