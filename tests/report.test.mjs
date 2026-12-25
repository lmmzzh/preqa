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

function interrupted() {
  const f = fixture(phone)
  f.plan.cases[0].evidence = ['Initial', 'Settled']
  f.data.images[0].name = 'Initial'
  f.data.result = 'Failed'
  Object.assign(f.data.counts, { passed: 0, failed: 1 })
  Object.assign(f.data.results[0], {
    state: 'Failed',
    errorMessages: ['Interrupted during lookup'],
  })
  save(
    path.join(f.dir, 'phone/actions.txt'),
    "Test Case '-[DemoUI.Demo testOpen]' failed (1.000 seconds).",
  )
  return f
}

function capture(f, name, file = 'b.png') {
  const dir = path.join(f.dir, 'phone')
  fs.copyFileSync(path.join(dir, 'a.png'), path.join(dir, file))
  f.data.images.push({ ...f.data.images[0], name, file })
}

function importPhone(f) {
  save(path.join(f.dir, 'phone/results.json'), f.data)
  return ingest(f.plan, f.dir)
}

const images = (row) => row.files.filter((file) => file.file.endsWith('.png'))
const report = (result) =>
  fs.readFileSync(path.join(result.dir, 'report.html'), 'utf8')

test('failed Xcode test keeps an exported step without requiring later steps', () => {
  const f = interrupted()
  const result = importPhone(f)
  const row = result.rows[0]
  assert.equal(result.code, 3)
  assert.equal(row.raw, 'Failed')
  assert.equal(row.status, 'REVIEW')
  assert.equal(row.reason, 'Interrupted during lookup')
  assert.equal(images(row).length, 1)
  const [image] = images(row)
  assert.equal(image.name, 'Step screenshot · Initial')
  assert.equal(image.sha256, f.data.images[0].sha256)
  const html = report(result)
  assert.ok(html.includes('src="morning/' + image.file + '"'))
  assert.ok(html.includes(image.name))
  assert.ok(!html.includes('Settled'))
  assert.deepEqual(importPhone(f), result)
  fs.unlinkSync(path.join(result.dir, 'morning', image.file))
  const regenerated = render(f.plan.id)
  assert.equal(regenerated.code, 2)
  assert.ok(!report(regenerated).includes(image.file))
})

test('an interrupted test without any capture still requires review', () => {
  const f = interrupted()
  f.data.images = []
  const result = importPhone(f)
  assert.equal(result.code, 3)
  assert.equal(images(result.rows[0]).length, 0)
  assert.match(report(result), /Interrupted during lookup\s+No screenshot available/)
})

for (const name of ['Check failed', 'Unexpected screen']) {
  test('failure attachment is shown once even when planned: ' + name, () => {
    const f = interrupted()
    f.plan.cases[0].evidence.push(name)
    capture(f, name)
    const mixed = importPhone(f)
    assert.equal(mixed.code, 3)
    assert.deepEqual(images(mixed.rows[0]).map((i) => i.name), [
      name,
      'Step screenshot · Initial',
    ])
    const only = interrupted()
    only.data.images[0].name = name
    assert.deepEqual(images(importPhone(only).rows[0]).map((i) => i.name), [name])
  })
}

test('step screenshot does not change a known blocker', () => {
  const f = interrupted()
  f.plan.cases[0].blockedBy = 'Interrupted during'
  const result = importPhone(f)
  assert.equal(result.code, 2)
  assert.equal(result.rows[0].status, 'BLOCKED')
  assert.equal(result.rows[0].reason, 'Interrupted during lookup')
  assert.equal(images(result.rows[0]).length, 1)
})

test('steps follow plan order, escape labels, and allow identical pixels', () => {
  const f = interrupted()
  f.plan.cases[0].evidence.push('<End>')
  capture(f, '<End>')
  capture(f, 'initial', 'different-case.png')
  capture(f, 'Private', 'unrelated.png')
  f.data.images.reverse()
  // A missing unplanned file must not be read.
  fs.unlinkSync(path.join(f.dir, 'phone/unrelated.png'))
  const result = importPhone(f)
  assert.equal(result.code, 3)
  const steps = images(result.rows[0])
  assert.deepEqual(steps.map((i) => i.name), [
    'Step screenshot · Initial',
    'Step screenshot · <End>',
  ])
  assert.equal(steps[0].file, steps[1].file)
  assert.match(report(result), /Step screenshot · &lt;End&gt;/)
  assert.doesNotMatch(report(result), /<End>/)
})

for (const [problem, change, diagnosis] of [
  ['ambiguous', (f) => capture(f, 'Initial'), /Ambiguous step/],
  ['missing', (_, file) => fs.unlinkSync(file), /unreadable/],
  ['no hash', (f) => delete f.data.images[0].sha256, /Missing failure image hash/],
  ['hash mismatch', (f) => (f.data.images[0].sha256 = 'stale'), /Digest mismatch/],
  ['invalid PNG', (f, file) => {
    const invalid = Buffer.from('invalid')
    save(file, invalid)
    f.data.images[0].sha256 = sha(invalid)
  }, /Invalid PNG/],
  ['oversized', (_, file) => fs.truncateSync(file, 32 * 1024 * 1024 + 1), /32 MiB/],
  ['outside folder', (f) => (f.data.images[0].file = '../a.png'), /escapes/],
  ['symlink', (f, file) => {
    fs.symlinkSync('a.png', file + '.png')
    f.data.images[0].file = 'a.png.png'
  }, /Symlink/],
]) {
  test('bad step preserves the XCTest failure: ' + problem, () => {
    const f = interrupted()
    change(f, path.join(f.dir, 'phone/a.png'))
    const result = importPhone(f)
    const row = result.rows[0]
    assert.equal(result.code, 2)
    assert.equal(row.raw, 'Failed')
    assert.equal(row.status, 'INCOMPLETE')
    assert.match(row.reason, /Interrupted during lookup/)
    assert.match(row.reason, diagnosis)
    assert.equal(images(row).length, 0)
    const files = fs.readdirSync(path.join(result.dir, 'morning/files'))
    assert.ok(!files.some((name) => name.endsWith('.png')))
  })
}

test('one corrupt image does not hide a later valid step', () => {
  const f = interrupted()
  capture(f, 'Settled')
  f.data.images[0].sha256 = 'stale'
  const result = importPhone(f)
  assert.equal(result.code, 2)
  assert.deepEqual(images(result.rows[0]).map((i) => i.name), [
    'Step screenshot · Settled',
  ])
})

for (const shared of [false, true]) {
  test('no step reassignment in a multi-test export, shared name: ' + shared, () => {
    const f = interrupted()
    const second = {
      ...f.plan.cases[0],
      id: 'other',
      test: 'Demo/testOther()',
      evidence: [shared ? 'Initial' : 'Other'],
    }
    f.plan.cases.push(second)
    f.plan.sessions[0].cases.push(second.id)
    Object.assign(f.data.counts, { total: 2, passed: 1 })
    f.data.results.push({ identifier: second.test, state: 'Passed' })
    if (!shared) capture(f, 'Other')
    capture(f, 'Check failed', 'c.png')
    fs.appendFileSync(
      path.join(f.dir, 'phone/actions.txt'),
      '\nTap "List"\n' + "Test Case '-[DemoUI.Demo testOther]' passed (1.000 seconds).",
    )
    const result = importPhone(f)
    assert.equal(result.code, 3)
    const [failed, passed] = result.rows
    assert.deepEqual(images(failed).map((i) => i.name), ['Check failed'])
    assert.equal(passed.status, 'PASS')
    assert.deepEqual(images(passed).map((i) => i.name), second.evidence)
  })
}

test('a historical failed snapshot cannot be backfilled under the same ID', () => {
  const f = interrupted()
  const { dir } = importPhone(f)
  // Recreate the old snapshot: the export had Initial, the row did not.
  const file = path.join(dir, 'morning/rows.json')
  const snapshot = JSON.parse(fs.readFileSync(file))
  const row = snapshot.rows[0]
  const [image] = images(row)
  fs.unlinkSync(path.join(dir, 'morning', image.file))
  row.files = row.files.filter((i) => i !== image)
  save(file, snapshot)
  const original = render(f.plan.id)
  assert.equal(original.code, 3)
  assert.throws(() => importPhone(f), /Conflicting import/)
  assert.deepEqual(render(f.plan.id), original)
  f.plan.id += 'New'
  assert.equal(images(importPhone(f).rows[0]).length, 1)
})
