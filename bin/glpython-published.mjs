#!/usr/bin/env node
// Checks that the published files the IDE links load by URL are the course's
// own (P94; until then the course «Funktionen»'s scripts/veroeffentlicht.mjs),
// e.g. aufgabe.md, parser.py.
//
// For every library in the project list (default scripts/ide-links.json)
// whose URL points into a public GitHub repo
// (raw.githubusercontent.com/<owner>/<repo>/<branch>/<path>), <path> here
// is compared with that repo's version - through the GitHub API, not
// raw.githubusercontent.com, which caches for some minutes. Which repo and
// branch come from the URLs; --repo <owner/name> and --branch <name> keep
// only the libraries of that repo (and branch).
//
//   glpython-published    exit 1 if a file differs or is missing
//
// Options: --projects <file>, --repo <owner/name>, --branch <name>.
import { existsSync, readFileSync } from 'node:fs'
import { relative, resolve } from 'node:path'
import { fail, parseArgs, projectsFile, readProjects, root } from './course.mjs'

const usage = 'Aufruf: glpython-published [--projects <Datei>] [--repo <Besitzer/Name>] [--branch <Name>]'
const options = parseArgs(process.argv.slice(2), { values: ['projects', 'repo', 'branch'] }, usage)
if (options.rest.length > 0) fail(`Unerwartet: ${options.rest.join(' ')}\n${usage}`)
const listFile = projectsFile(options)
const listName = relative(root, listFile)
const projects = readProjects(listFile)
const raw = /^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/([^/]+)\/(.+)$/

const seen = new Set()
const files = []
for (const url of projects.flatMap((project) => project.libraries ?? [])) {
  const match = raw.exec(url)
  if (!match || seen.has(url)) continue
  const [, repo, branch, path] = match
  if ((options.repo !== undefined && repo !== options.repo) || (options.branch !== undefined && branch !== options.branch)) continue
  seen.add(url)
  files.push({ repo, branch, path })
}

let problems = 0
for (const { repo, branch, path } of files) {
  const local = resolve(root, path)
  if (!existsSync(local)) {
    console.error(`Fehler: ${path} gibt es hier nicht – die URL in ${listName} zeigt ins Leere`)
    problems += 1
    continue
  }
  const response = await fetch(`https://api.github.com/repos/${repo}/contents/${path}?ref=${branch}`, {
    headers: { Accept: 'application/vnd.github.raw', 'User-Agent': 'glpython-published' },
  })
  if (response.status === 404) {
    console.error(`Fehler: ${path} ist nicht veröffentlicht`)
    problems += 1
  } else if (!response.ok) {
    console.error(`Fehler: ${path} nicht prüfbar (GitHub antwortet ${response.status})`)
    problems += 1
  } else if ((await response.text()) !== readFileSync(local, 'utf8')) {
    console.error(`Fehler: ${path} weicht von der veröffentlichten Fassung ab – neu synchronisieren`)
    problems += 1
  } else {
    console.log(`gleich: ${path}`)
  }
}
console.log(`Veröffentlicht: ${files.length} Dateien geprüft, ${problems} Probleme`)
process.exitCode = problems > 0 ? 1 : 0
