import { sample } from '../tests/fixtures.mjs'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
process.env.HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'preqa-example-'))
try {
  const { ingest } = await import('../dist/report.js')
  const { plan } = sample('examples')
  const r = ingest(plan, 'examples')
  if (r.code !== 1) throw new Error('Expected a synthetic failure')
  let html = fs.readFileSync(path.join(r.dir, 'report.html'), 'utf8')
  html = html.replaceAll('PRIVATE REPORT', 'SYNTHETIC DATA')
  const files = {}
  for (const a of [
    'result.json',
    'r1/steps.json',
    'r1/list.txt',
    'r1/feedback.txt',
    'r1/list.png',
    'r1/feedback.png',
  ]) {
    const { sha } = await import('../dist/model.js')
    files[sha(fs.readFileSync('examples/sim/' + a))] = 'sim/' + a
  }
  html = html.replace(
    /morning\/files\/([a-f0-9]{64})\.(png|txt)/g,
    (_, digest) => files[digest],
  )
  fs.writeFileSync('examples/sample-report.html', html)
} finally {
  fs.rmSync(process.env.HOME, { recursive: true })
}
