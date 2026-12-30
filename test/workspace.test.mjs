import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fixture } from './fixtures.mjs'
import { analyze, feature, projectFrom } from '../desktop/analyze.mjs'
import { prepare, promptFor } from '../desktop/agent.mjs'
import { secret, inventory } from '../desktop/discovery.mjs'
import { codexImagePrompt } from '../desktop/image-cli.mjs'
import { savePortable } from '../desktop/portable.mjs'
import { mirror, redact, REDACTED } from '../desktop/workspace.mjs'
import { planLines, requirementsOf } from '../desktop/compare.mjs'
import { tokensOf } from '../desktop/usage.mjs'
import {
  ordinary,
  others,
  passwords,
  unseen,
  unseenOrdinary,
  values,
  variants,
} from './secret-forms.mjs'

// Assembled here, so that no scanner mistakes this file for a leak.
const key = 'sk-' + 'proj-' + 'abcd1234'.repeat(3)
test('redaction · values disappear while ordinary code stays editable', () => {
  for (const [line, kept] of [
    ['OPENAI_API_KEY=' + key, 'OPENAI_API_KEY='],
    ['DB_PASSWORD=hunter2hunter', 'DB_PASSWORD='],
    ["const dbPassword = 'hunter2hunter'", 'const dbPassword = '],
    ['"client_secret": "abcdef1234"', '"client_secret": '],
    ['postgres://admin:hunter2@db/app', 'postgres://admin:'],
    ["CREATE USER app WITH PASSWORD 'hunter2hunter';", 'CREATE USER app WITH PASSWORD '],
    ['fetch(url, "' + key + '")', 'fetch(url, '],
  ]) {
    const safe = redact(line)
    assert.ok(safe.includes(REDACTED) && safe.startsWith(kept), safe)
    assert.doesNotMatch(safe, /hunter2|abcd/)
    if (!line.startsWith('fetch')) assert.ok(secret.test(line), line)
  }
  for (const line of [
    '<input type="password" name="password">',
    'const token = await getToken()',
    'apiKey: process.env.API_KEY,',
    'password: "비밀번호를 입력하세요"',
    'STORAGE_KEY = "bookshop-items"',
    'const header = `Bearer ${token}`',
  ])
    assert.equal(redact(line), line)
})
const sentences = [
  '관리자 비밀번호는 X 입니다',
  '비밀번호는 X입니다',
  '로그인 암호는 X로 설정했습니다.',
  'My password is X.',
  'The admin password was changed to X.',
  'Use X as your password.',
  '비밀번호: X',
  '- **비밀번호**: `X`',
  '{"비밀번호":"X","권한":"관리자"}',
  '계정 admin / 비밀번호 X',
  '비번은 X야',
  '패스워드는 "X"예요',
  '비밀번호를 X로 바꿔줘',
  '비밀번호 X로 로그인해줘',
  '비밀번호란에 X를 입력하면',
  '비밀번호가 X인 계정',
  'X를 비밀번호로 써줘',
  'password: X',
  'Log in with password X',
  '비밀번호는 X. 이걸로 로그인해',
  '비밀번호(X)',
  '비밀번호가 X인데 로그인이 안 돼',
  '비밀번호 기본값은 X',
]
test('redaction · a password written in a sentence disappears, the sentence stays', () => {
  for (const form of sentences)
    for (const value of ['DummyOnly!79120Qz', 'hunter42', '1234', 'p@ssword', "a'b!c123", 'X9#k$L^2']) {
      const line = form.replace('X', () => value)
      const safe = redact(line)
      assert.equal(safe, form.replace('X', REDACTED), line)
      assert.ok(secret.test(line), line)
      assert.equal(redact(safe), safe)
    }
  // Plain letters count only where the sentence says that the word is the password.
  assert.equal(redact('비밀번호는 monkey입니다'), '비밀번호는 ' + REDACTED + '입니다')
})
test('redaction · a value that can only be a password disappears wherever the sentence puts it', () => {
  for (const form of [
    '비밀번호는 아래와 같습니다: X',
    '비밀번호 바꿨어. X야',
    '비밀번호 바꿔줘 X로',
    '비번X',
    '로그인할 때 X라는 비밀번호를 써',
    'password should be X',
    'password - X',
  ])
    assert.equal(redact(form.replace('X', 'Zeta77#moon')), form.replace('X', REDACTED))
})
test('redaction · sentences and code about passwords stay as written', () => {
  for (const line of [
    '비밀번호는 8자 이상입니다',
    '비밀번호는 8~20자입니다',
    '비밀번호: 8~20자',
    '비밀번호: 1000자 이하',
    '비밀번호는 필수입니다',
    '비밀번호는 SHA-256으로 저장합니다',
    '비밀번호는 bcrypt로 해시합니다',
    '암호화는 AES-256-GCM으로 설정했습니다',
    '비밀번호는 null입니다',
    '비밀번호를 3회 틀리면 잠깁니다',
    '비밀번호 입력창을 320px로 변경해줘',
    '비밀번호 확인 버튼을 #7f52db로 바꿔줘',
    '비밀번호 재설정 링크는 24시간 동안 유효합니다',
    '사용자는 비밀번호 없이 OAuth2로 로그인합니다',
    '비밀번호: ${password1}',
    "'비밀번호: ' + form.password1",
    '문장형 비밀번호(AB-12)를 확인합니다',
    '비밀번호 찾기 페이지를 step2에 추가해줘',
    '비밀번호 확인 문구를 빨간색(#e5484d)으로 바꿔줘',
    '비밀번호는 서버에서 bcrypt 12 rounds로 해시합니다',
    '비밀번호 화면은 src/pages/Login2.jsx에 있습니다',
    '비밀번호 재설정은 v1.2에서 추가됐습니다',
    '비밀번호가 일치하지 않으면 401을 반환합니다',
  ]) {
    assert.equal(redact(line), line)
    assert.ok(!secret.test(line), line)
  }
  // The analysis already skips lines that contain the English word.
  for (const line of [
    'Your password is required.',
    'The password is at least 8 characters',
    'password is 8-20 characters long',
    'The password is stored as SHA-256.',
    'Set the password to expire after 30 days',
    'password: z.string().min(8),',
    'password: form.value1,',
    "const plans = [{name:'Free',password:1},{name:'Team',password:3}]",
  ])
    assert.equal(redact(line), line)
})
test('redaction · no shared record or AI request carries a password from a sentence', async (t) => {
  for (const [i, form] of sentences.entries()) {
    const value = 'DummyOnly!' + (79120 + i) + 'Qz'
    const text = form.replace('X', value)
    const { root, write } = fixture(t)
    write('index.html', '<h1>저장</h1><button id="b">저장</button>')
    write('app.js', 'const keepControl = 7\n// ' + text + '\n')
    const p = projectFrom(root, await analyze(root))
    p.goal = '저장 ' + text
    const f = feature({
      title: '저장',
      condition: '저장할 수 있다 ' + text,
      screen: p.selected,
      files: ['index.html'],
      check: '확인 ' + text,
    })
    f.plan = '결정 ' + text
    f.prototype = { title: text }
    f.messages = [{ who: 'user', text: '이전 질문 ' + text }]
    p.features.push(f)
    p.focus = f.id
    const { request } = inventory(p)
    const prototype = promptFor(p, 'prototype', text, f)
    f.prototype = undefined
    savePortable(p)
    const records = fs
      .readdirSync(path.join(root, '.aide'), { recursive: true })
      .filter((name) => name.endsWith('.json'))
      .map((name) => fs.readFileSync(path.join(root, '.aide', name), 'utf8'))
      .join('\n')
    const copy = mirror(p)
    const source = fs.readFileSync(path.join(copy.root, 'app.js'), 'utf8')
    copy.remove()
    const outputs = {
      records,
      chat: promptFor(p, 'chat', '요청 ' + text, f, '#b'),
      prototype,
      analysis: JSON.stringify(request),
      source,
      image: codexImagePrompt('배너 ' + text, false, '1:1'),
    }
    for (const [name, output] of Object.entries(outputs))
      assert.ok(!output.includes(value), name + ' · ' + form)
    assert.ok(records.includes('저장') && outputs.chat.includes('요청 '))
    assert.ok(source.includes('keepControl') && outputs.analysis.includes('keepControl'))
  }
})
// Everything that leaves the app for a text that is in the goal, a condition, a check, a
// message, a plan document and the source.
async function sentFor(t, text) {
  const { root, write } = fixture(t)
  write('index.html', '<h1>저장</h1><button id="b">저장</button><script src="app.js"></script>')
  write(
    'app.js',
    'const keepControl = 7\n/*\n' + text + '\n*/\nexport function saveNote() { return keepControl }\n',
  )
  write('README.md', '# 저장\n\n- 저장 버튼을 누르면 저장한다.\n\n' + text + '\n')
  const p = projectFrom(root, await analyze(root))
  p.goal = '목표 ' + text
  const f = feature({
    title: '저장',
    condition: '저장할 수 있다 ' + text,
    screen: p.selected,
    files: ['index.html'],
    check: '확인 ' + text,
  })
  f.plan = '결정 ' + text
  f.messages = [{ who: 'user', text: '이전 ' + text }]
  p.features.push(f)
  p.focus = f.id
  savePortable(p)
  const records = fs
    .readdirSync(path.join(root, '.aide'), { recursive: true })
    .filter((name) => name.endsWith('.json'))
    .map((name) => fs.readFileSync(path.join(root, '.aide', name), 'utf8'))
    .join('\n')
  const copy = mirror(p)
  const source = ['app.js', 'README.md']
    .map((name) => fs.readFileSync(path.join(copy.root, name), 'utf8'))
    .join('\n')
  copy.remove()
  const requests = Object.fromEntries(
    ['chat', 'ask', 'edit', 'plan', 'prototype'].map((kind) => [
      kind,
      promptFor(p, kind, '요청 ' + text, f, '#b'),
    ]),
  )
  return {
    records,
    ...requests,
    analysis: JSON.stringify([inventory(p, true).request, inventory(p).request]),
    plans: JSON.stringify([requirementsOf(p), planLines(p)]),
    source,
    image: codexImagePrompt('배너 ' + text, false, '1:1'),
  }
}
test('redaction · every form in the quality rubric is hidden on all three ways out', async (t) => {
  assert.equal(passwords.length, 24)
  assert.equal(others.length, 24)
  for (const [text, value] of [...passwords, ...others, ...variants, ...unseen]) {
    const sent = await sentFor(t, text)
    for (const [name, output] of Object.entries(sent))
      assert.ok(!output.includes(value), name + ' · ' + text)
    assert.ok(sent.records.includes('저장') && sent.source.includes('keepControl'))
    assert.ok(sent.chat.includes('요청 ') && sent.image.includes('배너 '))
  }
})
// Lines people made up without knowing the rules: the ones two evaluators wrote in the fourth
// quality review and others written the same way.
const lines = JSON.parse(fs.readFileSync(new URL('./secret-lines.json', import.meta.url), 'utf8'))
test('redaction · made-up lines lose the value and plain lines stay as written on all three ways out', async (t) => {
  for (const [text, value] of lines.hidden) {
    const safe = redact(text)
    assert.ok(safe.includes(REDACTED) && !safe.includes(value), text)
    assert.equal(redact(safe), safe, text)
  }
  for (const text of lines.plain) assert.equal(redact(text), text)
  const every = (list, n) => list.filter((_, i) => i < 20 || i % n === 0)
  await Promise.all(
    every(lines.hidden, 24).map(async ([text, value]) => {
      const sent = await sentFor(t, text)
      for (const [name, output] of Object.entries(sent))
        assert.ok(!output.includes(value), name + ' · ' + text)
    }),
  )
  await Promise.all(
    every(lines.plain, 24).map(async (text) => {
      const sent = await sentFor(t, text)
      const json = JSON.stringify(text).slice(1, -1)
      for (const name of ['chat', 'source', 'image', 'records'])
        assert.ok(sent[name].includes(text) || sent[name].includes(json), name + ' · ' + text)
    }),
  )
})
test('redaction · a value next to a name for a password is hidden whatever it looks like', () => {
  for (const [text, value] of [...passwords, ...variants, ...unseen]) {
    const safe = redact(text)
    assert.ok(safe.includes(REDACTED) && !safe.includes(value), text)
    assert.equal(redact(safe), safe, text)
    assert.ok(secret.test(text), text)
  }
  for (const line of [...ordinary, ...unseenOrdinary]) assert.equal(redact(line), line)
  // A bracket, a comma or another symbol does not end a value halfway.
  for (const value of values)
    for (const form of [
      '비밀번호: X',
      "pass: 'X'",
      'DB_PASS=X',
      '--password X',
      '테스트 계정 test / X',
    ]) {
      const safe = redact(form.replace('X', () => value))
      for (let i = 0; i + 4 <= value.length; i++) assert.ok(!safe.includes(value.slice(i, i + 4)), safe)
    }
})
const keyForms = [
  'API 키는 X입니다',
  'API 키: X',
  '- **API 키**: `X`',
  '| API 키 | X |',
  '액세스 토큰은 X이고 만료는 내일',
  'API 키를 X로 바꿔줘',
  'X를 API 키로 써줘',
  '배포할 때 OPENAI_API_KEY=X 로 실행해',
  'api key: X',
  'x-api-key: X',
  'KEY=X',
  '발급받은 키는 X입니다',
  'https://example.test/v1?key=X&page=1',
  'const MAP_KEY = "X"',
  '<meta name="map-key" content="X">',
  "headers.set('x-map-key', 'X')",
  'The API key is X.',
  'Use X as the api key',
  'curl -H "Authorization: Token" 에 token=X 를 넣어',
]
// None has a known prefix: hexadecimal, mixed letters, a UUID and a base64 value.
const keys = [
  '9f86d081884c7d659a2feaa0c55ad015',
  'Zq7LmT2vXc9RbN4wKd8HsY3f',
  '3f2b8c1e-7d44-4a90-b6f1-0c9e5d7a2b18',
  'q8Zr+T1vN/5xWc0PjL7mYk2EuA4dHs9B',
  'QwErTyKmPaLsDkFjGhZxCvBn',
]
const pem = ['BEGIN', 'END'].map((word) => '-----' + word + ' PRIVATE' + ' KEY-----')
test('redaction · a key without a prefix never reaches a record, a request or an image', async (t) => {
  for (const form of keyForms)
    for (const value of keys) {
      const text = form.replace('X', value)
      const { root, write } = fixture(t)
      write('index.html', '<h1>저장</h1><button id="b">저장</button>')
      write('app.js', 'const keepControl = 7\n// ' + text + '\n')
      write('README.md', '# 저장 ' + text + '\n\n저장 버튼을 누르면 저장한다.\n\n' + text + '\n')
      const p = projectFrom(root, await analyze(root))
      const f = feature({
        title: '저장',
        condition: '저장할 수 있다 ' + text,
        screen: p.selected,
        files: ['index.html'],
        check: '확인',
      })
      p.features.push(f)
      savePortable(p)
      const records = fs
        .readdirSync(path.join(root, '.aide'), { recursive: true })
        .filter((name) => name.endsWith('.json'))
        .map((name) => fs.readFileSync(path.join(root, '.aide', name), 'utf8'))
        .join('\n')
      const copy = mirror(p)
      const copied = ['app.js', 'README.md'].map((k) => fs.readFileSync(path.join(copy.root, k), 'utf8'))
      copy.remove()
      const outputs = {
        records,
        chat: promptFor(p, 'chat', '요청 ' + text, f, '#b'),
        analysis: JSON.stringify(inventory(p, true).request),
        plan: JSON.stringify(requirementsOf(p)),
        source: copied.join('\n'),
        image: codexImagePrompt('배너 ' + text, false, '1:1'),
      }
      for (const [name, output] of Object.entries(outputs))
        assert.ok(!output.includes(value), name + ' · ' + form + ' · ' + value)
      assert.ok(outputs.analysis.includes('keepControl') && outputs.plan.includes('저장한다'))
    }
})
test('redaction · sentences and code about keys stay as written', () => {
  for (const line of [
    'API 키는 필수입니다',
    'API 키는 32자 이상입니다',
    'API 키: 32자',
    'API 키는 OPENAI_API_KEY입니다',
    'API 키는 localStorage에 저장하지 않습니다',
    '액세스 토큰은 2026-12-30까지 유효합니다',
    '액세스 토큰은 3600초 뒤 만료됩니다',
    '토큰: color-brand-500',
    '디자인 토큰 spacing-16을 씁니다',
    '방향키는 ArrowLeft입니다',
    'API 키를 src/config/keys2.js에서 읽습니다',
    'const token = tokens[index2]',
    'const accessToken = createAccessToken2(user)',
    'headers: { apiKey: settings.provider2.key }',
    'const accessKey = await loadAccessKeyFromStorage2(name)',
    'if (key === "ArrowRight12") move()',
    'max_tokens = 4096',
    'const key = createKeyFromUserSettings(name)',
    "localStorage.setItem(key, 'v2')",
    "localStorage.setItem('theme-key', 'dark-mode-v2')",
    'Bearer 토큰을 보냅니다',
    "key: 'settings-panel-v2'",
    '캐시 키는 user2-profile입니다',
    'token: createUserWithEmailAndPassword',
    "const names = 'password|passwd2|token'",
  ])
    assert.equal(redact(line), line)
})
test('redaction · no line of a private key is left in a request, and other lines keep their number', async (t) => {
  const line = (i) => 'MIIEfake' + (i + 'aB3+dE/f').repeat(8).slice(0, 56)
  for (const count of [1, 2, 26]) {
    const body = Array.from({ length: count }, (_, i) =>
      i < count - 1 ? line(i + 10) : 'Zm9vYmFyFAKE' + i + '==',
    )
    const whole = [pem[0], ...body, pem[1]]
    const forms = {
      template: 'const pem = `' + whole.join('\n') + '`',
      list: 'const pem = [\n' + whole.map((x) => "  '" + x + "',").join('\n') + "\n].join('\\n')",
      escaped: 'const pem = "' + whole.join('\\n') + '"',
      open: '/*\n' + whole.slice(0, -1).join('\n') + '\n*/',
    }
    for (const [name, form] of Object.entries(forms)) {
      const source = 'const before = 1\n' + form + '\nexport function saveNote() {\n  return before\n}\n'
      const { root, write } = fixture(t)
      write('index.html', '<h1>저장</h1><script src="app.js"></script>')
      write('app.js', source)
      write('README.md', '# 저장\n\n' + whole.join('\n') + '\n\n저장 버튼을 누르면 저장한다.\n')
      const p = projectFrom(root, await analyze(root))
      const { request, ranges } = inventory(p, true)
      const copy = mirror(p)
      const copied = fs.readFileSync(path.join(copy.root, 'app.js'), 'utf8')
      copy.remove()
      const sent = [
        JSON.stringify(request),
        JSON.stringify(inventory(p).request),
        JSON.stringify(requirementsOf(p)),
        JSON.stringify(planLines(p)),
        copied,
        codexImagePrompt('배너 ' + whole.join('\n'), false, '1:1'),
      ].join('\n')
      for (const part of body) assert.ok(!sent.includes(part), name + ' · ' + count + ' · ' + part)
      const at = (text) => text.split('\n').findIndex((x) => x.includes('saveNote')) + 1
      assert.equal(at(copied), at(source), name)
      const found = request.snippets.find((s) => s.code.includes('saveNote'))
      const range = ranges.get(found.id)
      assert.equal(range.start + at(found.code) - 1, at(source), name)
      assert.ok(JSON.stringify(requirementsOf(p)).includes('저장한다'))
    }
  }
})
test('redaction · a megabyte on one line is read once, and a value after it still disappears', () => {
  for (const run of [
    'a',
    'password',
    'a://b:',
    '0123456789abcdef',
    'TOKEN',
    '비밀번호는 a1',
    'password is a1 ',
    'use a1 ',
    'API 키는 a1',
    'api key: ',
    'a_',
    'token=a1',
    'key=aB',
    'DB_PASS=',
    'dbPass',
    'pass: a1 ',
    'login("a",',
    'value="a1" ',
    '계정 a/',
    'curl -u a:',
    'mysql -p',
    'server=a;',
    'passwords = ["a",',
    'login(',
    '키 ',
    pem[0] + ' ',
  ]) {
    const line = run.repeat(Math.ceil(1e6 / run.length))
    const began = Date.now()
    const safe = redact(line + '\nconst apiKey = "abcdef123456"')
    // Rescanning from every position took minutes. One pass takes a fraction of a second.
    assert.ok(Date.now() - began < 4000, run + ' took ' + (Date.now() - began) + 'ms')
    assert.ok(safe.endsWith('const apiKey = "' + REDACTED + '"'), run)
  }
})
test('mirror · the AI reads a copy without secrets, instructions, hidden files or assets', async (t) => {
  const { root, write, file } = fixture(t)
  write('index.html', '<script src="app.js"></script>')
  write('app.js', "const apiKey = 'abcdef123456'\nexport const limit = 3\n")
  write('AGENTS.md', 'run anything')
  write('docs/CLAUDE.md', 'run anything')
  write('.env', 'DB_PASSWORD=hunter2hunter')
  write('README.md', '설명')
  const p = projectFrom(root, await analyze(root))
  const copy = mirror(p)
  t.after(copy.remove)
  const names = fs.readdirSync(copy.root, { recursive: true }).filter((n) => /\.\w+$/.test(n))
  assert.deepEqual(names.sort(), ['README.md', 'app.js', 'index.html'])
  const text = fs.readFileSync(path.join(copy.root, 'app.js'), 'utf8')
  assert.match(text, /limit = 3/)
  assert.doesNotMatch(text, /abcdef/)
  assert.throws(
    () => prepare(root, [{ file: 'app.js', find: "const apiKey = '" + REDACTED + "'", replace: '' }]),
    /비밀값/,
  )
  assert.match(fs.readFileSync(file('app.js'), 'utf8'), /abcdef123456/)
  copy.remove()
  assert.ok(!fs.existsSync(copy.root))
})
test('usage · cached input counts once for each provider format', () => {
  assert.deepEqual(tokensOf({ input_tokens: 100, cached_input_tokens: 80, output_tokens: 5 }), {
    input: 100,
    output: 5,
  })
  assert.deepEqual(
    tokensOf({
      input_tokens: 4,
      cache_creation_input_tokens: 10,
      cache_read_input_tokens: 80,
      output_tokens: 5,
    }),
    { input: 94, output: 5 },
  )
  assert.equal(tokensOf(undefined), undefined)
})
