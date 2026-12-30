#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
const file = path.join(__dirname, 'scenario.json')
const scenario = JSON.parse(fs.readFileSync(file, 'utf8'))
const args = process.argv.slice(2)
if (args.join(' ') === 'auth status --json') {
  console.log(JSON.stringify({ loggedIn: !scenario.claudeLoggedOut, authMethod: 'claude.ai' }))
} else if (args.join(' ') === 'auth login') {
  if (scenario.failLogin) process.exit(1)
  if (scenario.waitLogin) setInterval(() => {}, 1000)
  else fs.writeFileSync(file, JSON.stringify({ ...scenario, claudeLoggedOut: false }))
} else if (args.includes('--print')) {
  const raw = fs.readFileSync(0, 'utf8')
  if (scenario.followUp && JSON.parse(raw.trim().split('\n').at(-1)).followUp)
    Object.assign(scenario, scenario.followUp)
  const schema = JSON.parse(args[args.indexOf('--json-schema') + 1])
  // The plan is compared sentence by sentence next to the main analysis.
  const comparing = schema.properties.results
  if (comparing) {
    const { requirements } = JSON.parse(raw.trim().split('\n').at(-1))
    const blank = { same: 0, title: '', actual: '', condition: '', check: '', evidence: '', note: '' }
    scenario.answer = {
      results: requirements.map(({ number }) => ({ ...blank, number, verdict: 'unclear' })),
    }
  } else
    fs.writeFileSync(
      path.join(__dirname, 'request.json'),
      JSON.stringify({ args, raw, schema, cwd: process.cwd() }),
    )
  if (scenario.wait) setInterval(() => {}, 1000)
  else if (scenario.error) console.log(JSON.stringify({ is_error: true, result: scenario.error }))
  else if (scenario.malformed) console.log('{')
  else
    console.log(
      JSON.stringify({
        subtype: 'success',
        structured_output: scenario.answer || { reply: 'Claude 답변입니다.' },
      }),
    )
} else process.exit(1)
