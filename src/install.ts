import fs from 'node:fs'
import path from 'node:path'
import { homedir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { sha, json, must, write, read } from './model.js'

export const root = fileURLToPath(new URL('../', import.meta.url)).replace(
  /\/$/,
  '',
)
export const version: string = JSON.parse(
  read(root, 'package.json').toString(),
).version
const base = path.join(homedir(), '.local/share/preqa')
const current = path.join(base, 'current')
const entry = path.join(homedir(), '.local/bin/preqa')
const entryTarget = path.join(current, 'dist/cli.js')
const skillTarget = path.join(current, 'skills/preqa')
const manifest = path.join(base, 'installed.json')
const clients: Record<string, string> = { codex: '.codex', claude: '.claude' }
const target = (name: string) =>
  path.join(homedir(), clients[name], 'skills', 'preqa')
type State = {
  version: string
  versions: Record<string, string>
  skills: string[]
}
function state(): State {
  if (!fs.existsSync(manifest)) return { version: '', versions: {}, skills: [] }
  const m = JSON.parse(read(base, 'installed.json').toString())
  must(
    m.skills.every((s: string) => Object.hasOwn(clients, s)) &&
      Object.keys(m.versions).every(valid),
    'Invalid install manifest',
  )
  must(
    valid(m.version) && Object.hasOwn(m.versions, m.version),
    'Invalid active version',
  )
  return m
}
function valid(v: string) {
  return /^\d+\.\d+\.\d+$/.test(v)
}
function digest(folder: string) {
  const files: string[] = []
  function visit(dir: string) {
    const abs = path.join(folder, dir)
    must(fs.lstatSync(abs).isDirectory(), 'Unexpected entry')
    for (const file of fs.readdirSync(abs).sort()) {
      const next = path.join(dir, file)
      if (fs.lstatSync(path.join(folder, next)).isDirectory()) visit(next)
      else files.push(next + ' ' + sha(read(folder, next)))
    }
  }
  visit('')
  return sha(json(files))
}
function owned(file: string, to: string) {
  const stat = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!stat) return false
  must(
    stat.isSymbolicLink() && fs.readlinkSync(file) === to,
    'Local change, refusing to replace ' + file,
  )
  return true
}
function link(file: string, to: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = file + '.' + process.pid
  fs.symlinkSync(to, tmp)
  fs.renameSync(tmp, file)
}
function verify(m: State) {
  if (!m.version) {
    must(
      !fs.lstatSync(current, { throwIfNoEntry: false }) &&
        !fs.lstatSync(entry, { throwIfNoEntry: false }),
      'Conflicting command or install',
    )
    return
  }
  must(
    owned(current, path.join(base, m.version)) && owned(entry, entryTarget),
    'Missing managed link',
  )
  for (const client of m.skills)
    must(owned(target(client), skillTarget), 'Missing Skill link')
  for (const [v, hash] of Object.entries(m.versions))
    must(
      digest(path.join(base, v)) === hash,
      'Modified installation. Keep your files and review ' + v,
    )
}
export function activate() {
  const m = state()
  verify(m)
  must(valid(version), 'Invalid version')
  const dest = path.join(base, version)
  const hash = digest(root)
  if (m.versions[version])
    must(m.versions[version] === hash, 'This version has different contents')
  else {
    must(!fs.lstatSync(dest, { throwIfNoEntry: false }), 'Directory exists')
    fs.mkdirSync(base, { recursive: true })
    const tmp = fs.mkdtempSync(path.join(base, '.stage-'))
    try {
      fs.cpSync(root, tmp, { recursive: true })
      must(digest(tmp) === hash, 'Staging failure')
      fs.renameSync(tmp, dest)
    } finally {
      fs.rmSync(tmp, { force: true, recursive: true })
    }
  }
  try {
    link(current, dest)
    if (!m.version) link(entry, entryTarget)
    must(
      execFileSync(process.execPath, [entry, '--version'], {
        encoding: 'utf8',
      }).trim() === version,
      'Self-test failed',
    )
    write(
      manifest,
      json({ ...m, version, versions: { ...m.versions, [version]: hash } }),
    )
  } catch (err) {
    if (m.version) link(current, path.join(base, m.version))
    else {
      if (owned(entry, entryTarget)) fs.unlinkSync(entry)
      if (owned(current, dest)) fs.unlinkSync(current)
    }
    if (!m.versions[version]) fs.rmSync(dest, { recursive: true })
    throw err
  }
  console.log('Installed PreQA', version, entry)
  if (!process.env.PATH?.split(':').includes(path.dirname(entry)))
    console.log(
      'To enable preqa in this shell: export PATH="$HOME/.local/bin:$PATH"',
    )
}
export function skill(name: string) {
  must(Object.hasOwn(clients, name), 'Select codex or claude')
  const m = state()
  verify(m)
  must(m.version, 'Install the release first')
  const file = target(name)
  if (!owned(file, skillTarget)) {
    link(file, skillTarget)
    try {
      write(manifest, json({ ...m, skills: [...m.skills, name] }))
    } catch (err) {
      fs.unlinkSync(file)
      throw err
    }
  }
  console.log(
    'Skill:',
    file,
    '— open a fresh client session to verify discovery',
  )
}
export function uninstall(yes: boolean) {
  const m = state()
  verify(m)
  must(m.version, 'No managed installation')
  console.log(
    'Remove',
    entry,
    ...m.skills.map(target),
    ...Object.keys(m.versions).map((v) => path.join(base, v)),
  )
  if (!yes)
    return console.log('Preview only. Confirm with preqa uninstall --yes')
  for (const name of m.skills) fs.unlinkSync(target(name))
  fs.unlinkSync(entry)
  fs.unlinkSync(current)
  fs.unlinkSync(manifest)
  for (const v of Object.keys(m.versions))
    fs.rmSync(path.join(base, v), { recursive: true })
}
export function update(yes: boolean) {
  const m = state()
  verify(m)
  must(m.version === version, 'Use the installed CLI')
  const api = 'https://api.github.com/repos/lmmzzh/preqa/releases/latest'
  const r = JSON.parse(
    execFileSync('/usr/bin/curl', ['-q', '-fsS', '--max-time', '30', api], {
      encoding: 'utf8',
    }),
  )
  const next = String(r.tag_name).slice(1)
  must(
    valid(next) && r.tag_name === 'v' + next && !r.draft && !r.prerelease,
    'Unexpected release',
  )
  if (next.localeCompare(version, 'en', { numeric: true }) <= 0)
    return console.log('Current:', version)
  console.log(
    version,
    '→',
    next,
    'https://github.com/lmmzzh/preqa/releases/tag/v' + next,
  )
  if (!yes) return console.log('Preview only. Confirm with preqa update --yes')
  execFileSync(
    '/bin/bash',
    [path.join(root, 'install.sh'), '--version', next],
    { stdio: 'inherit' },
  )
}
