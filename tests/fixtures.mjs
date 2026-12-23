import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { deflateSync, crc32 } from 'node:zlib'

export function save(name, data) {
  fs.mkdirSync(path.dirname(name), { recursive: true })
  fs.writeFileSync(
    name,
    Buffer.isBuffer(data) || typeof data === 'string'
      ? data
      : JSON.stringify(data, null, 2) + '\n',
  )
}
export const sha = (buf) => createHash('sha256').update(buf).digest('hex')
// Synthetic status tiles. No device screenshots or project data.
function tile(red) {
  const int = (n) => {
    const b = Buffer.alloc(4)
    b.writeUInt32BE(n)
    return b
  }
  function chunk(type, bytes) {
    const raw = Buffer.concat([Buffer.from(type), bytes])
    return Buffer.concat([int(bytes.length), raw, int(crc32(raw))])
  }
  const lines = []
  for (let y = 0; y < 60; y++) {
    lines.push(0)
    for (let x = 0; x < 96; x++) {
      const on =
        y < 9 ||
        (((y >= 18 && y < 23) || (y >= 30 && y < 35) || (y >= 42 && y < 47)) &&
          x > 9 &&
          x < 84)
      lines.push(
        ...(on ? (red ? [171, 54, 47] : [3, 119, 97]) : [238, 245, 246]),
      )
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk(
      'IHDR',
      Buffer.concat([int(96), int(60), Buffer.from([8, 2, 0, 0, 0])]),
    ),
    chunk('IDAT', deflateSync(Buffer.from(lines))),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
export function sample(dir) {
  const plan = {
    schema: 1,
    id: 'demo',
    project: 'Pocket Lists · Synthetic demo',
    build: '1.0 (1)',
    scope: 'Offline demonstration only',
    gaps: ['No live device, service or authentication checks.'],
    cases: [
      {
        id: 'open',
        required: true,
        expected: 'Open the sample list',
        source: 'Sample story 1',
        checks: ['visible'],
        evidence: ['list'],
      },
      {
        id: 'retain',
        required: true,
        expected: 'Keep the original item after a rejected edit',
        source: 'Sample story 2',
        checks: ['preserved'],
        evidence: ['feedback'],
      },
      {
        id: 'cancel',
        required: true,
        expected: 'Return without changes',
        source: 'Sample story 3',
        checks: ['returned'],
        evidence: ['cancelled'],
      },
    ],
    sessions: [
      {
        id: 'morning',
        kind: 'sim',
        role: 'initial',
        device: 'Example Simulator',
        os: '18.0',
        round: 1,
        folder: 'sim',
        cases: ['open', 'retain', 'cancel'],
      },
    ],
  }
  const a = {
    round: 1,
    checks: {
      open: { visible: true },
      retain: { preserved: false },
      cancel: { returned: true },
    },
    results: { open: 'PASS', retain: 'FAIL', cancel: 'PASS' },
    files: {},
  }
  const base = path.join(dir, 'sim')
  for (const name of ['list', 'feedback']) {
    const buf = tile(name === 'feedback')
    save(path.join(base, 'r1', name + '.png'), buf)
    save(
      path.join(base, 'r1', name + '.txt'),
      name === 'list'
        ? 'Synthetic list: one item'
        : 'Synthetic edit rejected, item missing',
    )
    a.files[name] = { sha256: sha(buf) }
  }
  save(path.join(base, 'r1/steps.json'), [
    { step: 'open', action: 'open sample', observed: 'one item' },
    { step: 'retain', action: 'reject synthetic edit', observed: 'empty list' },
    { step: 'cancel', action: 'cancel', observed: 'capture lost' },
  ])
  const result = {
    version: plan.build,
    device: 'Example Simulator',
    os: '18.0',
    attempts: [a],
  }
  save(path.join(base, 'result.json'), result)
  save(path.join(dir, 'plan.json'), plan)
  return { plan, a, result }
}
export function phone(dir) {
  const { plan } = sample(dir)
  const c = plan.cases[0]
  c.test = 'Demo/testOpen()'
  c.actions = ['Tap "List"']
  plan.cases = [c]
  Object.assign(plan.sessions[0], {
    kind: 'xcode',
    scheme: 'DemoUI',
    device: 'Example phone',
    cases: ['open'],
    folder: 'phone',
  })
  const image = tile(false)
  const data = {
    scheme: 'DemoUI',
    device: 'Example phone',
    os: '18.0',
    build: plan.build,
    counts: { total: 1, passed: 1, failed: 0, skipped: 0, notRun: 0 },
    result: 'Passed',
    results: [{ identifier: c.test, state: 'Passed', errorMessages: [] }],
    images: [{ name: 'list', file: 'a.png', sha256: sha(image) }],
  }
  save(path.join(dir, 'phone/a.png'), image)
  save(
    path.join(dir, 'phone/actions.txt'),
    'Tap "List"\nTest Case \'-[DemoUI.Demo testOpen]\' passed (1.000 seconds).',
  )
  save(path.join(dir, 'phone/results.json'), data)
  return { plan, data }
}
