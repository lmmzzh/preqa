import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { sample, phone, save, sha } from './fixtures.mjs'
const home = fs.mkdtempSync(path.join(os.tmpdir(), 'preqa-test-'))
process.env.HOME = home
after(() => fs.rmSync(home, { recursive: true }))
const { ingest, render, freeze } = await import('../dist/report.js')
const { checkPlan } = await import('../dist/model.js')
let num = 0
function fixture(make = sample) {
  const dir = fs.mkdtempSync(path.join(home, 'source-'))
  const data = make(dir)
  data.plan.id = 'T' + ++num
  return { ...data, dir }
}
function simple() {
  const f = fixture()
  f.plan.cases.length = 1
  f.plan.sessions[0].cases = ['open']
  return f
}
test('confirmed missing target outranks incomplete proof, snapshot can be reopened', () => {
  const { plan, dir } = fixture()
  const r = ingest(plan, dir)
  assert.equal(r.code, 1)
  assert.deepEqual(
    r.rows.map((r) => r.status),
    ['PASS', 'FAIL', 'INCOMPLETE'],
  )
  const before = fs.readFileSync(path.join(r.dir, 'report.html'))
  fs.renameSync(dir, dir + '-away')
  assert.deepEqual(render(plan.id), r)
  assert.deepEqual(fs.readFileSync(path.join(r.dir, 'report.html')), before)
})
test('reimport is idempotent, changes never overwrite history', () => {
  const { plan, dir, result } = simple()
  const r = ingest(plan, dir)
  assert.equal(r.code, 0)
  assert.deepEqual(ingest(plan, dir), r)
  result.device = 'new'
  save(path.join(dir, 'sim/result.json'), result)
  assert.throws(() => ingest(plan, dir), /Conflicting/)
  assert.deepEqual(render(plan.id), r)
  assert.throws(() => freeze({ ...plan, build: '2' }), /another plan/)
})
test('empty plan or malformed role/IDs rejected', () => {
  const { plan } = simple()
  for (const id of ['../etc', 'constructor', '/tmp', 'foo.bar'])
    assert.throws(() => checkPlan({ ...plan, id }))
  assert.throws(() => checkPlan({ ...plan, sessions: [] }))
  assert.throws(() => checkPlan({ ...plan, cases: [] }))
  assert.throws(() =>
    checkPlan({
      ...plan,
      sessions: [...plan.sessions, { ...plan.sessions[0], id: 'other' }],
    }),
  )
  assert.throws(() =>
    checkPlan({
      ...plan,
      cases: plan.cases.map((c) => ({ ...c, required: false })),
    }),
  )
})
test('untrusted report fields are escaped', () => {
  const { plan, dir } = simple()
  plan.project = '<script>alert("escape")</script>'
  const r = ingest(plan, dir)
  const html = fs.readFileSync(path.join(r.dir, 'report.html'), 'utf8')
  assert.ok(html.includes('&lt;script&gt;') && !html.includes('<script>'))
})
test('mismatched assertion needs review', () => {
  const { plan, dir, a, result } = simple()
  a.checks.open.visible = false
  save(path.join(dir, 'sim/result.json'), result)
  assert.equal(ingest(plan, dir).code, 3)
})
test('deleted archived attachment fails on regeneration', () => {
  const { plan, dir } = simple()
  const r = ingest(plan, dir)
  fs.unlinkSync(path.join(r.dir, 'morning', r.rows[0].files[0].file))
  assert.equal(render(plan.id).code, 2)
})
test('retest before initial, probe cannot rescue failure', () => {
  const { plan, dir } = simple()
  const s = plan.sessions[0]
  for (const role of ['retest', 'probe']) {
    plan.sessions.push({ ...s, id: role, role, folder: role, parent: s.id })
    fs.cpSync(path.join(dir, 'sim'), path.join(dir, role), { recursive: true })
  }
  assert.equal(ingest(plan, dir, 'retest').code, 2)
  assert.equal(ingest(plan, dir, 'probe').code, 2)
  const orig = JSON.parse(fs.readFileSync(path.join(dir, 'sim/result.json')))
  orig.attempts[0].checks.open.visible = false
  orig.attempts[0].results.open = 'FAIL'
  save(path.join(dir, 'sim/result.json'), orig)
  const r = ingest(plan, dir, 'morning')
  assert.equal(r.code, 1)
  assert.deepEqual(
    r.groups.map((g) => g.passed),
    [0, 1, 1],
  )
})
for (const [name, mutate] of Object.entries({
  'wrong device': (f) => (f.result.device = 'second phone'),
  'wrong build': (f) => (f.result.version = 'old'),
  'duplicated round': (f) => f.result.attempts.push(f.a),
  'missing check': (f) => delete f.a.checks.open.visible,
  'missing tree': (f) => fs.unlinkSync(path.join(f.dir, 'sim/r1/list.txt')),
  'corrupt PNG with matching hash': (f) => {
    const p = path.join(f.dir, 'sim/r1/list.png'),
      buf = fs.readFileSync(p)
    buf[25] ^= 2
    save(p, buf)
    f.a.files.list.sha256 = sha(buf)
  },
  'changed hash': (f) => (f.a.files.list.sha256 = 'stale'),
  'directory escape': (f) => (f.plan.sessions[0].folder = '../sim'),
  'symbolic link': (f) => {
    const dest = path.join(f.dir, 'sim/r1/list.txt')
    fs.unlinkSync(dest)
    fs.symlinkSync('../result.json', dest)
  },
  'no steps': (f) => save(path.join(f.dir, 'sim/r1/steps.json'), []),
})) {
  test('incomplete: ' + name, () => {
    const f = simple()
    mutate(f)
    save(path.join(f.dir, 'sim/result.json'), f.result)
    assert.equal(ingest(f.plan, f.dir).code, 2)
  })
}
test('portable Xcode export without connected device', () => {
  const f = fixture(phone)
  assert.equal(ingest(f.plan, f.dir).code, 0)
})
for (const [name, mutate] of Object.entries({
  zero: (d) => (d.results = []),
  skipped: (d) => (d.counts.skipped = 1),
  'wrong scheme': (d) => (d.scheme = 'wrong'),
  'missing bundle': (d) => (d.xcresult = 'missing.xcresult'),
  'missing attachment': (d) => (d.images = []),
  'ambiguous screenshot': (d) => d.images.push({ ...d.images[0] }),
  'wrong test': (d) => (d.results[0].identifier = 'Demo/testOther()'),
  'missing action': (d, f) => (f.plan.cases[0].actions = ['Never performed']),
})) {
  test('Xcode: ' + name, () => {
    const f = fixture(phone)
    mutate(f.data, f)
    save(path.join(f.dir, 'phone/results.json'), f.data)
    assert.equal(ingest(f.plan, f.dir).code, 2)
  })
}
