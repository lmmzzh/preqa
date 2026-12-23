import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'

export const dataRoot = path.join(
  homedir(),
  'Library',
  'Application Support',
  'PreQA',
)
export const sha = (x: string | Buffer) =>
  createHash('sha256').update(x).digest('hex')
export const json = (value: unknown) => JSON.stringify(value, null, 2) + '\n'
export function must(value: unknown, msg: string): asserts value {
  if (!value) throw new Error(msg)
}
export function key(name: string) {
  must(
    typeof name === 'string' &&
      /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(name) &&
      !Object.hasOwn(Object.prototype, name),
    'Invalid ID',
  )
  return name
}
export function within(root: string, file: string) {
  must(
    typeof file === 'string' &&
      file.length &&
      !path.isAbsolute(file) &&
      !/[\0-\x1f\\]/.test(file),
    'Invalid relative path',
  )
  let dest = path.resolve(root)
  for (const part of file.split('/')) {
    must(part && part !== '.' && part !== '..', 'Path escapes input directory')
    dest = path.join(dest, part)
    must(
      !fs.lstatSync(dest, { throwIfNoEntry: false })?.isSymbolicLink(),
      'Symlink in evidence',
    )
  }
  return dest
}
export function read(root: string, file: string) {
  const name = within(root, file)
  const stat = fs.statSync(name)
  must(
    stat.isFile() && stat.size <= 32 * 1024 * 1024,
    'Expected a regular file up to 32 MiB',
  )
  return fs.readFileSync(name)
}
export function write(name: string, content: string | Buffer) {
  fs.mkdirSync(path.dirname(name), { recursive: true, mode: 0o700 })
  const tmp = name + '.' + process.pid + '.tmp'
  fs.writeFileSync(tmp, content, { flag: 'wx', mode: 0o600 })
  fs.renameSync(tmp, name)
}
export type Case = {
  id: string
  expected: string
  source: string
  required: boolean
  evidence: string[]
  checks?: string[]
  test?: string
  actions?: string[]
  blockedBy?: string
}
export type Session = {
  id: string
  folder: string
  kind: 'sim' | 'xcode'
  device: string
  os: string
  role: 'initial' | 'retest' | 'probe'
  parent?: string
  round: number
  cases: string[]
  scheme?: string
  script?: string
  receipt?: string
  deviceHash?: string
}
export type Plan = {
  schema: 1
  id: string
  project: string
  build: string
  scope: string
  cases: Case[]
  sessions: Session[]
  gaps: string[]
}
export type Verdict = 'PASS' | 'FAIL' | 'INCOMPLETE' | 'BLOCKED' | 'REVIEW'
export type Row = {
  session: string
  id: string
  status: Verdict
  raw: string
  reason: string
  files: { name: string; file: string; sha256: string }[]
}
export function label(v: unknown): v is string {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= 2048
}
function names(list: string[], empty = false) {
  must(
    Array.isArray(list) &&
      (empty || list.length > 0) &&
      list.every(label) &&
      new Set(list).size === list.length,
    'Expected distinct strings',
  )
}
export function checkPlan(p: Plan) {
  must(
    p.schema === 1 && [p.project, p.build, p.scope].every(label),
    'Missing project, scope or build',
  )
  key(p.id)
  names(p.gaps, true)
  names(p.cases.map((c) => key(c.id)))
  names(p.sessions.map((s) => key(s.id).toLowerCase()))
  must(
    p.cases.some((c) => c.required),
    'No required case',
  )
  for (const c of p.cases) {
    must(
      label(c.expected) && label(c.source) && typeof c.required === 'boolean',
      'Incomplete case ' + c.id,
    )
    names(c.evidence)
    if (c.actions) names(c.actions)
    if (c.blockedBy !== undefined)
      must(label(c.blockedBy), 'Invalid precondition signal')
  }
  const slots = new Set<string>()
  const exports = new Set<string>()
  for (const s of p.sessions) {
    must(
      ['initial', 'retest', 'probe'].includes(s.role) &&
        ['sim', 'xcode'].includes(s.kind) &&
        [s.folder, s.device, s.os].every(label) &&
        Number.isSafeInteger(s.round) &&
        s.round > 0,
      'Invalid session ' + s.id,
    )
    names(s.cases)
    const exportKey = json([
      s.kind,
      s.folder.toLowerCase(),
      s.kind === 'sim' ? s.round : 0,
    ])
    must(!exports.has(exportKey), 'A capture cannot count as two sessions')
    exports.add(exportKey)
    if (s.deviceHash !== undefined)
      must(/^[a-f0-9]{64}$/.test(s.deviceHash), 'Invalid device hash')
    if (s.script !== undefined)
      must(/^[a-f0-9]{64}$/.test(s.script), 'Invalid script hash')
    if (s.role === 'retest') {
      const prev = p.sessions.find((x) => x.id === s.parent)
      must(
        prev?.role === 'initial' &&
          prev.device === s.device &&
          prev.os === s.os &&
          prev.kind === s.kind &&
          s.cases.every((id) => prev.cases.includes(id)),
        'Retest needs matching initial session',
      )
    }
    for (const id of s.cases) {
      const c = p.cases.find((x) => x.id === id)
      must(c, 'Unknown case ' + id)
      if (s.kind === 'sim') {
        names(c.checks!)
        for (const file of [...c.evidence, ...c.checks!]) key(file)
      } else
        must(
          label(c.test) && c.test.includes('/') && label(s.scheme),
          'Missing test identifier or scheme',
        )
      const slot = json([
        s.kind,
        s.folder.toLowerCase(),
        s.kind === 'sim' ? s.round : 0,
        s.kind === 'sim' ? id : c.test,
      ])
      must(!slots.has(slot), 'Duplicate evidence slot')
      slots.add(slot)
    }
  }
  for (const c of p.cases.filter((c) => c.required))
    must(
      p.sessions.some((s) => s.role === 'initial' && s.cases.includes(c.id)),
      'Missing initial slot ' + c.id,
    )
  return p
}
export function verdict(p: Plan, rows: Row[]) {
  const required = rows.filter(
    (r) =>
      p.cases.find((c) => c.id === r.id)?.required &&
      p.sessions.find((s) => s.id === r.session)?.role !== 'probe',
  )
  if (required.some((r) => r.status === 'FAIL')) return 1
  if (
    !required.length ||
    required.some((r) => ['INCOMPLETE', 'BLOCKED'].includes(r.status))
  )
    return 2
  if (required.some((r) => r.status !== 'PASS')) return 3
  return 0
}
