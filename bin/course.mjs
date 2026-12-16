// Shared by the course commands (P94): glpython-ide-links, glpython-published,
// glpython-trees. They run in a course repo (the directory they are called
// from) and find its material and its IDE project list there:
//
//   --materials <dir>   the material (default: materials)
//   --projects <file>   the IDE projects (default: scripts/ide-links.json)
//
// Paths in messages and in the project list are relative to that directory.
// Messages are German: the course's authors read them.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve } from 'node:path'

// The directory the command runs in: through `npm run`, the course repo's
// root, wherever in it npm was called.
export const root = process.cwd()

// Flags (--check), values (--materials <dir>) and the rest, in order.
export function parseArgs(argv, { flags = [], values = [] }, usage) {
  const options = { rest: [] }
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index]
    const name = arg.startsWith('--') ? arg.slice(2) : null
    if (arg === '-h' || arg === '--help') {
      console.log(usage)
      process.exit(0)
    } else if (name !== null && flags.includes(name)) options[name] = true
    else if (name !== null && values.includes(name)) {
      if (index + 1 >= argv.length) fail(`${arg} braucht einen Wert.\n${usage}`)
      options[name] = argv[++index]
    } else if (name !== null) fail(`Unbekannte Option ${arg}.\n${usage}`)
    else options.rest.push(arg)
  }
  return options
}

export function fail(message) {
  console.error(message)
  process.exit(2)
}

export const materialsDir = (options) => resolve(root, options.materials ?? 'materials')
export const projectsFile = (options) => resolve(root, options.projects ?? 'scripts/ide-links.json')

export function readProjects(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    return fail(`Fehler: ${file}: ${error.code === 'ENOENT' ? 'gibt es nicht' : error.message}`)
  }
}

export function markdownFiles(dir) {
  const files = []
  for (const name of readdirSync(dir)) {
    const path = resolve(dir, name)
    if (statSync(path).isDirectory()) files.push(...markdownFiles(path))
    else if (name.endsWith('.md')) files.push(path)
  }
  return files
}
