import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')

function start(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), 'gate-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const run = (args: string[], input = '') => {
    const { status, stdout, stderr } = spawnSync(process.execPath, ['src/cli.ts', ...args], { cwd: root, encoding: 'utf8', input })
    return { status, out: stdout, err: stderr }
  }
  return { store: join(dir, 'store'), run }
}

test('the README shows what the tool really prints', (t) => {
  const { store, run } = start(t)
  const readme = readFileSync(join(root, 'README.md'), 'utf8')
  const shown = [...readme.matchAll(/```console\n([\s\S]*?)```/g)].map((m) => m[1]!).join('').split(/^\$ /m).slice(1)
  assert.ok(shown.length > 5)
  for (const block of shown) {
    const [line, ...rest] = block.split('\n')
    const args = line!.split(' ').slice(1).map((a) => (a === 'store' ? store : a))
    const { out, err } = run(args)
    assert.equal((out + err).trim(), rest.join('\n').trim(), line)
  }
})

test('exit codes: 0 done, 1 refused, 2 used wrongly', (t) => {
  const { store, run } = start(t)
  assert.equal(run(['init', store, 'examples/studio']).status, 0)
  assert.equal(run(['init', store, 'examples/studio']).status, 1)
  assert.equal(run(['preview', store, 'examples/changes/hide-prices.json']).status, 1)
  assert.equal(run(['preview', store, '-'], 'not a list').status, 1)
  assert.equal(run(['preview', store, 'examples/changes/gift-cards.json']).status, 0)
  assert.equal(run(['use', store, 'p1']).status, 1)
  assert.equal(run(['use', store, 'p2']).status, 0)
  assert.equal(run(['preview', store, 'nofile.json']).status, 2)
  for (const wrong of [[], ['jump', store], ['toString', store], ['use', store], ['versions', store, 'x']]) {
    const r = run(wrong)
    assert.equal(r.status, 2)
    assert.match(r.err, /site-change-gate init <store> <folder>/)
  }
})

test('the brief names what can be changed, and holds no HTML', (t) => {
  const { store, run } = start(t)
  run(['init', store, 'examples/studio'])
  assert.match(run(['preview', store, 'examples/changes/gift-cards.json']).out, /To put it live: use p1/)
  run(['use', store, 'p1'])
  run(['preview', store, '-'], '[{"do":"hide","section":"added-1"}]')
  assert.equal(run(['use', store, 'p2']).out, 'v3 is live, made from p2\n')
  const { out } = run(['brief', store])
  assert.match(out, /every change goes to all of them: en, pt, es/)
  assert.match(out, /- welcome \(fixed\): Make your first bowl/)
  assert.match(out, /- added-1 \(hidden\): Gift cards Give four evenings/)
  assert.match(out, /- more: "See the prices", now #prices/)
  assert.match(out, /"to" is "booking", "privacy" or a section, such as "#welcome"/)
  assert.doesNotMatch(out, /<\w/)
})
