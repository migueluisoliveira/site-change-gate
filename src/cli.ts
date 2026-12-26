#!/usr/bin/env node
import { readFileSync } from 'node:fs'
import { brief } from './brief.ts'
import { Refused } from './site.ts'
import { back, describe, init, live, preview, undo, use, versions } from './store.ts'

const usage = `site-change-gate init <store> <folder>             starts with the site in this folder, as v1
site-change-gate brief <store>                     what can be changed, and how to ask for it (for a model or a person)
site-change-gate preview <store> <changes.json|->  makes a preview and compares it with the live site
site-change-gate use <store> <p1>                  puts a preview live, if nothing is wrong with it
site-change-gate undo <store> <v2>                 takes this version back, if it's the live one
site-change-gate back <store> <v1>                 puts any version live
site-change-gate versions <store>                  every version`

const signs = { ok: 'ok      ', problem: 'PROBLEM ', before: 'before  ', look: 'look    ' }
const say = (line: string) => console.log(line)

const commands: Record<string, { needs: number; run: (store: string, what: string) => boolean | void }> = {
  init: { needs: 2, run: (store, folder) => say(`${init(store, folder)} is live`) },
  brief: { needs: 1, run: (store) => say(brief(store)) },
  preview: {
    needs: 2,
    run: (store, file) => {
      const card = preview(store, readFileSync(file === '-' ? 0 : file, 'utf8'))
      say(`Preview ${card.name}, made from ${card.from}`)
      for (const c of card.changes) say(`  ${describe(c)}`)
      say('')
      for (const f of card.findings) say(`${signs[f.is]}${f.text}`)
      say(card.open ? `\nTo put it live: use ${card.name}` : `\n${card.name} can't be used.`)
      return card.open
    },
  },
  use: { needs: 2, run: (store, name) => say(`${use(store, name)} is live, made from ${name}`) },
  undo: { needs: 2, run: (store, name) => say(`${name} was taken back, ${undo(store, name)} is live`) },
  back: { needs: 2, run: (store, name) => say(`${back(store, name)} is live`) },
  versions: {
    needs: 1,
    run: (store) => {
      const now = live(store)
      for (const v of versions(store)) say(`${v.name === now ? '*' : ' '} ${v.name}  ${v.from ? `from ${v.from}: ` : ''}${v.summary}`)
    },
  },
}

const [name, ...args] = process.argv.slice(2)
const command = Object.hasOwn(commands, name ?? '') ? commands[name!] : undefined
if (!command || args.length !== command.needs) {
  console.error(usage)
  process.exitCode = 2
} else {
  try {
    process.exitCode = command.run(args[0]!, args[1]!) === false ? 1 : 0
  } catch (error) {
    console.error((error as Error).message)
    process.exitCode = error instanceof Refused ? 1 : 2
  }
}
