import { worded as ordinary } from './labels.mjs'

// A password or a key written in a sentence has no quotes, = or variable name around it, as in
// '비밀번호는 …입니다'. Each rule finds a name for a password and the one word that is its
// value. A sentence about a password ('8자 이상', 'SHA-256으로 저장') has no such word.
const ko = '(?:비밀\\s?번호|비번|패스워드|암호)'
const en = '(?<![\\w-])(?:password|passwd|passcode|passphrase|pw)(?![\\w-])'
// Keys and tokens are named the same way in a sentence, and also as OPENAI_API_KEY.
const keyKo =
  '(?:(?:API|액세스|엑세스|접근|인증|비밀|시크릿|서비스|서명|암호화|개인|보안|라이선스)\\s?(?:키|토큰|시크릿)|시크릿(?![가-힣]*\\s?모드))'
const keyEn =
  '(?<![\\w-])(?:[a-z\\d]{1,30}[_-]){0,4}[a-z\\d]{0,30}?(?:(?:api|access|secret|private|service|signing|encryption|auth|license)[ _-]?(?:key|token|secret)|(?:refresh|bearer|session)[ _-]?token|(?:client|app|webhook|jwt)[ _-]?secret)(?![\\w-])'
const open = '(?:\\\\?["\'`“‘]|\\*\\*){0,2}'
const close = '(?:\\\\?["\'`”’]|\\*\\*){0,2}'

// Every run has a length, because one line can be a megabyte long. A value stops at a
// double quote, so that JSON and markup around it stay whole.
const char = "(?:[^\\s가-힣\"“”‘’'`\\\\<*]|\\*(?!\\*)|<(?!/)|['`](?=[\\w!@#$%^&])|\\\\(?![\"'`nrtu]))"
const last = '(?:[^\\s가-힣"“”‘’\'`\\\\<*.,;:)\\]}]|\\*(?!\\*))'
// Words that describe a password field or how it is stored, sizes, ranges, colors and
// selectors are not values. Neither are addresses, file names and expressions.
const plain = [
  'null|undefined|true|false|none|empty|string|number|boolean|text|input|hidden|visible|masked',
  'optional|required|valid|invalid|disabled|enabled|readonly|placeholder|label|button|toggle',
  'field|form|type|password|passwd|localstorage|sessionstorage|cookies?|keychain|https?',
  'hash(?:ed)?|salt(?:ed)?|plaintext|sha-?\\d+|md5|aes(?:-?\\w+)*|rsa(?:-?\\d+)?|hmac(?:-?\\w+)*',
  'bcrypt|scrypt|argon2\\w*|pbkdf2|base64|utf-?8|oauth\\d?(?:\\.\\d)?|2fa|totp|jwt|ascii|unicode|regex',
  'v?\\d+(?:\\.\\d+)+|\\d+(?:px|r?em|vh|vw|ms|s|%)|\\d+[-~]\\d+|#[\\da-f]{6}|[#.][a-z][a-z_-]*',
  '[\\w./@-]{1,120}\\.(?:[cm]?[jt]sx?|vue|svelte|py|html?|s?css|json|md|png|svg)',
].join('|')
const expression =
  '\\$?\\{|\\[|</?[a-z]|&(?:mut|str|string)\\b|https?://|type=|[a-z_$][\\w$]{0,80}(?:\\.[a-z_$][\\w$]{0,80}){0,8}[(\\[]'
const value =
  '(?!(?:' + plain + ')(?![\\w!@#$%^&-]))(?!' + expression + ')' + char + '{3,255}(?<=' + last + ')'
const run = '[^\\s가-힣"]{0,255}'
// Plain letters are usually an ordinary word. A digit or a symbol inside the word is not,
// unless a counting word follows it.
const units =
  '자|글자|자리|회|번|분|초|시간|일|월|년|개|명|건|원|점|가지|단계|이상|이하|characters?|chars?|digits?|letters?|times?|minutes?|days?'
const whole = '(?![\\w!@#$%^&*])(?!\\s{0,2}(?:' + units + ')(?![a-z]))(?![(\\[])'
const member = '(?![a-z_$][\\w$]{0,80}\\??\\.[a-z_$]|\\d{1,3}[},;\\])])'

const gap = '\\s{0,3}'
const adverb = '(?:(?:현재|지금은?|이제|임시로|바로|그냥)\\s{1,3})?'
const particle = '(?:\\s?(?:란|칸|창|(?:기본|초기)?값))?(?:는요?|은요?|이|가|을|를|로|에는?|도|만)?'
const copula =
  '(?:입니다|이에요|예요|이예요|이야|야(?![가-힣])|이다|임(?![가-힣])|였|이었|이고|이며|인데|이니|이라|라고)'
const colon =
  '["\'`*]{0,3}\\s{0,8}(?:[:：→]|=(?!=)|(?<=\\s)\\|(?=\\s))["\'`*]{0,2}\\s{0,8}(?!["\'`]\\s{0,8}[+,;)\\]}])'

// The same sentence rules find a password and a key. Only the names and what a value
// looks like differ.
function sentencesFor(ko, en, value, strong, mixed) {
  const any = '(?:' + ko + '|' + en + ')'
  // Letters, a digit and a symbol together are hardly anything but a password.
  const distinct = '(?=' + run + '\\d)(?=' + run + '[!@#$%^&*?~])' + mixed
  return [
    // 비밀번호는 hunter입니다, 암호는 hunter로 설정했습니다
    `(${any}(?:는|은)\\s{1,3}${adverb}${open})${value}(?=${close}${gap}${copula})`,
    `(${any}(?:는|은)\\s{1,3}${adverb}${open})${value}(?=${close}${gap}(?:으로|로)\\s{0,3}(?:설정|지정|정했|초기화)(?:했|하였|됐|되어|돼|된))`,
    // 비밀번호는 X, 비밀번호를 X로, 비밀번호 X, whatever comes after it
    `(${ko}${particle}\\s{1,3}${adverb}${open})${strong}`,
    // 비밀번호(X), but not an issue number such as 비밀번호(AB-12)
    `(${ko}\\s?\\(${open})(?![a-z]{1,5}\\d{0,2}-\\d{1,4}\\))${strong}`,
    `(${en}(?=[가-힣])${particle}\\s{1,3}${adverb}${open})${strong}`,
    // 비밀번호: X
    `(${ko}${particle}${colon}${open})${strong}`,
    // password: X, but not password: form.value1 or the number in {password:1}
    `(${en}${colon}${open})${member}${strong}`,
    // 비밀번호는 아래와 같습니다: X, 비밀번호 바꿨어. X야
    `(${ko}[가-힣 ]{1,24}[:：→]\\s{0,3}${open})${mixed}`,
    `(${ko}[가-힣 ]{1,24}[.,!]?\\s{1,3}${open})${mixed}(?=${close}${gap}${copula})`,
    // 비밀번호 바꿔줘 X로, 비번X
    `(${ko}[가-힣 ]{0,24}${open})${distinct}`,
    // X를 비밀번호로, X가 비밀번호입니다, X라는 비밀번호
    `((?:^|[\\s(])${open})${strong}(?=${close}${gap}(?:(?:을|를|이|가|은|는)\\s{1,3}(?:[가-힣]{1,8}\\s{1,2}){0,2}${ko}(?:로|입니다|이에요|예요|야|이다|임)|이?라는\\s{1,3}${ko}))`,
    // My password is X, the password was changed to X, password should be X
    `(${en}\\s{1,3}(?:(?:is|was|has been|to be|(?:should|must|will) be)(?:\\s{0,3}:)?\\s{1,3})(?:now\\s{1,3})?${open})${strong}`,
    `(${en}\\s{1,3}(?:(?:is|was|has been|to be|should be|must be|will be)\\s{1,3})?(?:(?:now|set|reset|changed|updated)\\s{1,3}){0,2}to\\s{1,3}${open})${strong}`,
    // password X, password - X
    `(${en}\\s{1,3}(?:[-–]\\s{1,3})?${open})${member}${mixed}`,
    // log in with password X
    `((?<![\\w-])(?:with|using)\\s{1,3}(?:the\\s{1,3})?${en}\\s{1,3}${open})${strong}`,
    // Use X as your password
    `((?<![\\w-])use\\s{1,3}${open})${strong}(?=${close}\\s{1,3}(?:as|for)\\s{1,3}(?:[a-z]{1,12}\\s{1,3}){0,3}${en})`,
  ]
}
const strong = '(?=' + run + '(?:\\d|[!@#$%^&*?~][\\w!@#$%^&*?~]))' + value + whole
// Further from the name, a value needs letters too. Numbers there count something else.
const mixed = '(?![#./(])(?=' + run + '[a-z])' + strong

// A key is longer than a password. Next to its name eight characters with a digit are
// enough. Further away it needs a long part that mixes letters and digits, or a UUID,
// because sizes, dates and names such as color-brand-500 follow these words too.
const keyRun = '[\\w+/=.:~-]{0,80}'
const uuid = '[\\da-f]{8}(?:-[\\da-f]{4}){3}-[\\da-f]{12}'
const long =
  '(?=' + keyRun + '(?:' + uuid + '|(?=[a-z+/]{0,80}\\d)(?=[\\d+/]{0,80}[a-z])[a-z\\d+/]{12}))'
const keyValue = '(?![\\w-]{0,80}(?:key|token|secret|키|토큰)(?![\\w-]))(?=[^\\s가-힣"]{8})' + value
// Two short looks instead of one nested one, which would read each run once per character.
const keyStrong = '(?:(?=' + run + '\\d)(?=' + run + '[a-z])|(?=' + run + '\\d{16}))' + keyValue + whole
const rules = [
  ...sentencesFor(ko, en, value, strong, mixed),
  // DB_PASSWORD=X inside a sentence
  `((?<![\\w$])(?:[a-z\\d]{1,30}_){1,4}(?:password|passwd|pw)\\s{0,3}=\\s{0,3}${open})${member}${strong}`,
  ...sentencesFor(keyKo, keyEn, keyValue, keyStrong, long + keyStrong),
  // A bare key, token or secret names many things, so only a long value counts.
  `((?<![\\w-])(?:[a-z\\d]{1,30}_){0,4}(?:key|token|secret|bearer)(?:${colon}|\\s{1,3}(?:is\\s{1,3})?)${open})${member}${long}${keyStrong}`,
  // supabaseKey: 'X', appkey=X, SSH_PRIVATE_KEY_BASE64=X
  `((?<![\\w$-])[\\w$-]{0,40}(?:key|token|secret)(?:_?(?:base64|b64|hex|value|prod|dev|test))?["'\`]?\\s{0,3}(?:[:=](?!=)|=>)\\s{0,3}["'\`]?)${long}${keyStrong}`,
  // encryption_key: "1234567890"
  `(${keyEn}["'\`]?\\s{0,3}[:=]\\s{0,3}["'\`])\\d{8,40}(?=["'\`])`,
  // <meta name="map-key" content="X">, headers.set('x-map-key', 'X')
  `((?:key|token|secret)["'\`]\\s{0,3}(?:,\\s{0,3}|(?:content|value)=)["'\`])${long}${keyStrong}`,
  `((?:키|토큰)${particle}(?:${colon}|\\s{1,3})${open})${long}${keyStrong}`,
]
// A random value without a digit is told from a name such as createUserWithEmail by capitals
// on both sides of a single small letter, so these rules alone look at the case.
const casedName =
  '(?:(?<![A-Za-z])(?:[A-Za-z\\d]{1,30}[_-]){0,4}[A-Za-z]{0,30}?(?:[Kk]ey|KEY|[Tt]oken|TOKEN|[Ss]ecret|SECRET|[Bb]earer)|키|토큰|시크릿)'
const casedValue = '(?=[A-Za-z]{0,80}[A-Z][a-z][A-Z])[A-Za-z]{20,255}(?![\\w(\\[]|\\.\\w)'
const cased = [
  `(${casedName}${particle}(?:${colon}|\\s?\\(|\\s{1,3}(?:is\\s{1,3})?)${open})${casedValue}`,
  `(${casedName}["'\`]\\s{0,3}(?:,\\s{0,3}|(?:content|value)=)["'\`])${casedValue}`,
  `((?:^|[\\s(])${open})${casedValue}(?=${close}\\s?(?:을|를|이|가|은|는|as|for)\\s{1,3}(?:[A-Za-z가-힣]{1,12}\\s{1,3}){0,3}${casedName})`,
]
const replacing = [
  ...rules.map((rule) => new RegExp(rule, 'gi')),
  ...cased.map((rule) => new RegExp(rule, 'g')),
]
// Where a name for a password has its value next to it, the value disappears whatever it looks
// like: plain letters, a few digits or a word. The names are read with their case, because
// `pass` counts in DB_PASS and dbPass, but not in bypass or passed.
const passName =
  '(?:[Pp]ass(?:[Ww]or[dt]|[Ww]d|[Pp]hrase|[Cc]ode)|PASS(?:WORD|WD|PHRASE|CODE)|' +
  '(?<![A-Za-z])(?:(?:db|user|admin|my|root|login|test|mail|smtp|ftp|ssh|sudo|require|master)?(?:pass|pwd?)|Pass|PASS|Pwd?|PWD?)|' +
  '(?<=[a-z\\d])(?:Pass|PASS|Pwd?|PWD?))s?\\d{0,3}' +
  '(?:(?<=PASS(?:WORDS?|WDS?|S|PHRASE|CODE)?)_(?!(?:MIN|MAX|LEN|LENGTH|HASH|SALT|FILE|PATH|URL|RESET|POLICY|RULE|REGEX|PATTERN|LABEL|EXPIRE|TTL)[A-Z_]*)[A-Z\\d]{1,20}){0,2}(?![A-Za-z\\d_])'
// The note a list adds to a name, as in '비밀번호(개발용): X', belongs to the name.
const koName =
  '(?:비밀\\s?번호|비번|패스워드|암호|パスワード|密码|密碼|[Cc]ontraseña|[Pp]asswort|[Ss]enha|[Mm]ot de passe|[Пп]ароль)(?:\\s?\\([^()\\n]{1,20}\\)(?=\\s{0,2}[:：=→]))?'
export const words =
  plain +
  '|pass(?:ed|es)?|fail(?:ed|s)?|ok|okay|success|error|warn(?:ing)?|skip(?:ped)?|on|off|yes|no|any|unknown|object|self|this|default|value' +
  '|missing|wrong|incorrect|expired|reset|change|forgot|show|hide|confirm|current|new|old|must|should|minimum|maximum|strong|weak|same' +
  '|(?:current|new|confirm|one-time)-(?:password|code)|(?:user)?name|e-?mail|login|validation|verification|encryption|cipher|crypto\\w*|credentials?|manager|modal|page|screen'
const quoted = '(?<q>\\\\?["\'`])'
const literal =
  '(?!(?i:' +
  words +
  ')\\\\?["\'`])(?!\\$|\\{|<|%[sd(]|https?:|\\.{0,2}/|\\[비공개)(?:(?!\\k<q>)[^\\s가-힣]){3,256}(?=\\k<q>)'
const string = quoted + ')' + literal
// A digit or a symbol with letters, or many digits, but not a name such as #login-2 or step-2.
const odd =
  '(?=[^\\s가-힣"\'`]{0,255}[\\d!@$%^&*?~+])(?=[^\\s가-힣"\'`]{0,255}[A-Za-z]|\\d{6})(?![#.]?[a-z][a-z\\d]{0,30}(?:[-_:][a-z\\d]{1,30}){1,8}["\'`])(?!\\d{1,5}(?:px|em|rem|%|ms|s)["\'`])(?![\\w$.]{0,60}[([])'
// Without quotes a value ends at a space. An expression, a variable and a path are not values.
const loose =
  '(?!(?i:' +
  words +
  ')(?![\\w!@#$%^&*-]))(?!["\'`$<({\\[%/~!\\\\]|&(?:mut\\s|\\w)|your[-_ ]|\\.{1,2}/|(?i:' +
  expression +
  ')|[A-Za-z_$][\\w$]{0,80}\\??\\.[A-Za-z_$]|[A-Z][A-Z\\d]{0,30}(?:_[A-Z\\d]{1,30}){1,6}(?![\\w!@#$%^&*]))' +
  '(?:[^\\s가-힣"\'`,;)}\\]|<>&\\\\]|&(?![\\w-]{1,40}=)){3,255}'
// After a command option or an account a value ends only at a space, whatever symbols it has.
const typedIn = '(?![$<{[-]|\\.{0,2}/|(?i:' + words + ')(?!\\S))[^\\s가-힣"\']{3,255}'
// In code, `password=form;` and `{ password: next }` pass a variable on.
const variable = '(?![A-Za-z_$]{1,60}\\s{0,2}[;,)}]|[\\w$]{1,5}\\s{0,2}[;,)}])'
const derived =
  '(?![\\w$]{0,60}(?:Pass|Pw|Hash|Value|Input|Field|Form|Text|Schema|Ref|State|Data|Type)(?![a-z]))'
const ends = '(?=["\'`*]{0,3}[.!]?(?:\\s{0,3}$|\\s{1,3}[가-힣#(/|<-]))'
const typed = '(?:\\s{0,3}:\\s{0,3}[A-Za-z]{1,20}(?=\\s{0,3}=))?'
const same = '(?:===?|!==?|:=|=>|=|:|\\?\\?|\\|\\|)'
const attribute = '=\\s{0,3}\\{?\\s{0,3}'
const signIn =
  '(?i:log_?in|sign_?in|sign_?up|authenticate|authorize|basic_?auth|password_?auth|create_?user)\\w{0,30}'
const ways = '(?:로그인|접속|설정|지정|변경|바꿔|바꾸|바꿀|초기화|맞춰|입력|해\\s?줘|해주|하면|써|쓰)'
const word = '(?!(?i:' + words + ')(?![\\w!@#$%^&*-]))(?!' + expression + ')'
const letters = word + '[A-Za-z][^\\s가-힣"“”‘’\'`\\\\<*()|,.;:]{2,254}'
const labeled = [
  // DB_PASS = 'X', pass: "X", if (password === 'X'), process.env.PASS || 'X', $row['pass'] = 'X'
  `(${passName}\\\\?["'\`]?\\]?${typed}\\s{0,20}${same}\\s{0,20}\\{?${string}`,
  // if ('X' === password)
  `((?:^|[^\\w$)\\]])${string}(?=\\k<q>\\s{0,3}[!=]==?\\s{0,3}[\\w$.]{0,80}${passName})`,
  // getenv('DB_PASS', 'X'), fill('#password', 'X'), setItem('password', 'X')
  `((?:get|fill|type|set|append|env|input|sendKeys)\\w{0,20}\\(\\s{0,8}["'\`][^"'\`\\n]{0,80}(?:${passName}|${koName})[^"'\`\\n]{0,12}["'\`]\\s{0,8},\\s{0,8}${string}`,
  // getByLabel('비밀번호').fill('X')
  `((?:${passName}|${koName})[^"'\`\\n]{0,12}["'\`]\\s{0,3}\\)\\s{0,8}\\.\\w{1,24}\\(\\s{0,8}${string}`,
  // setPassword('X'), changePassword(user, 'X')
  `(${passName}\\(\\s{0,8}(?:[^()"'\`\\n]{0,80},\\s{0,8})?${string}`,
  // <input type="password" value="X">
  `(\\btype${attribute}\\\\?["'\`]password\\\\?["'\`][^<>\\n]{0,300}[vV]alue${attribute}${string}`,
  `(\\b(?:default)?[vV]alue${attribute}${string}(?=[^<>\\n]{0,300}\\btype${attribute}\\\\?["'\`]password\\\\?["'\`])`,
  // login('admin', 'X') names no password, but its second text is one.
  `((?<![A-Za-z])(?:[\\w$]{1,40}\\.){0,3}${signIn}\\(\\s{0,8}(?:[^()"'\`\\n]{0,80},\\s{0,8})?["'\`][^"'\`\\s]{1,80}["'\`]\\s{0,3},\\s{0,8}${string}`,
  // password is 'X', 비밀번호 'X'
  `((?<![\\w-])(?i:password|passwd|passphrase|passcode|pw)\\s{1,3}(?:(?:is|was|to|as)\\s{1,3})?${string}`,
  `(${koName}${particle}\\s{1,3}${adverb}${string}`,
  // name="db.password" value="X", <property name="db.password">X</property>
  `(["'\`][\\w.:-]{0,60}${passName}["'\`]\\s{1,4}(?:value|content|default)${attribute}${string}`,
  `(\\b(?:name|key|id)=["'][\\w.:-]{0,60}${passName}["'][^<>\\n]{0,80}>)${loose}(?=</)`,
  // String::from("X"), define('DB_PASSWORD', 'X'), toBe("X"): a text a little further on is
  // the value when it looks like one.
  `((?:(?!(?<![A-Za-z_])pass(?![A-Za-z_]))${passName}|${koName})(?:(?!,\\s{0,3}["'\`]?[\\w$-]{1,30}["'\`]?\\s{0,3}[:=]\\s{0,3}["'\`])[^;\\n]){1,60}?${quoted})${odd}${literal}`,
  `(${passName}["'\`]\\s{0,3},\\s{0,3}(?:default|value)\\s{0,3}[:=]\\s{0,3}${string}`,
  // f('admin', 'X') // password
  `(${string}(?=\\k<q>[)\\];,\\s]{0,6}(?://|#|--)\\s{0,3}[^\\n]{0,30}?(?:(?i:password|passwd|passcode|pwd?)(?![A-Za-z])|${koName}))`,
  // echo "X" | login --password-stdin, zip -P X
  `(\\becho\\s{1,3}(?:-n\\s{1,3})?["']?)${loose}(?=["']?\\s{0,3}\\|[^\\n]{0,120}(?:password|passwd|sudo\\s{1,3}-S))`,
  `((?<![\\w-])(?:un)?zip\\s(?:[^\\n]{0,120}\\s)?-P\\s{0,3}["']?)${loose}`,
  // pw는 X 로 로그인
  `((?<![\\w-])(?i:password|passcode|pw)${particle}\\s{1,3}${adverb}${open})${letters}(?=${close}\\s{0,3}(?:${copula}|(?:으로|로)\\s{1,3}${ways}))`,
  // The password for the staging box is X
  `((?<![\\w-])(?i:password|passphrase|passcode)(?:\\s{1,3}[A-Za-z-]{1,20}){1,6}\\s{1,3}(?:is|was)\\s{1,3}${open})(?=[^\\s가-힣]{0,255}[A-Za-z])(?=[^\\s가-힣]{0,255}[\\d!@#$%^&*?~]\\w)${loose}`,
  // log in with passcode 909090
  `((?:with|using|and)\\s{1,3}(?:the\\s{1,3})?(?i:password|passcode|pin|pw)\\s{1,3})\\d{4,12}(?![\\w.:-])(?!\\s{1,3}(?i:times|characters|digits|attempts|users))`,
  // requirepass X, ENV REDIS_PASSWORD X
  `((?:^|\\s)(?:[A-Z\\d]{1,30}_){0,4}(?:PASS(?:WORD|WD)?|PWD)\\s{1,4})(?!\\d{1,3}(?!\\S))${loose}(?=\\s{0,3}$)`,
  `((?:^|\\s)(?:requirepass|masterauth)\\s{1,4})${loose}`,
  // <password>X</password>
  `(<(?:\\w{1,20}:)?${passName}>)${loose}(?=</)`,
  // A line of an .env file: DB_PASS=X
  `(^\\s{0,8}(?:export\\s{1,3})?(?:[A-Z\\d]{1,30}_){0,6}(?:[A-Z\\d]{0,20}PASS(?:WORD|WD|PHRASE|CODE)?|PWD?)(?:_[A-Z\\d]{1,20}){0,2}=)(?!\\d{1,3}(?!\\S)|(?i:process|import|os|env|config)\\.)${typedIn}(?=\\s{0,3}$)`,
  // 비밀번호: ab(12cd, an open bracket that nothing closes
  `((?:${koName}|(?<![\\w-])(?:password|pw))${particle}(?:${colon}|\\s{1,3})${open})(?=[^\\s가-힣)]{0,60}\\d)(?=[^\\s가-힣)]{1,60}\\()[^\\s가-힣)"']{4,60}(?![^\\s가-힣])`,
  // password = "한글12"
  `((?:${passName}|${koName})\\\\?["'\`]?\\]?\\s{0,20}(?:${same}|${particle})\\s{0,20}${quoted})[\\w가-힣]{0,60}[가-힣]\\d{2,20}(?=\\k<q>)`,
  // DB_PASS=X, --password=X, ?pw=X&next=1
  `(${passName}=(?!=))(?!\\d{1,6}(?![\\w!@#$%^&*]))${variable}${loose}`,
  `((?:[Pp]ass(?:word|wd|phrase|code)|PASS(?:WORD|WD|PHRASE|CODE)|비밀번호)=)\\d{4,20}(?![\\w.])`,
  `(${passName}\\s{1,8}=\\s{1,8})(?!\\d{1,6}(?![\\w!@#$%^&*]))${variable}${derived}${loose}${ends}`,
  // Server=db;Password=X;
  `((?i:(?:server|host|data source|uid|user(?: id)?|database|port)=[^;\\n"']{0,80};(?:[^;=\\n"']{1,40}=[^;\\n"']{0,80};){0,8}(?:password|pwd)=))${loose}`,
  // tool --password X, curl -u admin:X, mysql -pX, sshpass -p X
  `((?<![\\w-])--?(?:password|passwd|pass|pwd?)\\s{1,3}["']?)${typedIn}`,
  `((?<![\\w-])(?:curl|wget)\\s[^\\n]{0,300}?\\s?(?:-u|--user)\\s{0,3}["']?[^\\s:"']{1,80}:)${loose}`,
  `((?<![\\w-])(?:mysql\\w{0,12}|mariadb\\w{0,12})\\s(?:[^\\n]{0,200}\\s)?-p)(?!\\w{0,3}(?!\\S))${loose}`,
  `((?<![\\w-])sshpass\\s{1,3}-p\\s{0,3}["']?)${loose}`,
  // pass: X with a digit or a symbol, DB_PASS: X and password: X in a list or a sentence
  `(${passName}["'\`*]{0,3}\\s{0,4}:\\s{1,8}["'\`*]{0,2})(?=[^\\s가-힣]{0,255}(?:\\d|[!@#$%^&*?~]))(?!\\d{1,6}(?![\\w!@#$%^&*]))(?![\\w$]{1,60}\\s{0,2}[;,)}]|[=!<>&|?+*-])${loose}(?!\\s{0,3}(?:[=!<>]=|[?&|+*<>(]))`,
  `((?:(?<![\\w$])(?=[A-Z])|(?<![{(,]\\s{0,8}[\\w$"'\`]{0,40}))${passName}["'\`*]{0,3}\\s{0,4}:\\s{1,8}["'\`*]{0,2})${variable}${derived}${loose}${ends}`,
  // 비밀번호: X, 비밀번호 → X, | 비밀번호 | X |, 암호(X)
  `(${koName}${particle}${colon}${open})(?![A-Za-z_$][\\w$]{0,80}\\??\\.[A-Za-z_$])${letters}(?![(\\[])`,
  `(${koName}\\s?\\(${open})(?![A-Za-z]{1,5}\\d{0,2}-\\d{1,4}\\))${letters}(?=${close}\\))`,
  // 비밀번호 X 입니다, 비밀번호 X로 로그인, 비밀번호에 X를 입력, X를 비밀번호로 써
  `(${koName}${particle}\\s{1,3}${adverb}${open})${letters}(?=${close}\\s{0,3}(?:${copula}|인\\s{1,3}(?:계정|사용자|유저|아이디)|(?:으로|로)\\s{1,3}${ways}))`,
  `(${koName}\\s?(?:란|칸|창)?에는?\\s{1,3}${open})${letters}(?=${close}\\s{0,3}(?:을|를)\\s{1,3}(?:입력|넣|치|쓰|써))`,
  `((?:^|[\\s(])${open})${letters}(?=${close}\\s{0,3}(?:을|를)\\s{1,3}${koName}로\\s{1,3}${ways})`,
  `(${koName}(?:는|은)?\\s{1,3}${adverb}${open})${letters}(?=${close}\\s{0,2}[.!,]?\\s{0,3}$)`,
  // The password is X.
  `((?<![\\w-])(?i:password|passphrase|passcode)\\s{1,3}is\\s{1,3})(?![A-Za-z]{0,60}(?:ed|ing|ly|en[td]?|ect|ive|ble|ful|ous|[oa]ry|al|ic|ys)(?![A-Za-z]))(?=[A-Za-z]{7})${letters}(?=[.!]?\\s{0,3}(?:$|[가-힣]))`,
  // 테스트 계정 test / X names nothing either. A digit or a symbol with letters tells it from a word.
  `((?:계정|아이디|로그인)(?:\\s?정보)?(?:은|는|이|가)?\\s{0,2}[:：=]?\\s{0,3}[\\w.@+-]{1,60}\\s{0,3}[/|,:]\\s{0,3}${open})(?=[^\\s가-힣]{0,255}[A-Za-z])(?=[^\\s가-힣]{0,255}[\\d!@#$%^&*?~])(?![\\w./-]{1,120}/|[A-Za-z]{1,12}[-_]?\\d{1,2}(?![\\w!@#$%^&*]))${typedIn}`,
]
const labels = labeled.map((rule) => new RegExp(rule, 'gm'))
const label = labeled.map((rule) => new RegExp(rule, 'm'))
// passwords = ['X', 'Y'] names each text in the list.
const list = new RegExp(`(${passName}["'\`]?\\s{0,8}[:=]\\s{0,8}\\[)([^\\]\\n]{1,2000})`, 'g')
const item = new RegExp(`(${string}`, 'g')
// INSERT INTO users (login, password) VALUES ('root', 'X') names each value by its column.
const insert =
  /(\binsert\s{1,8}into\s{1,8}[\w."`]{1,120}\s{0,8}\(([^()\n]{1,1000})\)\s{0,8}values\s{0,8}\()([^()\n]{1,2000})(?=\))/gi
const column = new RegExp(`(?:${passName})["\`\\]]?\\s*$`)
const hideList = (text, mark) =>
  text
    .replace(list, (_, before, items) => before + items.replace(item, (_, quote) => quote + mark))
    .replace(insert, (all, before, names, values) => {
      const cells = values.split(/,(?=(?:[^']*'[^']*')*[^']*$)/)
      const hidden = names.split(',').map((name) => column.test(name))
      if (!hidden.includes(true)) return all
      return (
        before +
        cells.map((cell, i) => (hidden[i] ? cell.replace(/'[^']{3,}'/, `'${mark}'`) : cell)).join(',')
      )
    })

const whichever = new RegExp(rules.join('|'), 'i')
const either = new RegExp(cased.join('|'))
// Most lines name neither, and looking for a name is far quicker than trying every rule.
const named =
  /비밀|비번|패스워드|암호|パスワード|密码|密碼|contrase|senha|парол|시크릿|토큰|키|pass|pw|key|token|secret|bearer/i
const account =
  /계정|아이디|로그인|passcode|\bpin\b|zip|log_?in|sign_?(?:in|up)|auth|create_?user|curl|wget|mysql|mariadb/i

export function redactSentences(text, mark) {
  let safe = String(text)
  const keep = (found, before) => {
    const value = found.slice(before.length)
    return value.length < 4 || /^&\w|^!!\w+$|^\)\s?[.,;]/.test(value)
      ? found
      : ordinary(value)
        ? found
        : before + mark
  }
  if (named.test(safe)) for (const rule of replacing) safe = safe.replace(rule, keep)
  if (named.test(safe) || account.test(safe)) {
    safe = hideList(safe, mark)
    for (const rule of labels) safe = safe.replace(rule, keep)
  }
  return safe
}

// A key spans many lines. It is removed before a text is read line by line, and the line
// breaks stay, so every other line keeps its number.
const head = '-----BEGIN [A-Z\\d ]{0,40}(?:PRIVATE KEY(?: BLOCK)?|CERTIFICATE)-----'
const rest =
  '[^\\n]*(?:\\n[ \\t]*(?:[>*+/-][ \\t]*)?["\'`]?(?:[A-Za-z\\d+/=]{16,}|[A-Za-z\\d+/]{1,80}={1,2}|(?:Proc-Type|DEK-Info|Version|Comment):)[^\\n]*|\\n[ \\t]*(?=\\n))*'
const block = new RegExp(
  `${head}(?:(?:(?!-----BEGIN )[\\s\\S]){0,20000}?-----END [A-Z\\d ]{1,60}-----|${rest})`,
  'g',
)
export const withoutKeys = (text, mark = '[비공개]') =>
  String(text).replace(block, (found) => mark + '\n'.repeat(found.split('\n').length - 1))
