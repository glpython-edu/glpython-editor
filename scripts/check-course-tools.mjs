// The course commands (P94: bin/glpython-ide-links.mjs, glpython-trees.mjs,
// glpython-published.mjs) on a small course, scripts/course-tools/fixture: one
// material file with one IDE link and one tree, one project list. Each check
// runs on a fresh copy, from the course's directory, as `npm run` does.
//
// The fixture's SVG is the course «Funktionen»'s
// 05-der-rekursive-auswerter/assets/baum/2-plus-3-mal-4-teilbaum.svg, drawn
// by its own scripts/baeume.mjs with glpython-editor v0.1.28: byte for byte.
// glpython-published needs GitHub; only what it decides without it is
// checked here. Needs dist/ (npm run build).
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateRawSync } from 'node:zlib'
import lzString from 'lz-string'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const fixture = join(repo, 'scripts/course-tools/fixture')
const material = 'materials/01-einheit/README.md'
const svg = 'materials/01-einheit/assets/baum/2-plus-3-mal-4.svg'
const project = 'Einheit 1: doppelt'
let failed = 0

const fresh = () => {
  const dir = mkdtempSync(join(tmpdir(), 'glpython-course-'))
  cpSync(fixture, dir, { recursive: true })
  return dir
}
const run = (dir, command, ...args) => {
  const result = spawnSync(process.execPath, [join(repo, 'bin', `${command}.mjs`), ...args], { cwd: dir, encoding: 'utf8' })
  return { code: result.status, out: result.stdout, err: result.stderr }
}
const read = (dir, path) => readFileSync(join(dir, path), 'utf8')
const linkIn = (dir) => read(dir, material).match(/https:\/\/glpython-edu\.github\.io\/\?p=[A-Za-z0-9_-]+/)[0]

async function check(name, body) {
  const dir = fresh()
  try {
    await body(dir)
    console.log(`${name}: ok`)
  } catch (error) {
    failed += 1
    console.error(`${name}: ${error.message}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

await check('ide links: --check on an up-to-date course', (dir) => {
  const result = run(dir, 'glpython-ide-links', '--check')
  assert.equal(result.code, 0, result.out + result.err)
  assert.equal(result.out, 'IDE-Links: 1 (0 veraltet, 0 unbekannt)\n')
})

await check('ide links: --print is the link in the material, in the format of P46', (dir) => {
  const result = run(dir, 'glpython-ide-links', '--print', project)
  assert.equal(result.code, 0, result.err)
  assert.equal(result.out.trim(), linkIn(dir))
  // The same bytes, made here by hand: v 2 (a library), the library first.
  const data = { v: 2, name: project, mainFile: 'doppelt.py', features: ['run', 'repl', 'visualize'], files: {
    'bibliothek.py': { path: 'bibliothek.py', url: 'https://raw.githubusercontent.com/glpython-edu/kurs/main/code/bibliothek.py', readOnly: true },
    'doppelt.py': { path: 'doppelt.py', label: 'doppelt.py', kind: 'python', code: read(dir, 'code/doppelt.py') },
  } }
  assert.equal(result.out.trim(), `https://glpython-edu.github.io/?p=${deflateRawSync(Buffer.from(JSON.stringify(data)), { level: 9 }).toString('base64url')}`)
  const unknown = run(dir, 'glpython-ide-links', '--print', 'Gibt es nicht')
  assert.equal(unknown.code, 2)
  assert.equal(unknown.err, 'Kein Projekt «Gibt es nicht» in scripts/ide-links.json\n')
})

await check('ide links: a changed source - --check reports it, a run rewrites it', (dir) => {
  const before = linkIn(dir)
  writeFileSync(join(dir, 'code/doppelt.py'), 'def doppelt(x):\n    return x + x\n')
  const checked = run(dir, 'glpython-ide-links', '--check')
  assert.equal(checked.code, 1)
  assert.equal(checked.out, `veraltet: ${material}:3 («${project}»)\nIDE-Links: 1 (1 veraltet, 0 unbekannt)\n`)
  assert.equal(linkIn(dir), before, '--check writes nothing')
  const rewritten = run(dir, 'glpython-ide-links')
  assert.equal(rewritten.code, 0)
  assert.equal(rewritten.out, `erneuert: ${material}:3 («${project}»)\nIDE-Links: 1 (1 erneuert, 0 unbekannt)\n`)
  assert.equal(linkIn(dir), run(dir, 'glpython-ide-links', '--print', project).out.trim())
  assert.equal(run(dir, 'glpython-ide-links', '--check').code, 0)
})

await check('ide links: an unknown project and an old ?project= link', (dir) => {
  const old = `https://glpython-edu.github.io/?project=${lzString.compressToEncodedURIComponent(JSON.stringify({ name: project, files: {} }))}`
  const other = `https://glpython-edu.github.io/?p=${deflateRawSync(Buffer.from(JSON.stringify({ v: 1, name: 'Fremd', files: {} }))).toString('base64url')}`
  writeFileSync(join(dir, material), `${read(dir, material)}\n[alt](${old})\n\n[fremd](${other})\n`)
  const result = run(dir, 'glpython-ide-links')
  assert.equal(result.code, 1)
  assert.equal(result.err, `Fehler: ${material}:10: IDE-Link zum Projekt «Fremd» steht nicht in scripts/ide-links.json\n`)
  assert.equal(result.out, `erneuert: ${material}:8 («${project}»)\nIDE-Links: 3 (1 erneuert, 1 unbekannt)\n`)
  assert.ok(!read(dir, material).includes(old), 'the old link is rewritten in the new form')
})

await check('ide links: --materials and --projects from elsewhere', (dir) => {
  const elsewhere = mkdtempSync(join(tmpdir(), 'glpython-elsewhere-'))
  try {
    cpSync(join(dir, 'scripts/ide-links.json'), join(elsewhere, 'projekte.json'))
    // The sources stay relative to the directory the command runs in.
    const result = spawnSync(process.execPath, [join(repo, 'bin/glpython-ide-links.mjs'), '--check', '--materials', 'materials', '--projects', join(elsewhere, 'projekte.json')], { cwd: dir, encoding: 'utf8' })
    assert.equal(result.status, 0, result.stdout + result.stderr)
    const missing = run(dir, 'glpython-ide-links', '--check', '--projects', 'gibt-es-nicht.json')
    assert.equal(missing.code, 2)
    assert.match(missing.err, /gibt-es-nicht\.json: gibt es nicht/)
  } finally {
    rmSync(elsewhere, { recursive: true, force: true })
  }
})

await check('trees: --check, the SVG byte for byte, a missing and an orphaned one, --prune', (dir) => {
  const expected = read(dir, svg)
  let result = run(dir, 'glpython-trees', '--check')
  assert.equal(result.code, 0, result.out + result.err)
  assert.equal(result.out, 'Bäume: 1 (0 fehlt, 0 veraltet, 1 unverändert, 0 verwaist, 0 Fehler)\n')
  unlinkSync(join(dir, svg))
  result = run(dir, 'glpython-trees', '--check')
  assert.equal(result.code, 1)
  assert.equal(result.out, `fehlt: ${svg}\nBäume: 1 (1 fehlt, 0 veraltet, 0 unverändert, 0 verwaist, 0 Fehler)\n`)
  assert.ok(!existsSync(join(dir, svg)), '--check writes nothing')
  result = run(dir, 'glpython-trees')
  assert.equal(result.code, 0)
  assert.equal(read(dir, svg), expected, 'the SVG as the course has it')
  const orphan = 'materials/01-einheit/assets/baum/alt.svg'
  writeFileSync(join(dir, orphan), expected)
  result = run(dir, 'glpython-trees', '--check')
  assert.equal(result.code, 1)
  assert.match(result.out, /^verwaist: materials\/01-einheit\/assets\/baum\/alt\.svg$/m)
  result = run(dir, 'glpython-trees', '--prune')
  assert.match(result.out, /^gelöscht: materials\/01-einheit\/assets\/baum\/alt\.svg$/m)
  assert.ok(!existsSync(join(dir, orphan)))
})

await check('trees: errors in the material', (dir) => {
  writeFileSync(join(dir, material), `${read(dir, material)}\n<!-- data-baum="['+', 2" -->\n![Kaputt](assets/baum/kaputt.svg)\n\n![Ohne Liste](assets/baum/ohne.svg)\n`)
  const result = run(dir, 'glpython-trees', '--check')
  assert.equal(result.code, 1)
  assert.match(result.err, /^Fehler: materials\/01-einheit\/README\.md:11: assets\/baum\/ohne\.svg: kein data-baum="…" im Kommentar direkt vor dem Bild$/m)
  assert.match(result.err, /^Fehler: materials\/01-einheit\/README\.md:8: Missing "\]" at position 8/m)
})

await check('published: what it decides without GitHub', (dir) => {
  // The library's file isn't in the course: no request needed.
  let result = run(dir, 'glpython-published')
  assert.equal(result.code, 1)
  assert.equal(result.err, 'Fehler: code/bibliothek.py gibt es hier nicht – die URL in scripts/ide-links.json zeigt ins Leere\n')
  assert.equal(result.out, 'Veröffentlicht: 1 Dateien geprüft, 1 Probleme\n')
  // Another repo or branch: nothing to check.
  result = run(dir, 'glpython-published', '--repo', 'glpython-edu/anderer-kurs')
  assert.equal(result.code, 0)
  assert.equal(result.out, 'Veröffentlicht: 0 Dateien geprüft, 0 Probleme\n')
  assert.equal(run(dir, 'glpython-published', '--branch', 'dev').out, 'Veröffentlicht: 0 Dateien geprüft, 0 Probleme\n')
})

await check('usage: an unknown option', (dir) => {
  const result = run(dir, 'glpython-trees', '--chek')
  assert.equal(result.code, 2)
  assert.match(result.err, /^Unbekannte Option --chek\./)
})

if (failed > 0) {
  console.error(`${failed} course tool check(s) failed.`)
  process.exit(1)
}
console.log('Course tool checks passed.')
