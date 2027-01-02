#!/usr/bin/env node
// Simulate the CLI process, not the application's parser or IPC.
const fs = require('node:fs')
const path = require('node:path')
const scenario = JSON.parse(fs.readFileSync(path.join(__dirname, 'scenario.json'), 'utf8'))
const args = process.argv.slice(2)
if (args.join(' ') === 'login status') {
  if (scenario.loggedOut) process.exit(1)
  console.error(scenario.account || 'Logged in using ChatGPT')
  process.exit(0)
}
if (args.join(' ') === 'login') {
  fs.writeFileSync(
    path.join(__dirname, 'scenario.json'),
    JSON.stringify({ ...scenario, loggedOut: false }),
  )
  process.exit(0)
}
const raw = fs.readFileSync(0, 'utf8')
if (scenario.followUp && JSON.parse(raw.trim().split('\n').at(-1)).followUp)
  Object.assign(scenario, scenario.followUp)
if (args.includes('image_generation')) {
  const sid = require('node:crypto').randomUUID()
  const reference = args.includes('--image')
    ? fs.readFileSync(args[args.indexOf('--image') + 1]).toString('base64')
    : null
  fs.writeFileSync(
    path.join(__dirname, 'request.json'),
    JSON.stringify({ args, raw, reference, cwd: process.cwd() }),
  )
  console.log(JSON.stringify({ type: 'thread.started', thread_id: sid }))
  if (scenario.wait) {
    setInterval(() => {}, 1000)
    return
  }
  if (scenario.error) {
    console.log(JSON.stringify({ type: 'turn.failed', error: { message: scenario.error } }))
    process.exitCode = 1
    return
  }
  if (scenario.image) {
    const home = path.join(process.env.CODEX_HOME, 'generated_images', sid)
    fs.mkdirSync(home, { recursive: true })
    fs.writeFileSync(path.join(home, 'example.png'), Buffer.from(scenario.image, 'base64'))
  }
  console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: 'DONE' } }))
  return
}
// One answer after another, for a flow that asks the AI again by itself.
if (scenario.answers) {
  scenario.answer = scenario.answers.shift()
  fs.writeFileSync(path.join(__dirname, 'scenario.json'), JSON.stringify(scenario))
}
const schema = JSON.parse(fs.readFileSync(args[args.indexOf('--output-schema') + 1], 'utf8'))
const role = ['designs', 'flows', 'reviews'].find((name) => schema.properties[name])
if (role) {
  const { plannedUI } = JSON.parse(raw.trim().split('\n').at(-1))
  fs.appendFileSync(
    path.join(__dirname, 'agents.jsonl'),
    JSON.stringify({ role, ids: plannedUI.map((p) => p.id), at: Date.now() }) + '\n',
  )
  scenario.answer = {
    [role]: plannedUI.map(({ id, kind, label }, index) => {
      if (role === 'flows') return { id, action: '열기', result: label + ' 표시', exception: '빈 상태' }
      if (role === 'reviews') return { id, verdict: 'accept', note: '명세와 일치합니다.' }
      return {
        id,
        design: scenario.design || {
          kind,
          summary: label,
          sections: [
            {
              title: label,
              format: 'list',
              description: '설명',
              items: [{ name: label, detail: '상세', tag: '예시' }],
            },
          ],
        },
      }
    }),
  }
  if (scenario.latency) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, scenario.latency)
}
// The plan is compared sentence by sentence next to the main analysis.
const comparing = schema.properties.results
if (comparing) {
  const { requirements } = JSON.parse(raw.trim().split('\n').at(-1))
  fs.appendFileSync(path.join(__dirname, 'compare.jsonl'), JSON.stringify({ raw }) + '\n')
  const blank = { same: 0, title: '', actual: '', condition: '', check: '', evidence: '', note: '' }
  scenario.answer = {
    results: requirements.flatMap(({ number, text }) => {
      const found = (scenario.compare || []).find((c) => text.includes(c.text))
      if (found?.omit) return []
      const { text: _, ...v } = found || {}
      return [{ ...blank, number, verdict: 'unclear', ...v }]
    }),
  }
}
if (!role && !comparing)
  fs.writeFileSync(
    path.join(__dirname, 'request.json'),
    JSON.stringify({ args, raw, schema, cwd: process.cwd() }),
  )
// A large project is analyzed in parts and then reviewed.
if (schema.properties.changes) scenario.answer = scenario.review
const query = scenario.parts && JSON.parse(raw.trim().split('\n').at(-1))
if (query?.part)
  scenario.answer = {
    ...scenario.answer,
    ...scenario.parts[query.part.files.join().match(/src\/(\w+)\//)?.[1]],
  }
const emit = (obj) => process.stdout.write(JSON.stringify(obj) + '\n')
emit({ type: 'item.started', item: { type: 'command_execution' } })
if (scenario.wait) {
  setInterval(() => {}, 1000)
} else if (scenario.error) {
  emit({ type: 'turn.failed', error: { message: scenario.error } })
  process.exitCode = 1
} else {
  const answer = scenario.answer || { reply: '화면을 확인했어요.' }
  const text = scenario.malformed ? '{' : JSON.stringify(answer)
  const message = JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text } })
  process.stdout.write('non-json diagnostic\n' + message.slice(0, 23))
  setImmediate(() => process.stdout.write(message.slice(23) + (scenario.noEol ? '' : '\n')))
}
