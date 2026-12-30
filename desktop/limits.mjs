// Limits and patterns that several modules, a page or a screen decide with. Each is written once
// here, free of file access, so what a field accepts is what the project keeps.

export const maxText = {
  title: 90,
  condition: 800,
  check: 1000,
  goal: 600,
  plan: 4000,
  planned: 400,
  actual: 600,
  note: 800,
  message: 8000,
  selection: 600,
  pageTitle: 70,
  sceneTitle: 48,
  milestone: 64,
  thread: 80,
  imageRequest: 2400,
  repository: 1200,
  branch: 200,
  model: 100,
  testName: 240,
  testNote: 600,
  error: 300,
  // The label of a link or button in the code, a part's note and a section of a preview.
  link: 80,
  partNote: 300,
  section: 120,
  // How one element is written in a message that points at several.
  mark: 40,
  // One line of a history or of what is on a screen, and the name of a control a plan asks for.
  line: 150,
  control: 58,
}
export const maxCount = {
  mismatches: 80,
  // The code one claim may cite, and the steps and tests one check may take.
  evidence: 6,
  steps: 4,
  units: 4,
  observations: 1000,
  // The elements a screen's plan names, and the ones one message points at.
  elements: 40,
  // Sentences of a plan one analysis compares with the code, in a project of one part and of many.
  compared: 240,
  comparedWide: 400,
  // Actions one question about what an analysis left out may name.
  followUps: 16,
  mentions: 40,
}
// How much of a project one scan reads.
export const maxScan = { files: 3000, entries: 20000, links: 6000, todo: 30 }
// Larger files are not parsed, and a change never writes one.
export const maxSource = 500000
export const maxFile = 1000000

// Lines of code that can stand for an implementation, and the text they may hold.
export const maxLines = 50
export const maxQuote = 12000
export const lastLine = (start) => start + maxLines - 1

// What a page reports about itself. The functions that read it run inside the page, so the
// values travel with them.
export const pageLimits = {
  label: 65,
  key: 100,
  state: 60,
  value: 72,
  targets: 160,
  // A longer timer is not waited for.
  timer: 5500,
  // A picture the page made.
  side: 5000,
  bytes: 16000000,
}
export const inPage = (fn) => '((pageLimits)=>' + String(fn) + ')(' + JSON.stringify(pageLimits) + ')'

export const patterns = {
  id: /^[a-f0-9-]{36}$/,
  testFile: /\.(?:test|spec)\.[cm]?[jt]sx?$/,
  openItem: /^\s*(?:[-*+]|\d+[.)])\s+\[ \]/,
  script: /\.[cm]?[jt]sx?$/i,
  source: /\.(?:[cm]?[jt]sx?|html?|vue|svelte)$/i,
  experiment: /^experiments\/([\w-]+)\/index\.html$/,
  between: /사이|\bbetween\b/i,
  personal: /내\s*(정보|기록|순위|점수)|개인|나의/,
}
