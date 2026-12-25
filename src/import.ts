import fs from 'node:fs'
import path from 'node:path'
import { crc32 } from 'node:zlib'
import { execFileSync } from 'node:child_process'
import {
  must,
  sha,
  within,
  read,
  write,
  json,
  label,
  type Plan,
  type Session,
  type Case,
  type Row,
} from './model.js'

function validPng(buf: Buffer) {
  if (
    buf.length < 45 ||
    buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
  )
    return false
  let idat = false
  for (let pos = 8; pos + 12 <= buf.length; ) {
    const length = buf.readUInt32BE(pos),
      type = buf.toString('ascii', pos + 4, pos + 8)
    const end = pos + length + 8
    if (
      end + 4 > buf.length ||
      crc32(buf.subarray(pos + 4, end)) !== buf.readUInt32BE(end)
    )
      return false
    if (
      pos === 8 &&
      (type !== 'IHDR' ||
        length !== 13 ||
        !buf.readUInt32BE(pos + 8) ||
        !buf.readUInt32BE(pos + 12))
    )
      return false
    if (type === 'IDAT' && length > 0) idat = true
    if (type === 'IEND') return idat && !length && end + 4 === buf.length
    pos = end + 4
  }
  return false
}
function one<T>(items: T[], name: string) {
  must(items.length === 1, 'Missing or ambiguous ' + name)
  return items[0]
}
function message(error: unknown) {
  return error instanceof Error && !('code' in error)
    ? error.message.slice(0, 250)
    : 'Missing or unreadable evidence'
}
type Capture = (
  file: string,
  name: string,
  hash?: string,
  provided?: Buffer,
) => Buffer

// A portable export works off-device. When a bundle is declared, corroborate it.
function native(root: string, dir: string, p: Plan, s: Session) {
  const rawExport = read(dir, 'results.json')
  const d = JSON.parse(rawExport.toString())
  const receipt = s.receipt ? JSON.parse(read(root, s.receipt).toString()) : {}
  if (s.receipt) must(receipt.appVersion === p.build, 'Build receipt mismatch')
  must(
    (d.build ?? receipt.appVersion) === p.build &&
      d.device === s.device &&
      d.os === s.os &&
      d.scheme === s.scheme,
    'Device, scheme or build mismatch',
  )
  if (s.script) must(s.script === d.testFileSHA256, 'Test revision mismatch')
  const results: any[] = d.results
  must(
    Array.isArray(d.images) &&
      new Set(d.images.map((i: any) => i.file)).size === d.images.length,
    'Ambiguous export files',
  )
  const passed = results.filter((t) => t.state === 'Passed').length
  const failed = results.filter((t) => t.state === 'Failed').length
  must(
    new Set(results.map((t) => t.identifier)).size === results.length,
    'Repeated test',
  )
  must(
    results.length > 0 &&
      results.length === d.counts.total &&
      d.counts.passed === passed &&
      d.counts.failed === failed &&
      d.counts.skipped === 0 &&
      d.counts.notRun === 0 &&
      !d.counts.expectedFailures &&
      passed + failed === results.length &&
      results.length === s.cases.length &&
      d.result === (failed ? 'Failed' : 'Passed'),
    'Zero, skipped or inconsistent test counts',
  )
  const nativeFiles: Record<string, Buffer> = {}
  if (d.xcresult) {
    const bundle = within(dir, d.xcresult)
    must(
      bundle.endsWith('.xcresult') && fs.statSync(bundle).isDirectory(),
      'Missing result bundle',
    )
    const get = (mode: string) =>
      JSON.parse(
        execFileSync(
          '/usr/bin/xcrun',
          ['xcresulttool', 'get', 'test-results', mode, '--path', bundle],
          {
            encoding: 'utf8',
            timeout: 30000,
            maxBuffer: 16 * 1024 * 1024,
            stdio: ['ignore', 'pipe', 'ignore'],
          },
        ),
      )
    const summary = get('summary')
    const dev = one<any>(summary.devicesAndConfigurations, 'device').device
    must(
      dev.modelName === s.device &&
        dev.osVersion === s.os &&
        (!s.deviceHash || sha(dev.deviceId) === s.deviceHash) &&
        summary.passedTests === passed &&
        summary.failedTests === failed &&
        summary.skippedTests === 0 &&
        !summary.expectedFailures &&
        summary.result === d.result,
      'Xcode summary mismatch',
    )
    nativeFiles['summary'] = Buffer.from(
      json({ passed, failed, device: dev.modelName, os: dev.osVersion }),
    )
    const tests: any[] = []
    function walk(node: any) {
      if (node.nodeType === 'Test Case') tests.push(node)
      node.children?.forEach(walk)
    }
    get('tests').testNodes.forEach(walk)
    nativeFiles['identifiers'] = Buffer.from(
      json(tests.map((t) => [t.nodeIdentifier, t.result])),
    )
    must(
      tests.length === results.length &&
        results.every((r) =>
          tests.some(
            (t) => t.nodeIdentifier === r.identifier && t.result === r.state,
          ),
        ),
      'Xcode identifiers or states disagree',
    )
  } else if (s.deviceHash)
    must(s.deviceHash === d.deviceHash, 'Device identity missing')

  return (c: Case, row: Row, take: Capture) => {
    const test = one(
      results.filter((r) => r.identifier === c.test),
      'test',
    )
    row.raw = test.state
    take('results.json', 'Export', undefined, rawExport)
    for (const [name, buffer] of Object.entries(nativeFiles))
      take('', name, undefined, buffer)
    if (s.receipt) take('', 'Build receipt', undefined, read(root, s.receipt))
    const log = take('actions.txt', 'Actions').toString()
    const [suite, method] = c.test!.split('(')[0].split('/').slice(-2)
    const segments = log.split(/(?<=seconds\)\.)\r?\n/)
    const trace = one(
      segments.filter((part) =>
        part.includes(suite + ' ' + method + "]' " + test.state.toLowerCase()),
      ),
      'test trace',
    )
    if (test.state === 'Failed') {
      const msg = String(test.errorMessages?.[0] || 'Unclassified test failure')
      row.reason = msg
      row.status =
        c.blockedBy && msg.includes(c.blockedBy) ? 'BLOCKED' : 'REVIEW'
      const dedicated = (name: string) =>
        name === 'Unexpected screen' || name === 'Check failed'
      const images: { name: string; file: string; sha256: string }[] = d.images
      const errors: string[] = []
      let captured = 0
      function keep(img: (typeof images)[number], title: string) {
        try {
          must(label(img.sha256), 'Missing failure image hash')
          take(img.file, title, img.sha256)
          captured++
        } catch (error) {
          errors.push(title + ' — ' + message(error))
        }
      }
      for (const img of images)
        if (dedicated(img.name)) keep(img, img.name)

      // Exported images have no test identifier. Only a single test can
      // claim its planned steps, and a failure can precede later captures.
      if (results.length === 1) {
        for (const name of c.evidence) {
          if (dedicated(name)) continue
          const matches = images.filter((img) => img.name === name)
          if (matches.length > 1)
            errors.push('Ambiguous step screenshot: ' + name)
          else if (matches.length === 1)
            keep(matches[0], 'Step screenshot · ' + name)
        }
      }
      if (errors.length) {
        row.status = 'INCOMPLETE'
        row.reason += '\n' + errors.join('\n')
      }
      if (!captured) row.reason += '\nNo screenshot available for this test.'
      return
    }
    must(!test.errorMessages?.length, 'Unexpected error in passing test')
    for (const name of c.evidence) {
      const img = one<any>(
        d.images.filter((i: any) => i.name === name),
        'attachment ' + name,
      )
      must(label(img.sha256), 'Missing image hash')
      take(img.file, name, img.sha256)
    }
    for (const marker of c.actions ?? [])
      must(trace.includes(marker), 'Missing action ' + marker)
    row.status = 'PASS'
    row.reason = d.xcresult
      ? 'Xcode + export + actions'
      : 'Export + actions only'
  }
}

function simulator(dir: string, p: Plan, s: Session) {
  const rawExport = read(dir, 'result.json')
  const d = JSON.parse(rawExport.toString())
  must(
    d.version === p.build &&
      (d.device !== undefined
        ? d.device === s.device && d.os === s.os
        : String(d.driver).endsWith(' • ' + s.device + ' • iOS ' + s.os)),
    'Simulator identity mismatch',
  )
  if (s.deviceHash)
    must(s.deviceHash === d.deviceHash, 'Simulator identity missing')
  const a = one<any>(
    d.attempts.filter((item: any) => item.round === s.round),
    'round',
  )
  const base = 'r' + s.round + '/'
  return (c: Case, row: Row, take: Capture) => {
    const observed = a.checks[c.id]
    const raw = a.results[c.id]
    must(label(raw), 'No raw result')
    row.raw = raw
    take('result.json', 'Observations', undefined, rawExport)
    const steps = JSON.parse(take(base + 'steps.json', 'Steps').toString())
    must(
      Array.isArray(steps) && steps.some((item) => label(item.action)),
      'Missing action trace',
    )
    for (const marker of c.actions ?? [])
      must(
        steps.some((item) => item.action === marker),
        'Missing action ' + marker,
      )
    for (const name of c.evidence) {
      const img = a.files[name]
      must(label(img?.sha256), 'Missing capture ' + name)
      take(base + name + '.png', name, img.sha256)
      take(base + name + '.txt', name + ' tree')
    }
    if (raw === 'BLOCKED') {
      row.status = 'BLOCKED'
      row.reason = 'Precondition not met'
      return
    }
    must(
      c.checks!.every((k) => typeof observed?.[k] === 'boolean'),
      'Missing assertion',
    )
    const failed = c.checks!.filter((k) => !observed[k])
    row.reason = failed.length
      ? 'Failed checks: ' + failed.join(', ')
      : 'All observations recorded'
    if (!['PASS', 'FAIL'].includes(raw)) {
      row.reason = 'No conclusive result'
      return
    }
    if ((raw === 'PASS') === Boolean(failed.length)) {
      row.status = 'REVIEW'
      row.reason = 'Result conflicts with observations'
    } else row.status = raw === 'PASS' ? 'PASS' : 'FAIL'
  }
}

export function collect(root: string, p: Plan, s: Session, out: string): Row[] {
  let check: ReturnType<typeof simulator> | undefined,
    problem = ''
  try {
    const dir = within(root, s.folder)
    check = s.kind === 'sim' ? simulator(dir, p, s) : native(root, dir, p, s)
  } catch (e) {
    problem = message(e)
  }
  return s.cases.map((id) => {
    const row: Row = {
      id,
      session: s.id,
      files: [],
      raw: '—',
      reason: problem,
      status: 'INCOMPLETE',
    }
    const take: Capture = (file, name, hash, provided) => {
      const buf = provided ?? read(within(root, s.folder), file)
      const digest = sha(buf)
      must(buf.length > 0, 'Empty attachment')
      if (hash !== undefined) {
        must(hash === digest, 'Digest mismatch: ' + name)
        must(file.endsWith('.png') && validPng(buf), 'Invalid PNG')
      }
      const relative = 'files/' + digest + (hash ? '.png' : '.txt')
      write(path.join(out, relative), buf)
      row.files.push({ name, file: relative, sha256: digest })
      return buf
    }
    try {
      check?.(p.cases.find((c) => c.id === id)!, row, take)
    } catch (e) {
      row.reason = message(e)
      row.status = 'INCOMPLETE'
    }
    return row
  })
}
