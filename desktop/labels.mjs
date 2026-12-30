import { commonWords } from './common-words.mjs'

// Finds a value by the name next to it, whatever stands between the two. A list of separators
// always misses the next one, so this reads from the name to the first word that is not an
// ordinary one: '비번은 [X] 로', 'password -> X', 'La contraseña es X', 'X ← 비밀번호'.

// A name in a sentence. Every language writes the value next to it.
const phrases = [
  '비밀\\s?번호|비번|패스\\s?워드|패스\\s?코드|패스\\s?프레이즈|암호(?![화문])|(?:핀|PIN)\\s?번호|시크릿(?!\\s?모드)|토큰|크리덴셜',
  '(?:API|액세스|엑세스|접근|인증|비밀|시크릿|서비스|서명|암호화|개인|보안|라이선스|비공개|접속|지도|결제|관리자|마스터|서버|앱|웹훅)\\s?(?:API\\s?)?(?:키|코드)(?![가-힣]*보드)',
  '暗証番号|パスワード|パスフレーズ|パスコード|合言葉|(?:API|秘密|アクセス|認証)\\s?(?:キー|鍵)|トークン|シークレット',
  '密[码碼]|口令|[密秘][钥鑰]|令牌|金[钥鑰]',
  'contrase[ñn]as?|(?:clave|chave)(?: (?:API|secreta|de (?:acceso|acesso|API)))?|chiave (?:API|segreta)|senha|palavra[- ]passe|mot[ _-]de[ _-]passe|mdp|cl[ée](?: (?:d.\\s?)?(?:API|secr[èe]te|acc[èe]s))|jeton|kh[óo]a (?:API|b[íi] m[ậa]t)|m[ãa] (?:b[íi] m[ậa]t|truy c[ậa]p)|kunci (?:API|rahasia)',
  'pass?wort|kennwort|schl(?:ü|ue)ssel|wachtwoord|sleutel|l[öo]senord|adgangskode|passord|salasana|jelsz[óo]|has[łl]o|heslo|parol[aăeă]|[şs]ifre|m[ậa]t kh[ẩa]u|(?:kata )?sandi|lozinka',
  'парол[ьяю]|ключ|токен|κωδικ[όο]ς(?: πρόσβασης)?|סיסמה|كلمة (?:المرور|السر)|पासवर्ड|รหัสผ่าน',
]
// The same in code and settings. The last part of the name decides: dbPassword and API_KEY
// name a value, passwordRef and tokenCount do not.
const nouns =
  'pass[-_ ]?(?:word|wd|wrd|phrase|code|key)|secret[-_ ]?phrase|passwort|pass|pwd?|p[/.]w\\.?|pswd?|psswd|passw|creds?|(?<=_)auth(?=\\s?=)|pin(?:[-_ ]?code)?|credentials?|secret|token|jwt|bearer|(?:api|access|secret|private|public|service|signing|encryption|auth|license|client|master|app|session|webhook|shared|admin|account|deploy|storage|map)[-_ ]?key|key'
const stage =
  '(?:[-_.](?:qa|prod|production|dev|develop|test|testing|stag(?:e|ing)|local|live|admin|root|old|new|main|default|value|val|base|string|text|plain|raw|v?\\d{1,3}))?\\d{0,3}'
const name = new RegExp(
  `(?<phrase>${phrases.join('|')})|(?<noun>(?:${nouns})s?${stage})(?![\\p{Script=Latin}\\d_$])`,
  'giu',
)
// The noun starts its own word: DB_PASS, dbPass and pass, but not compass or monkey.
function identifierAt(line, m) {
  if (m.groups.phrase) return m.index
  const before = line.slice(Math.max(0, m.index - 80), m.index)
  if (/[a-z]$/i.test(before)) {
    const camel = /[a-z]$/.test(before) && /^[A-Z]/.test(m[0])
    if (
      !camel &&
      !/^(?:password|passwd|passphrase|passcode)/i.test(m[0]) &&
      !/(?:^|[^A-Za-z])(?:DB|PG|MY|MQ|FTP|SSH|SMTP|ROOT|USER|ADMIN|REQUIRE|MASTER|LOGIN|TEST|STORE|KEY)$/i.test(
        before,
      )
    )
      return -1
  }
  return m.index - before.match(/(?:[\w$]|[-.:](?=[\w$]))*$/)[0].length
}
const quick =
  /비밀|비번|패스|암호|핀\s?번호|시크릿|토큰|키|코드|パス|暗証|合言葉|キー|鍵|トークン|シークレット|密|口令|令牌|金|contrase|clave|senha|chave|palavra|mot de|mdp|cl[ée] |jeton|chiave|khóa|mã |kunci|woord|p[/.]w|pswd|cred|wort|schl|sleutel|senord|kode|passord|salasana|jelsz|has[łl]o|heslo|parol|ifre|kh[ẩa]u|sandi|lozinka|парол|ключ|токен|κωδ|סיסמה|كلمة|पासवर्ड|รหัส|pass|pwd?|psw|pin|credential|secret|token|jwt|bearer|key|_auth/i

const opening = '「『【〈《«‹“‘„‚[({<"\'`＂＇（［｛＜〔〖|'
const closing = '」』】〉》»›”’“‘])}>"\'`＂＇）］｝＞〕〗|'
const pair = (c) => closing[opening.indexOf(c)]

// Words that follow a name without being its value: everyday words of web projects, and words
// that say something about a password in the languages the names above come from.
const common = new Set(
  (
    commonWords +
    ' passwd passcode passphrase localstorage sessionstorage plaintext undefined nullable mandatory compulsory unsafe insecure expiry forgotten logout signout signup signin username usernames email emails modal toast navbar dropdown checkbox redis postgres mysql sqlite mongodb firebase supabase stripe slack github gitlab google kakao naver apple facebook twitter vercel netlify docker kubernetes nginx svelte angular webpack kotlin golang bcrypt scrypt argon base64 oauth totp zxcvbn hmac bcryptjs jsonwebtoken nextauth zustand jotai redux recoil tanstack axios prisma drizzle passport playwright vitest cypress storybook tailwind tailwindcss shadcn radix formik clerk cognito keystore securestore asyncstorage sentry datadog cloudflare heroku fastapi django laravel nestjs graphql websocket mockup figma obligatoria obligatorio incorrecta incorrecto requerida requerido correcta correcto invalida segura caducada falsch richtig erforderlich ungültig ungueltig abgelaufen sicher leer pflichtfeld requis requise obligatoire incorrecte invalide expiré valable obbligatoria errata scaduta corretta valida obrigatória obrigatoria incorreta inválida verplicht onjuist krävs revoked rotated suspended strength strengths endpoint endpoints complexity hygiene breach breached vault brute expiration rotation revocation issuance handshake insertion insertions deletion sentence sentences localhost traditional id ids salt salted utf bearer basic todo fixme username:password'
  )
    .split(/\s+/)
    .filter(Boolean),
)
const technical =
  /^(?:[\^~<>=]{0,2}v?\d+(?:\.\d+)+[\w.-]*|0x[\da-f]{1,8}|\d+(?:\*\*|[*+/^])\d[\d*+/^-]*|\d+[.,]\d+|\d+(?:[.,]\d+)?(?:px|r?em|vh|vw|ms|s|m|h|d|kb|mb|gb|%|x|deg|pt|자|bits?|bytes?|chars?|characters?|min|mins|days?|hours?|times)|\d+[-~–:/.]\d+(?:[-~–:/.]\d+)*[\p{L}%]{0,10}|#(?:[\da-f]{3}|[\da-f]{6}|[\da-f]{8}|\d+)|sha-?\d+(?:-\d+)?|aes-?\d+(?:-\w+)?|rs\d{3}|hs\d{3}|es\d{3,4}|md5|utf-?\d+|base-?\d+|argon2\w*|pbkdf2(?:[-_]\w+)*|oauth-?\d?(?:\.\d)?|2fa|mfa|h[1-6]|http\/?\d?(?:\.\d)?|[a-z]{1,4}[-_]?\d{1,2}|[a-z]{1,6}\d?-\d{1,6}|\d{1,2}[a-z]{1,4}|\d{4}-\d{2}-\d{2}\S*|[+-]?\d{1,3})$/iu
const placeholder =
  /^(?:<.*>|\{.*\}|\[.*\]|\$.*|%\w*%|%[a-z]|\*+|x{3,}|X{3,}|•+|●+|\.{3,}|…|-+|_+|\?+|your[-_ ]?.*|my[-_](?:secret|token|key|password).*|.*(?:비공개|redacted|placeholder|change[-_]?this|here).*)$/i
const file =
  /^(?:(?:[@.~]?[\w.-]*\/)+[a-z_.-]*(?:\[\w+\])?|[\w@/-]{1,120}\.(?:[cm]?[jt]sx?|vue|svelte|py|rb|go|rs|java|kt|php|html?|s?css|json|ya?ml|toml|md|mdx|txt|env|lock|png|svg|jpe?g|webp|pem|key|crt|sh|sql|xml|tgz|zip|csv|log|ini|cfg|conf))$/i
const address = /^(?:[a-z][\w+.-]*:\/\/|www\.|mailto:)|^[^\s@:]+@[^\s@]+\.[a-z]{2,}$/i
const upper = /^[A-Z][A-Z\d]*(?:_[A-Z\d]+)+$/
// a.b, a?.b, a::b, a->b, f(, a[0]
const access =
  /^!?(?:await\s|new\s)?[a-z_$][\w$]*(?:(?:\?\.|\.|::|->)[a-z_$#][\w$]*)+(?:[([;,)}\]]|$|\W?$)|^!?[a-z_$][\w$]*(?:(?:\?\.|\.|::)[\w$]+)*(?:<[\w<>, |[\]]*>)?[([]/i
// An identifier with one of these names a setting, an error or a field: 'too_short', 'auth/wrong-password'.
const about = new Set(
  'password passwords passwd pass pwd pin passcode token tokens key keys secret secrets credential credentials auth oauth login logout signin signup user username email account admin id type name label title text hint placeholder field input form value default required optional invalid valid missing empty wrong incorrect correct mismatch match short long weak strong min max length size count limit format pattern error errors failed failure success expired expiry expires reset change changed forgot confirm confirmation current new old show hide toggle visible hidden visibility strength rule rules policy check verify verified validation hash hashed salt encrypt encrypted decrypt session cookie storage header headers body param params query env config settings page screen view modal button link icon status state access refresh bearer basic unauthorized forbidden denied revoked locked blocked attempts not_found'.split(
    ' ',
  ),
)
const segments = (word) =>
  word
    .replace(/([a-z\d])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z\d]+/)
    .filter(Boolean)
// '현재-password' style names of settings, errors and events: every part or its main part is common.
const identifier = (path) => {
  const word = path.replace(/\.\d+(?=\.|$)/g, '')
  return (
    /^[a-z][\w-]*(?:[:./][\w-]+)*$/i.test(word) &&
    !/\d{2,}|\d[a-z]+\d/i.test(word) &&
    !/^[a-z]+\d{2,}$/i.test(word) &&
    segments(word).some((s) => about.has(s.replace(/\d+$/, ''))) &&
    segments(word).every((s) => s.length < 14)
  )
}

// The list has few inflected forms.
const known = (word) =>
  common.has(word) ||
  (/^[a-z]+$/.test(word) &&
    ['s', 'es', 'ed', 'd', 'ing', 'er', 'ers', 'ly', 'ment', 'ness', 'al'].some((end) => {
      const stem = word.endsWith(end) && word.slice(0, -end.length)
      return (
        stem?.length > 2 && (common.has(stem) || common.has(stem + 'e') || common.has(stem.slice(0, -1)))
      )
    }))
// What the narrower rules of passwords.mjs may take for a value although it only names things.
export const worded = (quoted) => {
  const word = quoted.replace(/^(["'`])(.*)\1$/, '$2')
  return (
    known(word.toLowerCase().replace(/[.,:;!?*_`]+$/, '')) ||
    (/^[a-z][\w:=,.-]*(?:[|,;][a-z][\w:=,.-]*)+$/i.test(word) &&
      word.split(/[|,;]/).every((part) => /^[a-z_]+\d?(?:[:=][\w.-]{0,8})?$/i.test(part)) &&
      word.split(/[|,;]/).some(plainPart)) ||
    // Read-Host
    /^[A-Z][a-z]+-[A-Z][a-z]+$/.test(word) ||
    placeholder.test(word) ||
    // '@/lib/password', a design token, a YAML tag
    /^(?:[@~]|\.{1,2})\/[a-z_./-]+$/i.test(word) ||
    /^[a-z]+(?:[-.][a-z]+)+[-.]\d{2,3}$/.test(word) ||
    /^![A-Z][a-z]+$|^0x[\da-f]{1,8}$/i.test(word) ||
    // the source of a regular expression
    /\[\^?\w-\w|\\[dwsb]|\(\?[:=!]/.test(word) ||
    identifier(word)
  )
}
const plainPart = (word) => common.has(word.toLowerCase()) || /^[a-z_]+[:=][\w,.-]*$/i.test(word)
const plain = (word) =>
  word.length < 4 ||
  worded(word) ||
  technical.test(word) ||
  address.test(word) ||
  file.test(word) ||
  upper.test(word)

// How sure a word is a value by its looks alone: letters with several digits or a symbol are
// hardly ever an ordinary word.
function looks(word) {
  if (plain(word)) return 0
  const letters = /\p{L}/u.test(word),
    digits = (word.match(/\d/g) || []).length,
    symbol = /[!@#$%^&*?~+=]/.test(word.slice(0, -1)) || /[@#$%^&*~]$/.test(word)
  if (letters && digits && symbol) return 3
  if (letters && digits >= 2) return 3
  if (symbol && (letters || digits)) return /^[@#]|[=<>]|&&|\?\?|\|\|/.test(word) ? 1 : 3
  if (letters && digits) return 2
  if (digits >= 4) return 2
  if (/[a-z][A-Z].*[a-z][A-Z]|[A-Z]{2}[a-z]+[A-Z]/.test(word)) return 1
  return 1
}

const codeLine =
  /^\s*['"]?[\w$]+['"]?\??:\s.*,\s*$|[;{}]\s*$|\)\s*=>|=>\s*(?:\{|\(|[\w$]+[.(])|^\s*['"]?[\w-]+['"]?\s*=>|\b(?:const|let|var|function|return|if|import|export|def|class|public|private|func|fn|await|async|new|typeof|interface|val|self|this)\b(?!\s*(?:the|your|my)\b)[^가-힣]*[\w$]\s?[.(=:{<[]|^\s*[<@]|\w\(\w*\)(?![\w가-힣])|\?\.|===|&&|\|\|/

const space = '[^\\S\\n]'
// What may stand between a name and its value. Each part can be missing.
const after = new RegExp(
  '^(?:[*_~`"\'＂”’\\]]{0,4})(?:\\s?[:?]{1,2}\\s?[A-Za-z][\\w<>|[\\]. ]{0,30}(?==\\s?["\'`]))?' +
    `(?:${space}?(?:\\([^()\\n]{1,30}\\)|（[^（）\\n]{1,30}）|\\[[^\\[\\]\\n]{1,20}\\](?=${space}*[:=]))(?=${space}*(?:[:：=→>|-]|은|는|이|가)))?` +
    `(?:${space}?(?:입력|기본|초기|임시|설정|현재|새)?(?:값|란|칸|창|문자열|정보))?` +
    '(?:이라는|이란|라는|란|은요?|는요?|이|가|을|를|으로|로|에는?|도|만|は|が|を|に|の値は?|是|为|為|设为|設為|改为|改成)?(?=[^\\p{L}\\d]|[A-Za-z\\d]|$)',
  'u',
)
// Ordinary words that lead to a value.
const lead = new RegExp(
  `^${space}*(?:(?:현재|지금은?|이제|임시로|바로|그냥|일단|요거|이거|이걸로|아래|다음|바뀐|새|새로|is|are|was|were|be|been|to|set|now|currently|temporarily|just|changed|updated|reset|as|the|value|equals?|here|it's|its|has|should|must|will|es|est|ist|är|er|é|è|e'|jest|je|on|adalah|là|la|to|som|zijn|lautet|sera|será|actual|temporal|este|это|είναι|ahora|agora|maintenant|jetzt|nu|ini)(?=[\\s:：=「『«"'\`“‘([]))`,
  'iu',
)
const separator =
  /^[^\S\n]*(?:(?:%3[ADad]|~~[^~\n]{1,30}~~|[:：=→⇒⟶⟹➜➔➝➡▶►▸›»＝⇨↦│┃¦·•⋯…|/\\]|[-–—~]{1,3}>?|=+>|<[-=]{1,2}|>{1,3}|\.{2,4}|\?\?=?|\?=|\+=|,|;{1,3}|】|(?:<\/?[a-z][^<>\n]{0,80}>\s*){1,6}|)[\uFE0F\t *_]*){1,4}(?:<!\[CDATA\[)?/i
const OF =
  /^[^\S\n]+(?:(?:for|of|to|on|at|del?|della|du|des|für|van|til|do|da|di)[^\S\n]+)(?:[\p{L}\d'.-]{1,20}[^\S\n]+){0,5}?[\p{L}\d'.-]{1,20}[^\S\n]*(:|=+>?|-+>|→|(?<=\s)(?:is|es|est|ist|è|é)(?=\s))[^\S\n]*/iu
const sentenceEnd =
  /^(?:입니다|이에요|예요|이예요|이야|야(?![가-힣])|이다|임(?![가-힣])|였|이었|이고|이며|인데|이니|이라|라고|고요|이요|로|으로|인|を|です|だ|に|で|と|로|를|을|가|이|은|는|나|라|요)/

// The word at the start of a text, without what encloses it.
function word(text) {
  const lead = text.match(/^[^\S\n]*/)[0].length
  let at = lead,
    enclosed = '',
    quote = false
  while (at < text.length && enclosed.length < 4) {
    const c = text[at]
    if (c === '\\' && /["'`]/.test(text[at + 1] || '')) {
      at++
      continue
    }
    if (opening.includes(c) || (/[*_~]/.test(c) && enclosed.length + 1 < text.length)) {
      if (/["'`“‘「『«„＂]/.test(c)) quote = true
      enclosed += c
      at++
      if (text[at] === ' ' && /[^\w\s]/.test(c)) at++
    } else break
  }
  const run = text.slice(at, at + 300).match(/^[^\s]+/)?.[0] || ''
  let end = run.length
  for (const c of enclosed) {
    const close = pair(c) || c
    // The last closing sign belongs to the enclosure, the others to the value.
    const found = quote && /["'`]/.test(c) ? run.indexOf(close) : run.lastIndexOf(close, end)
    if (found > 0) end = Math.min(end, found)
  }
  let value = run.slice(0, end)
  const other = value.search(/(?=[가-힣ぁ-んァ-ヶ一-龥，。、；：！？]|\([으이]\)|<\/)|\\["'`nrt]/)
  // An open quote around several words encloses no value.
  if (other >= 0 && (!enclosed || (end === run.length && other > 0))) value = value.slice(0, other)
  else if (other === 0) value = ''
  if (!enclosed || /^[*_~|]+$/.test(enclosed))
    value = value.replace(/(?:[.,;:)\]}"'`»」』”’>|]|(?<=[\w.])[*_~])+$/, '')
  return { at, value, enclosed, tail: run.slice(value.length), rest: text.slice(at + value.length) }
}

// Letters alone after 'is' or 'to' are often an adjective or a participle.
const described =
  /(?:ed|ing|ly|able|ible|ful|ous|less|ive|ory|ary|ant|ent|ect|ic|al|ish|ate|ify|ize|tion|ment|ness|ada|ado|ida|ido|osa|oso)$/i
// A key can be a primary key or a shortcut, so a value next to one of these has to look like one.
const looseName =
  /(?:^|[^a-z])(?:(?:primary|foreign|unique|public|storage|map|composite|partition|sort|shortcut|arrow|object|cache|query|react)?[-_ ]?keys?|pins?|clave|chave|ключ|토큰|키|코드)$/i
// A short value is the key only after a name that means nothing else: api_key=ab12
const strictLabel =
  /(?:api|access|secret|auth|액세스|접근|인증|시크릿|비밀)[-_ ]?(?:key|token|키|토큰)|token$|토큰$|secret$|시크릿$/i
const strictName =
  /(?:api|access|secret|private|service|signing|encryption|auth|client|master|license|webhook|shared)[-_ ]?keys?$/i
const vague = { test: (label) => looseName.test(label) && !strictName.test(label) }
const counted =
  /^[^\S\n]?(?:자|글자|자리|회|번|분|초|시간|일|월|년|개|명|건|원|점|가지|단계|이상|이하|characters?|chars?|digits?|letters?|times?|minutes?|days?|seconds?|hours?|bits?|bytes?)/i
const isVariable = (w) => /^[a-z_$][\w$]*$/i.test(w)
// A line of a settings file or a note: api_key=X
const setting = /^\s*(?:export\s+|-\s+)?[\w.-]+=([A-Za-z]{6,})\s*$/
const inCode = /[(){}'"`[\]<>]/
function follows(text, code, ident, label, option) {
  // ${DB_PASSWORD:?required}
  if (/^:\?|^\\?["'`]\s?(?:[),;]|\](?!\s*=[^=]))/.test(text)) return
  if (ident && /^\]\s*[.),;}]/.test(text)) return
  // password-hint, password=&next=1
  if (ident && /^-[a-z]|^=&/i.test(text)) return
  // `json:"password" validate:"required"`
  if (/^"\s\w+:"/.test(text)) return
  // 기본 PW(X)는
  const held = !code && text.match(/^\(([^()\s]{4,60})\)(?=[가-힣\s.,]|$)/)
  if (held && looks(held[1]) > 1) return { start: 1, value: held[1] }
  // 패스워드(관리자) X
  const owner = !code && text.match(/^\([^()\n]{1,20}\)[^\S\n]+(\S+)/)
  if (owner && !access.test(owner[1])) {
    const own = word(owner[1])
    if (looks(own.value) === 3)
      return { start: owner[0].length - owner[1].length + own.at, value: own.value }
  }
  let i = /^['’]s\s/.test(text) ? 2 : text.match(after)?.[0].length || 0
  // tokens[i], getToken(), password.length and passwordRef are expressions, not names with a value.
  if (ident && /^\s*(?:\(\s*\)|\.[a-z_$]|\?\.|\[)/i.test(text)) return
  let linked = option || /^['’]s\s/.test(text),
    separated = option ? ' ' : ''
  for (let steps = 0; steps < 8; steps++) {
    const rest = text.slice(i)
    const sep = rest.match(separator)
    if (sep?.[0].trim()) {
      separated += sep[0].trim()
      i += sep[0].length
      continue
    }
    const filler = rest.match(lead)
    if (filler && !(code && ident)) {
      linked ||= !/^\s*(?:as|on|the|la|it's|its|has)$/i.test(filler[0])
      i += filler[0].length
      continue
    }
    break
  }
  // 'password for the FTP account => X', 'contraseña del administrador: X'
  if (!code && !separated && !linked) {
    const of = text.slice(i).match(OF)
    if (of) {
      i += of[0].length
      separated = of[1]
    }
  }
  // password: !!str X
  i += text.slice(i).match(/^\s*!!\w+\s+/)?.[0].length || 0
  const found = word(text.slice(i))
  let { value, enclosed } = found
  if (!value) return
  const start = i + found.at
  const quoted = /["'`“‘「『«„＂]/.test(enclosed)
  if (/^["'`]/.test(enclosed) && !separated && !linked && ident && code) return
  if (!enclosed || !quoted) {
    const spelled =
      !code && (linked || separated) && looks(value) === 3 && !/[()]$/.test(value + found.rest[0])
    if (!spelled && (access.test(value + (found.rest[0] || '')) || access.test(value))) return
    if (/^[!$({[<&]/.test(value) && !/\d.*[a-z]|[a-z].*\d/i.test(value)) return
    if (/^(?:process|import|os|env|config)\b/.test(value)) return
  }
  if (/^\$\{|^\{\{|^%[sd(]|^\$[A-Z_]+$|^\$\(/.test(value)) return
  // '1000자', '8 characters'
  if (
    /^\d+$/.test(value) &&
    (/tokens|keys/i.test(label) || counted.test(text.slice(start + value.length)))
  )
    return
  // 'username;password → admin;X'
  const both = !code && separated && value.match(/^[\w.@-]{2,40}[;:/,|](?=[^\s/]{4,}$)/)
  if (both && !address.test(value) && !/^[;:/,|]?$/.test(separated)) {
    if (looks(value.slice(both[0].length)))
      return { start: start + both[0].length, value: value.slice(both[0].length) }
    return
  }
  if (/\$\{|\]\(|=>|^\/.*\/[gimsuy]*$|^!!/.test(value)) return
  if (/^(?:@|--)/.test(value) && !separated && !linked) return
  if (!quoted && /<\w|\d\*</.test(found.value + found.rest.slice(0, 3))) return
  if (code && !quoted) {
    if (/[([{]|\+\+/.test(value)) return
    value = value.split(/[,;)}\]]/)[0]
    if (inCode.test(value) || /^[+*?&|=.\/]/.test(value)) return
  }
  if (code && separated === ',') return
  let score = looks(value)
  if (!score && found.enclosed && /^[a-z]{1,4}\d{1,2}$/i.test(value)) score = 1
  if (
    !score &&
    !code &&
    separated &&
    strictLabel.test(label) &&
    /^(?=.*\d)(?=.*[a-z])[a-z\d]{4,8}$/i.test(value)
  )
    score = 2
  if (!score) return
  if (
    vague.test(label) &&
    (/^(?:[A-Z][a-z]+)+\d{0,2}$/.test(value) ||
      (score < 3 &&
        !(/pin/i.test(label) && separated && /^\d{4,8}$/.test(value)) &&
        !(/토큰|token/i.test(label) && !code && separated && /^[a-z]{8,}$/.test(value))) ||
      /^[a-z]+(?:[-.][a-z]+)*[-.]\d{1,3}$/.test(value) ||
      (value.length < 8 &&
        !enclosed &&
        !/pin/i.test(label) &&
        !(strictLabel.test(label) && separated && score > 1)))
  )
    return
  const strongLink = option || (separated && !/^[,./\\·•|~-]+$/.test(separated))
  const tail = found.tail.replace(/^["'`”’»」』)\]}>*_|]+/, '')
  const spoken =
    sentenceEnd.test(tail) || sentenceEnd.test(found.rest.replace(/^["'`”’»」』)\]}>*_|\s]+/, ''))
  if (score === 3) return { start, value }
  const markup = /^(?:<\/?[a-z][^<>]*>\s*)+$/i.test(separated)
  // ${DB_PASSWORD:-X}
  const fallback = /^:-/.test(separated)
  if (code && !quoted && !markup && !fallback && isVariable(value)) return
  if (score === 2)
    return strongLink || enclosed || linked || spoken || separated ? { start, value } : undefined
  // Letters alone are a value only where the text clearly gives one. BinaryLike is a type.
  if (!quoted && /^(?:[A-Z][a-z]+){2,}$/.test(value)) return
  if (/[^\p{L}\d_-]/u.test(value) && !quoted) return
  if (strongLink && !(ident && code && !quoted && !fallback)) return { start, value }
  if (quoted && (linked || spoken || (separated && !code && /^[a-z]{6,}$/.test(value))))
    return { start, value }
  if (enclosed && spoken) return { start, value }
  // '비밀번호 happyturnip 입력'
  if (
    !code &&
    /^[a-z]{6,}$/.test(value) &&
    !vague.test(label) &&
    (!ident ||
      (value.length > 7 &&
        !described.test(value) &&
        label !== 'pass' &&
        (!found.rest.trim() || /^\s*[가-힣(#|,.]/.test(found.rest))))
  )
    return { start, value }
  // setx ADMIN_PWD "X"
  if (!code && quoted && /^[A-Z\d_]+$/.test(label)) return { start, value }
  // 'the password is copperfield', '비번은 그냥 nightferry 로'
  if (
    !code &&
    value.length > 5 &&
    (!described.test(value) || /\b(?:set|reset|changed|updated)\s+to\s+$/i.test(text.slice(0, start))) &&
    (linked || (spoken && /^\p{L}+$/u.test(value)))
  )
    return { start, value }
}

// Further on in the same sentence only a word that is hardly anything else counts.
function later(text, code) {
  if (code || !/^(?:\s|[가-힣]|\p{P}{1,3}\s)/u.test(text)) return
  // A mark left by an earlier pass is not part of the sentence.
  const words = text.replaceAll('[비공개]', '')
  let i = 0
  for (const m of text.slice(0, 160).matchAll(/[^\S\n]*(\S+)/g)) {
    if (i++ > 7) return
    const found = word(m[0])
    if (
      found.value.length > 5 &&
      looks(found.value) === 3 &&
      !/[=()`]|\$\{|^!!?[a-z]/i.test(found.value) &&
      !access.test(found.value)
    )
      return { start: m.index + found.at, value: found.value }
    if (
      /[가-힣]/.test(words) &&
      /^\d{6,12}$/.test(found.value) &&
      !counted.test(text.slice(m.index + found.at + found.value.length))
    )
      return { start: m.index + found.at, value: found.value }
    if (
      /[가-힣\u0400-\u04ff一-龥ぁ-んァ-ヶ]/.test(words) &&
      /^[a-z]{7,}$/.test(found.value) &&
      looks(found.value)
    )
      return { start: m.index + found.at, value: found.value }
    if (/[.!。]$/.test(m[1])) return
  }
}
// 'X 이게 관리자 비밀번호야', 'net user admin X /add  # 비밀번호'
function earlier(text, label) {
  if (
    !/(?:^|\s)(?:#|\/\/|::|--|이게|이거|이건|이것이?|저게|this|that'?s?)(?:\s[^\n]{0,30})?$/i.test(text)
  )
    return
  let found
  for (const m of text.slice(-160).matchAll(/(?:^|\s)(\S+)/g)) {
    const w = word(m[1])
    if (w.value.length < (/[키鍵钥]|key|token|토큰/i.test(label) ? 16 : 6) || looks(w.value) < 3)
      continue
    if (/[=()`<>/]|\$\{|^!!?[a-z]|^\[/i.test(w.value) || access.test(w.value)) continue
    found = {
      start: Math.max(0, text.length - 160) + m.index + m[0].length - m[1].length + w.at,
      value: w.value,
    }
  }
  return found
}
// '비밀번호: 달빛고래77'
const hangul =
  /^[^\p{L}\d]{0,6}(?:은|는|이|가)?[^\S\n]*[:：=→"'`「\[]{1,3}[^\S\n]*["'`「\[]?((?!최소|최대|이상|이하|영문|숫자|길이|약|총)[가-힣]{2,20}\d{2,12})(?![\p{L}\d]|\s?(?:자|글자|자리|회|번|분|초|시간|일|개))/u

// The value can stand before the name as well: 'X ← 비밀번호', '"X"가 비밀번호', 'X is the password'.
const before =
  /(\S{4,260})(?:[^\S\n]*(?:(?:←|⇐|⟵|<[-=]{1,2})(?:[^\S\n]*[\p{L}\d]{1,12}){0,4}|[-–—=:,]{1,2}|[(（](?:[^()（）\n]{0,20}[/,|:;·]\s?)?|\/\/|#|\/\*|--)[^\S\n]*|[^\S\n]*(?:을|를|이|가|은|는|이?라는|이?란|が|を|は|是)[^\S\n]*|[^\S\n]+(?:is|was|as|for|es|est|ist|como|comme|als|é|è)[^\S\n]+)(?:(?:우리|제|내|the|my|your|our|a|new|temporary|current|la|le|das|a|il|admin|관리자|새|임시|로그인|서버|DB)[^\S\n]+){0,3}$/iu
function precedes(text, code, label, closed) {
  const m = text.slice(-160).match(before)
  if (!m) return
  if (/[(（][^()（）]*$/.test(m[0]) && !closed) return
  const token = m[1]
  const lead = token.match(/^["'`“‘「『«„＂([{<|*_~【《〈]*/)[0]
  let value = token.slice(lead.length).replace(/["'`”’」』»＂)\]}>|*_~】》〉.,;:]+$/, '')
  const other = value.search(/[가-힣ぁ-んァ-ヶ一-龥]/)
  if (other === 0) return
  if (other > 0) value = value.slice(0, other)
  if (access.test(value) || (code && !lead && isVariable(value))) return
  if (code ? inCode.test(value) : /\(["'`]/.test(value)) return
  const score = looks(value)
  // Any random word can stand before 'key' and 'token'; only a long one is likely to be it.
  if ((vague.test(label) || /token|secret/i.test(label)) && (score < 3 || value.length < 12)) return
  if (code ? score < 3 : !score || (score < 3 && !/^[a-z]{6,}$/.test(value))) return
  if (score < 3 && !lead && !/(?:을|를|이|가|은|는|라는|as|is|是|が|を)\s|[(（]/.test(m[0])) return
  return { start: text.length - text.slice(-160).length + m.index + lead.length, value }
}

// generate_password_hash('X')
const call = /(pass(?:word|wd|phrase|code)\w{0,20}\(\s{0,8}(["'`]))([^"'`\s가-힣]{4,256})(?=\2)/gi
// <PasswordInput defaultValue="X" />
const component =
  /(<\w{0,30}Pass(?:word|code|phrase)?\w{0,30}\s[^<>\n]{0,300}?(?:[vV]alue|[dD]efault)=\{?(["'`]))([^"'`\s가-힣]{4,256})(?=\2)/g
// HMAC_KEY = Buffer.from('X', 'hex')
const wrapped =
  /((?:key|token|secret|KEY|TOKEN|SECRET|Key|Token|Secret)\w{0,8}["'`]?\s{0,3}[:=][^\n"'`;]{1,60}(["'`]))((?=[\w+/=-]{0,200}\d)(?=[\w+/=-]{0,200}[A-Za-z])[\w+/=-]{20,256})(?=\2)/g
// sqlcmd -U sa -P X  # 비밀번호
const noted =
  /^((?:[^\n#]{0,200}\s)?--?[A-Za-z][\w-]{0,20}[\s=]\s{0,3}["']?)([^\s"'$<{-][^\s"']{3,255})(["']?\s{1,8}(?:#|\/\/|--)\s?[^\n]{0,30}?(?:비밀\s?번호|비번|암호|패스워드|password|passwd|\bpw\b|토큰|token|키|key)[^\n]{0,20})$/gim
// redis-cli -a X, which names nothing
const options = /((?<![\w-])(?:redis-cli\s(?:[^\n]{0,80}\s)?-a)\s{1,3}["']?)([^\s"'$<{-][^\s"']{3,255})/g

// In a line that works with a password any text in quotes that is not a word, a name, a path or a
// setting is probably the password: case "X", "X".equals(password), type(field, 'X').
const passwordLine =
  /비밀\s?번호|비번|패스워드|암호(?![화문])|[Pp]ass(?:w|phrase|code)|PASS(?:W|PHRASE|CODE)|(?<![A-Za-z])(?:pw|pwd|pass|PW|PWD|PASS)(?![a-z])|[a-z\d](?:Pw|Pwd|Pass)(?![a-z])/
const keyLine =
  /(?:api|access|secret|auth|private|service|client)[-_ ]?(?:key|token|secret)|token|(?:인증|API|비밀)\s?키|토큰|시크릿/i
const inQuotes =
  /(?<![\w가-힣])(["'`])((?!\$|\/|\.|#|<|@)[^"'`\s가-힣]{4,256})\s?\1(?!(?<!case\s\1\2\1)\s*:)/g
function literals(line, mark) {
  const password = passwordLine.test(line)
  if ((!password && !keyLine.test(line)) || /\bimport\b|\bfrom\s*["']|\brequire\(|"name":/.test(line))
    return line
  return line.replace(inQuotes, (found, quote, value) => {
    const score = looks(value)
    if (
      !score ||
      /[()[\]{}=<>\\]|^[a-z]+(?:[-_:./][a-z\d]+)+$|^[a-z]+(?:[A-Z][a-z]+)+\d?$|^[A-Z][a-z]+(?:[A-Z][a-z]*)*\d?$/.test(
        value,
      )
    )
      return found
    if (
      password
        ? score > 1 || (/^[a-z]{8,}$/.test(value) && !described.test(value))
        : score === 3 && value.length > 15
    )
      return quote + mark + quote
    return found
  })
}

export function hideLabeled(text, mark) {
  if (!quick.test(text) && !text.includes('redis-cli')) return text
  const keep = (found, before, _, value) => (looks(value) ? before + mark : found)
  return text
    .replace(noted, (found, before, value, rest) =>
      looks(value) === 3 && !access.test(value) ? before + mark + rest : found,
    )
    .replace(call, keep)
    .replace(component, keep)
    .replace(wrapped, keep)
    .replace(options, (_, before) => before + mark)
    .split('\n')
    .map((whole) => {
      let line = whole
      if (!quick.test(line)) return line
      if (line.length < 5000) line = literals(line, mark)
      const codeText =
        line.length > 2000 || (!/^\s*(?:<!--|\/\/|#|\*|\/\*)/.test(line) && codeLine.test(line))
      let out = '',
        done = 0
      for (const m of line.matchAll(name)) {
        const end = m.index + m[0].length,
          from = identifierAt(line, m)
        if (from < 0) continue
        // letters inside a base64 text
        const near = line.slice(Math.max(0, m.index - 64), end)
        if (/[+/][\w+/]*$/.test(near.slice(0, m.index - end)) && /[\w+/]{32}$/.test(near)) continue
        // A part of an address, a link or a template names nothing, unless a query gives it a value.
        const run = line.slice(Math.max(0, from - 200), end)
        if (/(?:https?:\/\/|\]\(#?|(?:^|\s)\/)[^\s=]*$/.test(run) && !/^=/.test(line.slice(end)))
          continue
        if (/\$\{[\w.$]*$/.test(run) && !/^:-/.test(line.slice(end))) continue
        const wide = line.length > 20000
        // Between two tags stands text: <p>api_key=X</p>
        const code =
          codeText && !/^[^\n]{0,400}[^=]>[^<>{}]*$/.test(line.slice(Math.max(0, from - 400), from))
        const left =
          !wide &&
          from > done &&
          precedes(line.slice(done, from), code, m[0], /^\s*[)）]/.test(line.slice(end)))
        if (left) {
          out += line.slice(done, done + left.start) + mark
          done += left.start + left.value.length
        }
        if (end < done) continue
        const text = line.slice(end, end + (wide ? 160 : 600)),
          option =
            /(?:^|\s)--?[\w-]*$/.test(line.slice(Math.max(0, m.index - 40), m.index)) &&
            /^\s+[^\s$<{-]/.test(text)
        const set = !wide && line.match(setting)
        const korean = text.match(hangul)
        const right =
          follows(text, code, !!m.groups.noun, line.slice(from, end), option) ||
          (set &&
            text[0] === '=' &&
            looks(set[1]) &&
            !vague.test(line.slice(from, end)) && { start: 1, value: set[1] }) ||
          (korean && { start: korean[0].lastIndexOf(korean[1]), value: korean[1] }) ||
          (!wide && !vague.test(m[0]) && m[0] !== 'pass' && later(text, code))
        const back = !left && !right && !wide && earlier(line.slice(done, from), m[0])
        if (back) {
          out += line.slice(done, done + back.start) + mark
          done += back.start + back.value.length
        }
        if (right) {
          out += line.slice(done, end + right.start) + mark
          done = end + right.start + right.value.length
        }
      }
      return out + line.slice(done)
    })
    .join('\n')
}

// exports.TOKEN and getToken() stand for a value without being one.
export const expression = (value) => access.test(value)
