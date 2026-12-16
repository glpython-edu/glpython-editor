#!/usr/bin/env node
// Expression trees as SVG pictures in a course's material (P94; until then
// the course «Funktionen»'s scripts/baeume.mjs).
//
// A tree is a picture under assets/baum/. Right before it stands a LiaScript
// attribute comment with the list as Python writes it; the alt text describes
// the tree in words. (The list can't be the alt text: LiaScript reads
// «![[…]]» as a text quiz.)
//
//   <!-- data-baum="['+', 2, ['*', 3, 4]]" -->
//   ![Ausdrucksbaum zu 2 + 3 * 4](assets/baum/2-plus-3-mal-4.svg)
//
//   <!-- data-baum="['+', 2, ['*', 3, 4]] – markiert: ['*', 3, 4]" -->
//   <!-- data-baum="['+', 2, ['*', 3, 4]] – markiert: Wurzel" -->
//
// Several marks with «;». The pictures come from renderTreeSvg (src/treeSvg.ts,
// the same layout as in glpython); only files whose content changes are
// written.
//
//   glpython-trees           make the SVGs
//   glpython-trees --check   write nothing; exit 1 if one is missing, outdated or orphaned
//   glpython-trees --prune   delete orphaned SVGs
//   glpython-trees --watch   make them again on every change to the material's *.md
//
// Option: --materials <dir> (see course.mjs).
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, watch, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { renderTreeSvg, TreeSvgError } from '../dist/tree-svg.js'
import { fail, markdownFiles, materialsDir, parseArgs, root } from './course.mjs'

const usage = 'Aufruf: glpython-trees [--check | --prune | --watch] [--materials <Ordner>]'
const options = parseArgs(process.argv.slice(2), { flags: ['check', 'prune', 'watch'], values: ['materials'] }, usage)
if (options.rest.length > 0) fail(`Unerwartet: ${options.rest.join(' ')}\n${usage}`)
const materials = materialsDir(options)
const treeDir = 'assets/baum/'
const markSeparator = ' – markiert: '
const rootMark = 'Wurzel'
const checkOnly = options.check === true
const prune = options.prune === true

function svgFiles(dir) {
  const files = []
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) files.push(...svgFiles(path))
    else if (name.endsWith('.svg') && path.includes('/' + treeDir)) files.push(path)
  }
  return files
}

// All tree images of one Markdown file: { source, target (absolute), line }.
// The source is the data-baum attribute in the LiaScript attribute comment
// directly before the image; the alt text is a description in words.
function treeImages(file) {
  const text = readFileSync(file, 'utf8')
  const images = []
  const errors = []
  const image = /(?:<!--((?:(?!-->)[\s\S])*)-->[ \t]*\n?[ \t]*)?!\[([^\]]*)\]\(\s*(\S*assets\/baum\/[^)\s]+)[^)]*\)/g
  for (const match of text.matchAll(image)) {
    const [, comment, alt, src] = match
    const line = text.slice(0, match.index).split('\n').length
    const source = comment?.match(/data-baum="([^"]*)"/)?.[1]
    if (source === undefined) errors.push({ line, message: `${src}: kein data-baum="…" im Kommentar direkt vor dem Bild` })
    else if (!alt.trim()) errors.push({ line, message: `${src}: Alt-Text fehlt (eine Beschreibung in Worten, z. B. «Ausdrucksbaum zu 2 + 3 * 4»)` })
    else images.push({ source: source.trim(), target: resolve(dirname(file), src), line })
  }
  // A tree image the pattern above didn't recognise, e.g. brackets in its alt text.
  const recognised = new Set([...text.matchAll(image)].map((match) => match.index + match[0].lastIndexOf('](')))
  for (const match of text.matchAll(/\]\(\s*(\S*assets\/baum\/[^)\s]+)/g)) {
    if (!recognised.has(match.index)) {
      const line = text.slice(0, match.index).split('\n').length
      errors.push({ line, message: `${match[1]}: kein Baumbild erkannt – Alt-Text ohne eckige Klammern, die Liste in data-baum="…"` })
    }
  }
  return { images, errors }
}

function parseSource(source) {
  const at = source.indexOf(markSeparator)
  if (at === -1) return { list: source, mark: [], markRoot: false }
  const marks = source.slice(at + markSeparator.length).split(';').map((mark) => mark.trim()).filter(Boolean)
  return { list: source.slice(0, at).trim(), mark: marks.filter((mark) => mark !== rootMark), markRoot: marks.includes(rootMark) }
}

function run() {
  const errors = []
  const byTarget = new Map()
  for (const file of markdownFiles(materials)) {
    const { images, errors: found } = treeImages(file)
    for (const { line, message } of found) errors.push(`${relative(root, file)}:${line}: ${message}`)
    for (const image of images) {
      const where = `${relative(root, file)}:${image.line}`
      const known = byTarget.get(image.target)
      if (known && known.source !== image.source) {
        errors.push(`${where}: ${relative(root, image.target)} hat schon einen anderen Baum (${known.where})`)
        continue
      }
      if (!known) byTarget.set(image.target, { ...image, where })
    }
  }

  const counts = { created: [], updated: [], unchanged: 0 }
  for (const [target, image] of byTarget) {
    const { list, mark, markRoot } = parseSource(image.source)
    let svg
    try {
      svg = renderTreeSvg(list, { mark, markRoot, lang: 'de' })
    } catch (error) {
      if (!(error instanceof TreeSvgError)) throw error
      errors.push(`${image.where}: ${error.message}`)
      continue
    }
    const old = existsSync(target) ? readFileSync(target, 'utf8') : null
    if (old === svg) {
      counts.unchanged += 1
      continue
    }
    ;(old === null ? counts.created : counts.updated).push(relative(root, target))
    if (!checkOnly) {
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, svg)
    }
  }

  const orphans = svgFiles(materials).filter((path) => !byTarget.has(path))
  if (prune && !checkOnly) for (const path of orphans) unlinkSync(path)

  const verb = checkOnly ? ['fehlt', 'veraltet'] : ['erzeugt', 'aktualisiert']
  for (const path of counts.created) console.log(`${verb[0]}: ${path}`)
  for (const path of counts.updated) console.log(`${verb[1]}: ${path}`)
  for (const path of orphans) console.log(`${prune && !checkOnly ? 'gelöscht' : 'verwaist'}: ${relative(root, path)}`)
  for (const error of errors) console.error(`Fehler: ${error}`)
  console.log(`Bäume: ${byTarget.size} (${counts.created.length} ${verb[0]}, ${counts.updated.length} ${verb[1]}, ${counts.unchanged} unverändert, ${orphans.length} verwaist, ${errors.length} Fehler)`)

  const stale = counts.created.length + counts.updated.length + orphans.length
  return errors.length > 0 || (checkOnly && stale > 0) ? 1 : 0
}

if (options.watch) {
  run()
  let timer = null
  watch(materials, { recursive: true }, (_event, name) => {
    if (!name || !name.endsWith('.md')) return
    clearTimeout(timer)
    timer = setTimeout(() => {
      console.log(`— ${new Date().toLocaleTimeString('de-CH')}: ${name}`)
      run()
    }, 200)
  })
  console.log(`Warte auf Änderungen in ${relative(root, materials) || '.'}/ …`)
} else {
  process.exitCode = run()
}
