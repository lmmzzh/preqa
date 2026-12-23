import fs from 'node:fs'
import path from 'node:path'
import {
  checkPlan,
  dataRoot,
  json,
  key,
  must,
  read,
  sha,
  verdict,
  write,
  type Plan,
  type Row,
} from './model.js'
import { collect } from './import.js'

function home(id: string) {
  return path.join(dataRoot, 'runs', key(id))
}
function escape(v: string) {
  return String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}
const e = escape
export function freeze(p: Plan) {
  checkPlan(p)
  const dir = home(p.id)
  const dest = path.join(dir, 'plan.json')
  fs.mkdirSync(dir, { recursive: true })
  if (!fs.existsSync(dest)) fs.writeFileSync(dest, json(p), { flag: 'wx' })
  must(
    read(dir, 'plan.json').toString() === json(p),
    'Run already exists with another plan. Choose a new id.',
  )
  return dir
}
export function ingest(p: Plan, source: string, session?: string) {
  const dir = freeze(p)
  must(fs.statSync(source).isDirectory(), 'Source must be a directory')
  if (session)
    must(
      p.sessions.some((s) => s.id === session),
      'Unknown session',
    )
  for (const s of p.sessions) {
    if (session && session !== s.id) continue
    const folder = path.join(dir, s.id)
    const tmp = fs.mkdtempSync(path.join(dir, '.import-'))
    try {
      const rows = collect(source, p, s, tmp)
      const data = json({ plan: sha(json(p)), rows })
      if (fs.existsSync(folder)) {
        must(
          read(folder, 'rows.json').toString() === data,
          'Conflicting import for ' +
            s.id +
            '. Keep the first result and use a new run or retest.',
        )
      } else {
        write(path.join(tmp, 'rows.json'), data)
        fs.renameSync(tmp, folder)
      }
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  }
  return render(p.id)
}
function table(p: Plan, r: Row) {
  const s = p.sessions.find((s) => s.id === r.session)!
  const c = p.cases.find((c) => c.id === r.id)!
  const items = r.files.map((f) => {
    const href = e(s.id + '/' + f.file)
    return (
      '<a href="' +
      href +
      '">' +
      (f.file.endsWith('.png')
        ? '<img loading="lazy" src="' + href + '" alt="">'
        : '') +
      e(f.name) +
      '</a>'
    )
  })
  return (
    '<details' +
    (r.status === 'PASS' ? '' : ' open') +
    '><summary><span class="flag ' +
    r.status +
    '">' +
    r.status +
    '</span><b>' +
    e(c.id) +
    '</b> ' +
    e(c.expected) +
    '</summary><p>' +
    e(r.reason) +
    '</p><small>' +
    e(c.source) +
    ' · ' +
    (c.required ? 'Required' : 'Optional') +
    ' · Raw ' +
    e(r.raw) +
    (c.test && s.kind === 'xcode' ? ' · ' + e(c.test) : '') +
    '</small><div class="files">' +
    items.join('') +
    '</div></details>'
  )
}

export function render(id: string) {
  const dir = home(id)
  const p: Plan = checkPlan(JSON.parse(read(dir, 'plan.json').toString()))
  must(p.id === id, 'Run mismatch')
  const rows: Row[] = []
  const sessions = p.sessions.map((s) => {
    const base = path.join(dir, s.id)
    let captured: Row[]
    try {
      const data = JSON.parse(read(dir, s.id + '/rows.json').toString())
      must(
        data.plan === sha(json(p)) && data.rows.length === s.cases.length,
        'Snapshot mismatch',
      )
      captured = s.cases.map((caseId, i) => {
        const row: Row = data.rows[i]
        must(
          row.id === caseId &&
            row.session === s.id &&
            ['PASS', 'FAIL', 'INCOMPLETE', 'BLOCKED', 'REVIEW'].includes(
              row.status,
            ),
          'Invalid snapshot',
        )
        try {
          must(row.files.length, 'No evidence')
          for (const f of row.files) {
            must(
              /^files\/[a-f0-9]{64}\.(png|txt)$/.test(f.file) &&
                sha(read(base, f.file)) === f.sha256,
              'Missing or changed attachment',
            )
          }
        } catch {
          if (row.files.length || row.status !== 'INCOMPLETE')
            return {
              ...row,
              status: 'INCOMPLETE' as const,
              files: [],
              reason: 'Evidence missing or changed',
            }
        }
        return row
      })
    } catch {
      captured = s.cases.map((caseId) => ({
        session: s.id,
        id: caseId,
        status: 'INCOMPLETE',
        files: [],
        reason: 'No valid snapshot',
        raw: '—',
      }))
    }
    rows.push(...captured)
    const passed = captured.filter((r) => r.status === 'PASS').length
    return { ...s, passed, total: captured.length }
  })
  const code = verdict(p, rows)
  const groups = ['initial', 'retest', 'probe'].map((role) => {
    const list = sessions.filter((s) => s.role === role)
    return {
      role,
      passed: list.reduce((n, s) => n + s.passed, 0),
      total: list.reduce((n, s) => n + s.total, 0),
    }
  })
  const decisions = [
    'Required checks passed',
    'Product check failed',
    'Evidence incomplete',
    'Review required',
  ]
  const head =
    '<p class="kicker">PREQA / PRIVATE REPORT · ' +
    e(id) +
    '</p><h1>' +
    e(p.project) +
    '</h1><p>' +
    e(p.build) +
    ' · ' +
    e(p.scope) +
    '</p><h2 class="decision d' +
    code +
    '">' +
    decisions[code] +
    '</h2>' +
    '<div class="counts">' +
    groups
      .map(
        (g) =>
          '<div>' + g.role + '<b>' + g.passed + ' / ' + g.total + '</b></div>',
      )
      .join('') +
    '</div>' +
    '<p>Passed attempts by group. Retests never replace original results. Probes do not affect the decision. Scope only. The developer decides whether to hand off.</p>'
  const gaps =
    '<h2>Outside this check</h2><ul>' +
    p.gaps.map((g) => '<li>' + e(g) + '</li>').join('') +
    '</ul>'
  const byTarget = new Map<string, { pass: number; total: number }>()
  for (const s of sessions.filter((s) => s.role === 'initial')) {
    const target = s.device + ' · iOS ' + s.os
    const totals = byTarget.get(target) ?? { pass: 0, total: 0 }
    totals.pass += s.passed
    totals.total += s.total
    byTarget.set(target, totals)
  }
  const summary =
    '<h2>Initial attempts by target</h2><ul>' +
    [...byTarget]
      .map(
        ([name, v]) =>
          '<li>' + e(name) + ' · ' + v.pass + '/' + v.total + '</li>',
      )
      .join('') +
    '</ul>'
  const body = sessions
    .map(
      (s) =>
        '<section><small>' +
        e(s.role.toUpperCase()) +
        ' · ' +
        e(s.id) +
        ' · ROUND ' +
        s.round +
        (s.parent ? ' · RECHECK OF ' + e(s.parent) : '') +
        '</small><h2>' +
        e(s.device) +
        ' · iOS ' +
        e(s.os) +
        ' <em>' +
        s.passed +
        '/' +
        s.total +
        '</em></h2>' +
        rows
          .filter((r) => r.session === s.id)
          .map((r) => table(p, r))
          .join('') +
        '</section>',
    )
    .join('')
  const result = {
    schema: 1,
    id,
    project: p.project,
    build: p.build,
    scope: p.scope,
    gaps: p.gaps,
    plan: sha(json(p)),
    code,
    groups,
    sessions,
    rows,
  }
  const manifest = {
    schema: 1,
    id,
    plan: result.plan,
    build: p.build,
    sessions: sessions.map((s) => ({
      session: s.id,
      device: s.device,
      os: s.os,
      scheme: s.scheme,
      script: s.script,
      attachments: rows
        .filter((r) => r.session === s.id)
        .flatMap((r) => r.files.map((f) => ({ case: r.id, ...f }))),
    })),
  }
  write(path.join(dir, 'manifest.json'), json(manifest))
  write(path.join(dir, 'result.json'), json(result))
  write(
    path.join(dir, 'report.html'),
    layout(head + summary + (p.gaps.length ? gaps : '') + body),
  )
  return { dir, code, groups, rows }
}
function layout(body: string) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src 'self' file:; base-uri 'none'">
<title>PreQA · Local report</title><style>
*{box-sizing:border-box}body{margin:0 auto;padding:4vw 5vw;max-width:1050px;background:#f6f8fa;color:#173449;font:16px/1.6 system-ui;overflow-wrap:anywhere}
h1,h2,p{margin:8px 0}h1{font-size:clamp(28px,5vw,50px);letter-spacing:-.04em}small,.kicker{font:600 13px/1.7 monospace;color:#426076}
h2{font-size:20px}em{float:right;font-style:normal}.counts{display:flex;gap:1rem;flex-wrap:wrap;text-transform:uppercase;font:600 13px monospace}
.counts div{flex:1;padding:15px;background:#12354a;color:#cce0eb;border-radius:10px;min-width:130px}.counts b{display:block;color:white;font-size:25px;margin-top:10px}
.decision{padding:14px 0;color:#91540b}.d0,.PASS,a{color:#006551}.FAIL,.d1{color:#b22e30}
section{padding:20px;margin:24px 0;border-radius:14px;background:white;border:1px solid #dce6ec}
details{border-top:1px solid #dce6ec;padding:12px 0}summary{cursor:pointer}.flag{display:inline-block;background:#fff2df;color:#89500e;padding:2px 7px;border-radius:4px;font:bold 13px/1.6 monospace;margin-right:8px}
.PASS{color:#006551;background:#dcf5ed}.FAIL{color:#982128;background:#ffebe8}
.files{display:flex;flex-wrap:wrap;gap:14px;align-items:end;margin-top:10px}.files a{max-width:150px;font-size:14px}img{display:block;max-width:100%;max-height:200px;border-radius:7px;margin-bottom:5px}
@media print{body{background:white}details{break-inside:avoid}section{padding:8px}}
</style><main>${body}</main></html>`
}
