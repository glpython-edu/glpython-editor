#!/usr/bin/env node
// IDE links to glpython projects made from a course's files (P94; until then
// the course «Funktionen»'s scripts/ide-link.mjs).
//
// The same format as «IDE-Link kopieren» in the embed (glpython-liascript):
// version 2, libraries by their URL (read-only in the IDE), the other files
// with their code, raw deflate and base64url in ?p= (P46; reads the old form
// ?project= with lz-string too).
//
// The projects are in the course's project list (default
// scripts/ide-links.json): name, files with their source and optionally
// readOnly, libraries, mainFile, openFile (the tab open when the link opens),
// features (what the IDE shows, the vocabulary of features= in the embed),
// order (the tabs' order). A link in the material belongs to the project of
// the same name.
//
//   glpython-ide-links                     rewrite the links in the material whose sources changed
//   glpython-ide-links --check             write nothing; exit 1 if a link is outdated or unknown
//   glpython-ide-links --print "<name>"    print one project's link
//
// Options: --materials <dir>, --projects <file> (see course.mjs).
import { readFileSync, writeFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { deflateRawSync, inflateRawSync } from 'node:zlib'
import lzString from 'lz-string'
import { fail, markdownFiles, materialsDir, parseArgs, projectsFile, readProjects, root } from './course.mjs'

const usage = 'Aufruf: glpython-ide-links [--check | --print "<Projekt>"] [--materials <Ordner>] [--projects <Datei>]'
const options = parseArgs(process.argv.slice(2), { flags: ['check'], values: ['print', 'materials', 'projects'] }, usage)
if (options.rest.length > 0) fail(`Unerwartet: ${options.rest.join(' ')}\n${usage}`)
const ideUrl = 'https://glpython-edu.github.io/'
const listFile = projectsFile(options)
const listName = relative(root, listFile)
const projects = readProjects(listFile)

// The IDE shows the tabs in the order of the files in the link; "order" sets
// it (files it doesn't name come after, in their own order).
function ordered(project, entries) {
  const order = project.order ?? []
  const rank = (path) => (order.includes(path) ? order.indexOf(path) : order.length)
  return entries.map((entry, index) => [entry, index]).sort(([a, i], [b, j]) => rank(a[0]) - rank(b[0]) || i - j).map(([entry]) => entry)
}

function linkFor(project) {
  // A file is "path": "source" or "path": { "source": …, "readOnly": true }; the
  // order is the order of the tabs (libraries come after the project's own files).
  const files = Object.entries(project.files).map(([path, entry]) => {
    const { source, readOnly = false } = typeof entry === 'string' ? { source: entry } : entry
    return { path, code: readFileSync(resolve(root, source), 'utf8'), readOnly }
  })
  const libraries = (project.libraries ?? []).map((url) => ({ path: url.split('/').pop(), url }))
  const data = {
    v: libraries.length > 0 ? 2 : 1,
    name: project.name,
    mainFile: project.mainFile ?? files[files.length - 1].path,
    ...(project.openFile ? { openFile: project.openFile } : {}),
    ...(project.features ? { features: project.features } : {}),
    files: Object.fromEntries(ordered(project, [
      ...libraries.map(({ path, url }) => [path, { path, url, readOnly: true }]),
      ...files.map(({ path, code, readOnly }) => [path, { path, label: path, kind: path.endsWith('.py') ? 'python' : 'text', code, ...(readOnly ? { readOnly: true } : {}) }]),
    ])),
  }
  // The compact form (P46): raw deflate, base64url without padding, in ?p= -
  // the same bytes the IDE's «Teilen» writes.
  const encoded = deflateRawSync(Buffer.from(JSON.stringify(data), 'utf8'), { level: 9 }).toString('base64url')
  const url = new URL(ideUrl)
  url.searchParams.set('p', encoded)
  if (url.pathname.length + url.search.length > 8192) {
    url.search = ''
    url.hash = new URLSearchParams({ p: encoded }).toString()
  }
  return url.toString()
}

// Reads both forms: ?p= (deflate) and the old ?project= (lz-string).
function nameOf(link) {
  const url = new URL(link)
  const hash = new URLSearchParams(url.hash.slice(1))
  try {
    const compact = url.searchParams.get('p') ?? hash.get('p')
    if (compact) return JSON.parse(inflateRawSync(Buffer.from(compact, 'base64url')).toString('utf8')).name
    return JSON.parse(lzString.decompressFromEncodedURIComponent(url.searchParams.get('project') ?? hash.get('project'))).name
  } catch {
    return null
  }
}

if (options.print !== undefined) {
  const project = projects.find((entry) => entry.name === options.print)
  if (!project) {
    console.error(`Kein Projekt «${options.print}» in ${listName}`)
    process.exit(2)
  }
  console.log(linkFor(project))
} else {
  const checkOnly = options.check === true
  const fresh = new Map(projects.map((project) => [project.name, linkFor(project)]))
  const linkPattern = /https:\/\/glpython-edu\.github\.io\/[?#](?:project|p)=[A-Za-z0-9+\-$_%]+/g
  let stale = 0
  let unknown = 0
  let links = 0
  for (const file of markdownFiles(materialsDir(options))) {
    const text = readFileSync(file, 'utf8')
    const updated = text.replace(linkPattern, (link, offset) => {
      links += 1
      const name = nameOf(link)
      const where = `${relative(root, file)}:${text.slice(0, offset).split('\n').length}`
      if (!fresh.has(name)) {
        unknown += 1
        console.error(`Fehler: ${where}: IDE-Link zum Projekt «${name}» steht nicht in ${listName}`)
        return link
      }
      if (fresh.get(name) === link) return link
      stale += 1
      console.log(`${checkOnly ? 'veraltet' : 'erneuert'}: ${where} («${name}»)`)
      return fresh.get(name)
    })
    if (!checkOnly && updated !== text) writeFileSync(file, updated)
  }
  console.log(`IDE-Links: ${links} (${stale} ${checkOnly ? 'veraltet' : 'erneuert'}, ${unknown} unbekannt)`)
  process.exitCode = unknown > 0 || (checkOnly && stale > 0) ? 1 : 0
}
