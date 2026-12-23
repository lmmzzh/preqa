#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline/promises'
import { homedir } from 'node:os'
import { activate, skill, version, update, uninstall, root } from './install.js'
import {
  checkPlan,
  dataRoot,
  json,
  key,
  must,
  read,
  sha,
  write,
  type Plan,
} from './model.js'
import { freeze, ingest, render } from './report.js'

process.umask(0o077)
const [cmd, ...args] = process.argv.slice(2)
const cwd = process.cwd()
const config = path.join(
  dataRoot,
  'projects',
  sha(cwd).slice(0, 16),
  'config.json',
)
const load = () =>
  fs.existsSync(config) ? JSON.parse(fs.readFileSync(config, 'utf8')) : {}
function options(...allowed: string[]) {
  const flags = new Map<string, string>()
  for (let i = 0; i < args.length; i++) {
    const name = args[i]
    must(
      allowed.includes(name) && !flags.has(name),
      'Unknown or repeated option ' + name,
    )
    const val = ['--yes', '--temporary'].includes(name) ? 'yes' : args[++i]
    must(val && !val.startsWith('--'), 'Missing value ' + name)
    flags.set(name, val)
  }
  return (name: string, defaultVal = '') => flags.get(name) ?? defaultVal
}
function xcode(...args: string[]) {
  try {
    return execFileSync('/usr/bin/xcrun', args, {
      timeout: 10000,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return ''
  }
}
function detect() {
  const files = fs.readdirSync(cwd)
  const projects = files
    .filter((f) => /\.xc(workspace|odeproj)$/.test(f))
    .sort(
      (a, b) =>
        Number(b.endsWith('workspace')) - Number(a.endsWith('workspace')),
    )
  const schemes = new Set<string>()
  for (const pr of projects) {
    const folder = path.join(pr, 'xcshareddata/xcschemes')
    if (fs.existsSync(folder))
      fs.readdirSync(folder)
        .filter((n) => n.endsWith('.xcscheme'))
        .forEach((n) => schemes.add(n.slice(0, -9)))
  }
  const clients = ['codex', 'claude'].filter((c) =>
    fs.existsSync(path.join(homedir(), '.' + c)),
  )
  const docs = files.filter((f) =>
    /^(docs?|prd|openspec)$|\.(md|pdf)$/i.test(f),
  )
  const sim = xcode('simctl', 'list', 'devices', 'available', '--json')
  const devices: string[] = []
  if (sim)
    for (const [runtime, list] of Object.entries<any[]>(
      JSON.parse(sim).devices,
    )) {
      if (runtime.includes('iOS'))
        for (const device of list)
          devices.push(
            device.name +
              ' / ' +
              runtime.split('.').pop() +
              ' / ' +
              device.udid.slice(-6),
          )
    }
  return { projects, schemes: [...schemes], clients, docs, devices }
}
function doctor() {
  const host = detect()
  console.log(
    'PreQA',
    version,
    '· Node',
    process.version,
    '· local report engine ready',
  )
  console.log(
    'Xcode:',
    xcode('--find', 'xcresulttool') ||
      'unavailable · install Xcode for native results',
  )
  console.log(
    'Project candidates:',
    host.projects.join(', ') || 'none · imports still available',
  )
  console.log('Shared schemes:', host.schemes.join(', ') || 'verify in Xcode')
  console.log(
    'Client directories:',
    host.clients.join(', ') || 'none · CLI only',
  )
  console.log(
    'Sources:',
    host.docs.join(', ') || 'no local candidates · exploration only',
  )
  console.log(
    'Simulators:',
    host.devices.join(', ') || 'none · check Xcode runtimes',
  )
  console.log(
    'Client connection, UI interaction, device identity & signing: unverified · check in client before use',
  )
  if (fs.existsSync(config))
    console.log('Local preferences', config, json(load()))
  return host
}
async function init() {
  const opt = options(
    '--client',
    '--project',
    '--device',
    '--source',
    '--scope',
    '--temporary',
  )
  const prev = load(),
    host = doctor()
  const rl = process.stdin.isTTY
    ? createInterface({ input: process.stdin, output: process.stdout })
    : undefined
  async function choose(k: string, question: string, fallback: string) {
    const def = prev[k] || fallback
    return (
      opt('--' + k) ||
      (rl ? (await rl.question(question + ' [' + def + '] ')).trim() : '') ||
      def
    )
  }
  try {
    const project = await choose(
      'project',
      'Workspace or project',
      host.projects.length === 1 ? host.projects[0] : 'ask before running',
    )
    const client = await choose(
      'client',
      'Install Skill (codex / claude / none)',
      'none',
    )
    const device = await choose(
      'device',
      'Preferred simulator',
      host.devices.length === 1 ? host.devices[0] : 'confirm in Xcode',
    )
    const source = await choose(
      'source',
      'Requirements path (optional)',
      'skip',
    )
    const scope = await choose('scope', 'First check', 'navigation only')
    if (client !== 'none') skill(client)
    if (!opt('--temporary'))
      write(config, json({ project, client, device, source, scope }))
    console.log(
      'No project files changed. Ask your client to run PreQA, or use preqa prepare --run ID.',
    )
  } finally {
    rl?.close()
  }
}

function prepare(id: string) {
  const dir = path.join(dataRoot, 'drafts', key(id))
  must(!fs.existsSync(dir), 'Draft exists. Use another run ID.')
  const plan: Plan = {
    schema: 1,
    id,
    project: path.basename(cwd),
    scope: 'Navigation only',
    build: '',
    gaps: ['No backend or visual acceptance'],
    cases: [
      {
        id: 'nav',
        expected: 'Open a safe screen and return to the same home state',
        source: 'Exploratory check',
        required: true,
        checks: ['opened', 'returned'],
        evidence: ['home', 'opened', 'returned'],
      },
    ],
    sessions: [
      {
        id: 'sim1',
        folder: 'sim',
        kind: 'sim',
        device: '',
        os: '',
        round: 1,
        role: 'initial',
        cases: ['nav'],
      },
    ],
  }
  write(path.join(dir, 'plan.json'), json(plan))
  write(
    path.join(dir, 'sim/result.json'),
    json({
      version: '',
      device: '',
      os: '',
      attempts: [
        {
          round: 1,
          checks: { nav: { opened: null, returned: null } },
          results: { nav: 'INCOMPLETE' },
          files: {},
        },
      ],
    }),
  )
  write(path.join(dir, 'sim/r1/steps.json'), '[]\n')
  console.log(dir)
}
async function main() {
  const [major, minor] = process.versions.node.split('.').map(Number)
  must(major > 22 || (major === 22 && minor >= 14), 'Node.js 22.14+ required')
  if (cmd === '--version') return console.log(version)
  if (cmd === 'init') return init()
  if (cmd === 'doctor') {
    options()
    doctor()
    return
  }
  if (cmd === '--activate') {
    must(
      fs.existsSync(path.join(root, 'install.sh')) &&
        !fs.existsSync(path.join(root, 'src')),
      'Use packaged installer',
    )
    return activate()
  }
  if (cmd === 'uninstall' || cmd === 'update')
    return (cmd === 'update' ? update : uninstall)(!!options('--yes')('--yes'))
  if (cmd === 'prepare') return prepare(options('--run')('--run'))
  if (cmd === 'plan' || cmd === 'import' || cmd === 'report') {
    const opt = options(
      ...(cmd === 'report'
        ? ['--run']
        : cmd === 'plan'
          ? ['--plan']
          : ['--plan', '--source', '--session']),
    )
    let result
    if (cmd === 'report') result = render(opt('--run'))
    else {
      const file = path.resolve(opt('--plan'))
      const p = checkPlan(
        JSON.parse(read(path.dirname(file), path.basename(file)).toString()),
      )
      if (cmd === 'plan') return console.log('Frozen', freeze(p))
      must(opt('--source'), 'Supply --source')
      result = ingest(
        p,
        path.resolve(opt('--source')),
        opt('--session') || undefined,
      )
    }
    for (const group of result.groups)
      console.log(group.role, group.passed + '/' + group.total)
    console.log(path.join(result.dir, 'report.html'))
    process.exitCode = result.code
    return
  }
  must(
    !cmd || cmd === '--help' || cmd === 'help',
    'Unknown command. Use preqa --help',
  )
  console.log(
    'PreQA ' +
      version +
      ' · iOS pre-handoff checks\n' +
      'init [--client codex|claude|none] [--temporary] [--project NAME] [--device NAME] [--source PATH] [--scope TEXT]\n' +
      'doctor | prepare --run ID | plan --plan FILE\nimport --plan FILE --source DIR [--session ID]\n' +
      'report --run ID | update [--yes] | uninstall [--yes]\n0 passed · 1 confirmed failure · 2 incomplete/blocked · 3 review',
  )
}
main().catch((err) => {
  console.error('PreQA:', err.message)
  process.exitCode = 2
})
