# site-change-gate

A gate for changes to a small website in several languages. A person or a language model proposes a change from a short fixed list, never HTML. Code applies it to every language and compares every page before and after. If the change breaks something in any language, it can't go live.

It comes from my own automation system, where a model could change the website after I tapped "Use it" on a card. Going through it afterwards, I found that the button never looked at the checks, and that the checks only read the English page. This is a rewrite that closes those gaps. **The pottery studio and its pages here are invented.**

## Example

The studio wants its prices off the page.

```console
$ site-change-gate init store examples/studio
v1 is live

$ site-change-gate preview store examples/changes/hide-prices.json
Preview p1, made from v1
  hide "prices"
  point "more" to #studio

ok      pages there: en, pt, es
ok      nothing else changed
PROBLEM link "booking" can't be seen: pt, es
ok      link "privacy" can be seen in every language
ok      every link inside the page leads to something visible
ok      same sections in the same order in every language

p1 can't be used.

$ site-change-gate use store p1
p1 can't be used:
  link "booking" can't be seen: pt, es
```

The English page has a second booking button at the top. The Portuguese and Spanish ones don't, and a look at the English page alone would have said all is well.

Another change, with a new text:

```console
$ site-change-gate preview store examples/changes/gift-cards.json
Preview p2, made from v1
  move "studio" after "welcome"
  add "Gift cards" after "prices"

ok      pages there: en, pt, es
ok      nothing else changed
ok      link "booking" can be seen in every language
ok      link "privacy" can be seen in every language
ok      every link inside the page leads to something visible
ok      same sections in the same order in every language
look    "Gift cards": numbers that aren't on the site today: 12

To put it live: use p2

$ site-change-gate use store p2
v2 is live, made from p2
```

And back again. Asking twice is the same as asking once:

```console
$ site-change-gate undo store v2
v2 was taken back, v1 is live

$ site-change-gate undo store v2
v2 isn't live, v1 is. Nothing was changed

$ site-change-gate versions store
* v1  the site as it was
  v2  from v1: move "studio" after "welcome"; add "Gift cards" after "prices"
```

## How it works

```mermaid
flowchart LR
    P[proposal<br/>hide, show, move, add, link] --> A[applied to<br/>every language]
    L[live version] --> A
    A --> V[preview]
    V --> C{compared with live,<br/>every language}
    C -- problem --> X[can't be used]
    C -- no problem --> H[a person decides]
    H -- use p2 --> C2{checked again}
    C2 --> N[new version is live]
    N -- undo v2 --> L
```

| What went wrong in the original | What happens here |
|---|---|
| "Use it" worked although every page answered with an error | `use` runs the checks itself, on the files that go live ([ADR 004](docs/adr/004-use-checks-again.md)) |
| A tap on an old card published the newest preview | `use` names one preview, made from one version (same) |
| The booking button was gone in two languages, the card said fine | Every check looks at every language ([ADR 003](docs/adr/003-before-and-after-in-every-language.md)) |
| A hidden privacy link counted as there | A link counts if it can be seen and has something to click on (same) |
| "Undo" twice brought the change back, and "2" wasn't always the same version | A version has one name ([ADR 005](docs/adr/005-a-version-has-one-name.md)) |

What gets compared:

- Every page is there, with something to read on it.
- Nothing changed that the proposal doesn't name.
- The links every page needs, such as booking and privacy, can be seen.
- Links inside the page lead to something visible.
- Every language has the same sections in the same order.
- New texts have the same numbers in every language. Numbers that are new to the site, or come in another order, are pointed out.

What was already wrong on the live site is said, but doesn't block. The page is [cut at exact places, not rebuilt](docs/adr/002-the-page-is-cut-not-rebuilt.md), so everything else stays the same to the character.

## With a model

`brief` prints everything a model needs: the sections, the links and the [five kinds of change](docs/adr/001-five-kinds-of-change.md). This tool doesn't call one itself.

```
(site-change-gate brief store; echo "The owner wants: ...") | your-model | site-change-gate preview store -
```

I tried it with a small model (Claude Haiku), once for each of three wishes. "Studio first, and no prices" came back as a valid proposal that would have lost the booking button, and was blocked. A new block came back right in all three languages. "Make the headline bigger and red" isn't possible with the five kinds, and it answered with an empty list.

## Use

```
git clone https://github.com/migueluisoliveira/site-change-gate && cd site-change-gate
npm ci
node src/cli.ts init store examples/studio
```

`init`, `brief`, `preview`, `use`, `undo`, `back` and `versions`. Without a command it lists them. Exit code: 0 done, 1 refused, 2 used wrongly. The web server gets `store/live`.

The folder for `init` holds one HTML file per language and a `site.json`:

| | |
|---|---|
| `address` | the address of the site |
| `pages` | the file for each language |
| `fixed` | sections nobody may hide or move |
| `keep` | links every page needs, for all languages or one for each. Also the only addresses a link can be pointed to |

A section is a `<section>` with an `id`, the same in every language.

Node ≥ 22.18 runs the TypeScript directly, so there's no build step. One runtime package: `parse5` reads the HTML.

## Limits

- **It reads HTML, not the picture.** What a stylesheet or a script hides, moves or covers isn't noticed, so a person should still look at the preview.
- It doesn't read the texts. A wrong translation passes if its numbers are right.
- One page per language.
- It doesn't open addresses, so a booking page that is down isn't noticed.
- `live` is a symbolic link. Tried on macOS and, in CI, Linux.
- Files that the pages use, such as pictures, aren't part of a version.

## Tests

```
npm test   # 48 tests, no network
```

One of them runs every command in the example above and compares what it prints. Another lets ten processes use two previews at the same moment, and one gets through.

To check the tests themselves, I took rules out of the source, one at a time. At first 41 of 385 went unnoticed. Now, with the command line included, it's 11 of 422: guards that another check already covers.

## How this was built

I built and use the original, and this repo is a clean-room rewrite: no code, texts or data were copied. I used Claude Code as a pair programmer.

## License

MIT
