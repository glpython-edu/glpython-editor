// Browser check of the console: Tests, then an edit, then Tests again -
// without ▶ Run in between - runs the edited code, and its report is in
// view, also when the learner scrolled up to read the first report (P20:
// the second report used to land out of view below the first one). Tests
// starts as Run does, so the console then holds only the new report, and
// the REPL has the definitions just tested (not the ones of the last Run).
// With "coverage" in features (P23), a report that all passed lists the
// lines no example executed - which also checks that Pyodide's Python has
// sys.monitoring - and without it, or with a failing example, it doesn't.
// input() (P36) asks in the console's input line where the parent page is
// cross-origin isolated (a recursive REPL, Stop and Ctrl+D → EOFError, the
// visualizer), and without isolation stops with an error and its hint.
// The visualizer (P39): a named list indexed in one step, a long list
// abbreviated in the step and the variables and shown in full on request.
// A display of literals has no steps, in Ersetzung and Kasten (P40); every
// step changes the code or the variables.
// The run file is the module __main__ (P37), also in the REPL after it.
// With listtree, lists that read as a tree are drawn as one, in the
// variables, the full-value dialog and on request for a REPL value; nothing
// of it without. Their layout: no two nodes overlap, children in order below
// their parent, the parent centred over them. In a narrow embed (420px) a
// wide tree starts with its root in the middle, shows a hint at each edge
// where more is hidden, and scrolls with the keyboard.
// A steady height: while stepping through a visualization the embed keeps
// one height (the visualizer the tallest step's, at most 80% of the window,
// the console the last step's output), and the current line stays in view.
// The trees (with "tree"; until P65 the mode «Baum», now «Ersetzung» with
// the option «Ausdrücke als Bäume auswerten»): «Ersetzung»'s steps plus open
// and close for each tree, nodes that stay in place, one height, and the
// hint at a call that stays a box only without trees; without "tree" no
// option. P65: the option in «Kasten» too, the presets, the stored choice.
//
// Drives the built embed (dist-embed/, from npm run build:embed) in Chrome
// through its protocol, as the LiaScript macro does; Pyodide comes from its
// CDN. Needs Google Chrome (GitHub's ubuntu-latest has it).
//
//   npm run build:embed && npm run test:console
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { chromium } from 'playwright-core'
import { readFile } from 'node:fs/promises'

const port = 4185
const origin = `http://localhost:${port}`
const server = spawn('npx', ['vite', 'preview', '--config', 'vite.embed.config.ts', '--port', String(port), '--strictPort'], { stdio: 'ignore' })
// The dev channel's embed (P63: its badge in the visualizer's bar), built
// from the same source into dist-embed-dev/ (a second of building) and
// served on a port of its own.
const devPort = port + 1
const devOrigin = `http://localhost:${devPort}`
const devDir = new URL('../dist-embed-dev', import.meta.url).pathname
const devBuild = spawnSync('npx', ['vite', 'build', '--config', 'vite.embed.config.ts', '--outDir', devDir], { env: { ...process.env, GLPYTHON_CHANNEL: 'dev' }, stdio: 'ignore' })
if (devBuild.status !== 0) throw new Error('the dev embed did not build')
const devServer = spawn('npx', ['vite', 'preview', '--config', 'vite.embed.config.ts', '--outDir', devDir, '--port', String(devPort), '--strictPort'], { stdio: 'ignore' })
const stopServer = () => { server.kill(); devServer.kill() }
process.on('exit', stopServer)

// The parent page, served on the embed's own origin: it loads the embed and
// passes messages on, version 4. Its own query (e.g. "?features=…") goes on
// to the embed. As the LiaScript macro does, it sets the iframe to the
// height the embed reports, at most "?cap=" (default 900px; the macro: 80%
// of the course's visible height) - then the embed scrolls inside. Its
// iframe is styled as the macro's (P67): a 1px top border inside the height
// it sets (LiaScript's border-box), so the embed gets 1px less than it
// reported.
const harness = `<!doctype html><meta charset="utf-8"><body style="margin:0">
<iframe id="embed" style="width:760px;height:170px;box-sizing:border-box;border:0;border-top:1px solid #ccc"></iframe>
<script>
  const iframe = document.querySelector('#embed')
  let cap = Number(new URLSearchParams(location.search).get('cap')) || 900
  const fit = () => { if (window.reported) iframe.style.height = Math.min(cap, window.reported.height) + 'px' }
  window.setCap = (height) => { cap = height; fit() }
  window.ready = false
  window.send = (type, source) => iframe.contentWindow.postMessage({ type: 'glpython:' + type, version: 4, source, mode: 'eval' }, location.origin)
  addEventListener('message', (event) => {
    if (event.data?.type === 'glpython:ready') window.ready = true
    if (event.data?.type === 'glpython:resize') { window.reported = event.data; window.resizes = (window.resizes ?? 0) + 1; fit() }
  })
  iframe.src = './index.html?parentOrigin=' + encodeURIComponent(location.origin) + '&mode=eval&lang=de' + location.search.replace('?', '&')
</script>`

const program = (examples) => `def schnitt(a, b):\n    """\n${examples.map(([call, want]) => `    >>> ${call}\n    ${want}\n`).join('')}    """\n    return (a + b) / 2\n`
// Enough failing examples that the report is taller than the console.
const failing = program([['schnitt(4, 6)', '6'], ['schnitt(6, 4)', '4.5'], ['schnitt(2, 2)', '3'], ['schnitt(1, 1)', '7'], ['schnitt(0, 4)', '1']])
const edited = program([['schnitt(4, 6)', '5.0'], ['schnitt(6, 4)', '4.5'], ['schnitt(2, 2)', '3'], ['schnitt(1, 1)', '7'], ['schnitt(0, 4)', '1']])
// "5" for 5.0 passes: Tests compares values, not their display.
const passing = program([['schnitt(4, 6)', '5']])
const passingEdited = program([['schnitt(4, 6)', '5'], ['schnitt(1, 2)', '1.5']])

let failed = 0
// The cases, each named (testCase below), and which of them run: all of
// them, or with "--shard k/n" the k-th of n parts (CI runs the parts as
// parallel jobs, P73). Which part a case belongs to is in
// console-shards.json, balanced by the cases' durations; a case not listed
// there (a new one) goes to a part by its name, so it runs anyway. With
// "--list" nothing runs: each part's cases are printed.
//   npm run test:console -- --shard 2/4
//   npm run test:console -- --list --shard 1/4   (the count is what counts)
// "--case name" runs that case only (and the warm-up), for working on it.
const args = process.argv.slice(2)
const onlyCase = args.includes('--case') ? args[args.indexOf('--case') + 1] : null
const listOnly = args.includes('--list')
const shardArg = args.includes('--shard') ? args[args.indexOf('--shard') + 1] : args.find((arg) => arg.startsWith('--shard='))?.slice('--shard='.length)
const shardMap = JSON.parse(await readFile(new URL('./console-shards.json', import.meta.url), 'utf8'))
const shard = shardArg === undefined ? null : (() => {
  const match = /^(\d+)\/(\d+)$/.exec(shardArg)
  if (!match || Number(match[1]) < 1 || Number(match[1]) > Number(match[2])) throw new Error(`--shard takes k/n with 1 <= k <= n, not ${shardArg}`)
  return { index: Number(match[1]), count: Number(match[2]) }
})()
const shardCount = shard?.count ?? shardMap.shards
const shardOf = (name) => {
  const listed = shardCount === shardMap.shards ? shardMap.cases[name] : undefined
  if (listed !== undefined) return listed
  let hash = 0
  for (const character of name) hash = (hash * 31 + character.codePointAt(0)) >>> 0
  return (hash % shardCount) + 1
}
const shardLabel = shard ? `shard ${shard.index}/${shard.count}` : 'all cases'
const caseNames = new Set()
const timings = []
const failures = []
const testCase = async (name, run) => {
  if (caseNames.has(name)) throw new Error(`two cases named ${name}`)
  caseNames.add(name)
  if (listOnly || (shard && shardOf(name) !== shard.index) || (onlyCase !== null && name !== onlyCase)) return
  const before = failed
  const started = Date.now()
  try {
    await run()
  } catch (error) {
    failed += 1
    console.error(`${name}: ${error.stack ?? error}`)
  }
  timings.push([name, Date.now() - started])
  if (failed > before) failures.push(name)
}
const browser = await chromium.launch({ channel: 'chrome', headless: true })
// Pyodide and Monaco come from jsDelivr (about 18 MB). Each case has a page
// in a browser context of its own, so that storage, routes and headers don't
// carry over - and a new context starts with an empty HTTP cache: every case
// downloaded all of it again, some 25 times per run, and now and then a
// download stalled past a case's 60 s (P58). Instead each file is fetched
// once per run and served from memory to every context. A failed fetch is
// not retried: the request fails, as it would in the browser.
const cdn = new Map()
let served = 0
const newPage = async (options) => {
  const context = await browser.newContext(options)
  await context.route('https://cdn.jsdelivr.net/**', async (route) => {
    const url = route.request().url()
    served += 1
    if (!cdn.has(url)) cdn.set(url, route.fetch().then(async (response) => ({ status: response.status(), headers: response.headers(), body: await response.body() })))
    let file
    try { file = await cdn.get(url) } catch { cdn.delete(url); return route.abort('failed') }
    if (file.status >= 400) cdn.delete(url)
    // The body is already decoded.
    const headers = Object.fromEntries(Object.entries(file.headers).filter(([name]) => name !== 'content-encoding' && name !== 'content-length'))
    await route.fulfill({ status: file.status, headers, body: file.body })
  })
  const page = await context.newPage()
  page.on('close', () => { context.close().catch(() => {}) })
  return page
}
try {
  for (let attempt = 0; ; attempt++) {
    try { await fetch(`${origin}/index.html`); await fetch(`${devOrigin}/index.html`); break } catch { if (attempt > 50) throw new Error('vite preview did not start') }
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  // Pyodide's files first, before any case: then a case's 60 s are for
  // Python, not for the network, and a CDN that doesn't answer is reported
  // as such instead of as a slow case.
  if (!listOnly) {
    const page = await newPage({ viewport: { width: 800, height: 950 } })
    await page.route(`${origin}/check-console.html`, (route) => route.fulfill({ contentType: 'text/html', body: harness }))
    await page.goto(`${origin}/check-console.html`)
    await page.waitForFunction(() => window.ready, null, { timeout: 120000 })
    await page.evaluate(() => window.send('run', 'print("warm")'))
    await page.frameLocator('#embed').locator('.console').filter({ hasText: 'warm' }).waitFor({ timeout: 300000 })
      .catch(() => { throw new Error('Pyodide did not load from jsDelivr within 5 minutes') })
    await page.close()
  }
  await testCase('tests-report-in-view', async () => {
    for (const [label, first, second, firstSummary, secondSummary] of [
      ['Tests → fail → edit → Tests', failing, edited, '0 von 5 Beispielen bestanden', '1 von 5 Beispielen bestanden'],
      ['Tests → pass → edit → Tests', passing, passingEdited, '1 von 1 Beispielen bestanden', '2 von 2 Beispielen bestanden'],
    ]) {
      const page = await newPage({ viewport: { width: 800, height: 950 } })
      await page.route(`${origin}/check-console.html`, (route) => route.fulfill({ contentType: 'text/html', body: harness }))
      await page.goto(`${origin}/check-console.html`)
      await page.waitForFunction(() => window.ready, null, { timeout: 120000 })
      const frame = page.frameLocator('#embed')
      const summaries = frame.locator('.test-summary')
      await page.evaluate((source) => window.send('test', source), first)
      await summaries.first().waitFor({ timeout: 60000 })
      const firstSeen = await summaries.allInnerTexts()
      // The learner reads the report from its top.
      await frame.locator('.console').evaluate((element) => { element.scrollTop = 0; element.dispatchEvent(new Event('scroll')) })
      await page.evaluate((source) => window.send('test', source), second)
      // The new report: its summary appears (before the fix: as a second one).
      await page.frames()[1].waitForFunction((want) => [...document.querySelectorAll('.test-summary')].some((summary) => summary.textContent === want), secondSummary, { timeout: 60000 })
      await page.waitForTimeout(300)
      try {
        assert.deepEqual(firstSeen, [firstSummary], `${label}: the first run's report`)
        assert.deepEqual(await summaries.allInnerTexts(), [secondSummary], `${label}: the second run tests the edited code, in an emptied console`)
        const inView = await frame.locator('.console').evaluate((element) => {
          const view = element.getBoundingClientRect()
          const summary = [...element.querySelectorAll('.test-summary')].at(-1).getBoundingClientRect()
          return summary.top >= view.top && summary.bottom <= view.bottom
        })
        assert.ok(inView, `${label}: the new report's summary is in the console's view`)
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(error.message)
      }
      await page.close()
    }
  })
  await testCase('tests-edit-repl', async () => {
    // Edit → Tests → the REPL uses the new definition, without ▶ Run.
    const page = await newPage({ viewport: { width: 800, height: 950 } })
    await page.route(`${origin}/check-console.html`, (route) => route.fulfill({ contentType: 'text/html', body: harness }))
    await page.goto(`${origin}/check-console.html`)
    await page.waitForFunction(() => window.ready, null, { timeout: 120000 })
    const frame = page.frameLocator('#embed')
    const repl = frame.getByRole('textbox', { name: 'Python-Eingabe' })
    const ask = async (input) => {
      const count = await frame.locator('.repl-value, .repl-entry .output-error').count()
      await repl.fill(input)
      await repl.press('Enter')
      await frame.locator('.repl-value, .repl-entry .output-error').nth(count).waitFor({ timeout: 30000 })
      return frame.locator('.repl-value, .repl-entry .output-error').nth(count).innerText()
    }
    const version = (value) => `def f():\n    """\n    >>> f()\n    ${value}\n    """\n    return ${value}\n`
    await page.evaluate((source) => window.send('test', source), version(1))
    await frame.locator('.test-summary').waitFor({ timeout: 60000 })
    const before = await ask('f()')
    await page.evaluate((source) => window.send('test', source), version(2))
    // Tests empties the console (before: the REPL entry stayed).
    await frame.locator('.repl-entry').waitFor({ state: 'detached', timeout: 15000 }).catch(() => {})
    await frame.locator('.test-summary').last().waitFor({ timeout: 60000 })
    await page.waitForTimeout(500)
    const after = await ask('f()')
    try {
      assert.deepEqual([before, after], ['1', '2'], 'edit → Tests → the REPL uses the new definition')
      console.log('Tests → REPL → edit → Tests → REPL: ok')
    } catch (error) {
      failed += 1
      console.error(error.message)
    }
    await page.close()
  })

  // Coverage after Tests.
  const bewertung = `def bewertung(note):\n    """\n    >>> bewertung(5)\n    'genügend'\n    >>> bewertung(6)\n    'genügend'\n    """\n    if note >= 4:\n        return "genügend"\n    else:\n        return "ungenügend"\n`
  const istGenuegend = `def ist_genuegend(note):\n    """\n    >>> ist_genuegend(5.5)\n    True\n    >>> ist_genuegend(3.5)\n    False\n    """\n    return note >= 4\n`
  const bewertungFailing = bewertung.replace(">>> bewertung(6)\n    'genügend'", ">>> bewertung(6)\n    'gut'")
  await testCase('coverage', async () => {
    for (const [label, query, source, expected] of [
      ['coverage: a line no example ran', '?features=run,repl,visualize,tests,coverage', bewertung, 'Von keinem Beispiel ausgeführt:\nZeile 11: return "ungenügend"'],
      ['coverage: every line ran', '?features=run,repl,visualize,tests,coverage', istGenuegend, 'Jede Zeile der Funktionen wurde von mindestens einem Beispiel ausgeführt. Ob die Beispiele auch die Grenzfälle prüfen, zeigt das nicht.'],
      ['coverage: not with a failing example', '?features=run,repl,visualize,tests,coverage', bewertungFailing, null],
      ['coverage: not without it in features', '?features=run,repl,visualize,tests', bewertung, null],
      ['coverage: not without features', '', bewertung, null],
    ]) {
      const page = await newPage({ viewport: { width: 800, height: 950 } })
      await page.route((url) => url.pathname === '/check-console.html', (route) => route.fulfill({ contentType: 'text/html', body: harness }))
      await page.goto(`${origin}/check-console.html${query}`)
      await page.waitForFunction(() => window.ready, null, { timeout: 120000 })
      const frame = page.frameLocator('#embed')
      await page.evaluate((source) => window.send('test', source), source)
      await frame.locator('.test-summary').waitFor({ timeout: 60000 })
      try {
        const coverage = (await frame.locator('.test-coverage').allInnerTexts()).map((text) => text.replace(/\n+/g, '\n'))
        assert.deepEqual(coverage, expected === null ? [] : [expected], label)
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(error.message)
      }
      await page.close()
    }
  })

  // input() asks in the console's input line (P36). The parent page sends
  // COOP/COEP, so the embed is cross-origin isolated and can wait, as the IDE.
  const isolated = { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' }
  const language = 'def berechnen(text):\n    return eval(text)\n\ndef repl():\n    text = input("> ")\n    if text == "ende":\n        return\n    print(berechnen(text))\n    repl()\n'
  const openEmbed = async (headers, query = '', width = 760, at = origin, pageOptions = { viewport: { width: 800, height: 950 } }) => {
    const page = await newPage(pageOptions)
    await page.route((url) => url.pathname === '/check-console.html', (route) => route.fulfill({ contentType: 'text/html', body: harness.replace('width:760px', `width:${width}px`), headers }))
    await page.goto(`${at}/check-console.html${query}`)
    await page.waitForFunction(() => window.ready, null, { timeout: 120000 })
    return page
  }
  // A view of the visualizer (P65): «Kasten» or «Ersetzung», with or
  // without the option «Ausdrücke als Bäume auswerten» in «⋯ Optionen».
  // «Baum» is «Ersetzung» with it (until P65 a mode of its own).
  const treesOption = (frame) => frame.getByRole('menuitemcheckbox', { name: 'Ausdrücke als Bäume auswerten' })
  const setTrees = async (frame, on) => {
    await frame.getByRole('button', { name: 'Optionen' }).click()
    const item = treesOption(frame)
    if ((await item.getAttribute('aria-checked') === 'true') !== on) await item.click()
    await item.press('Escape')
  }
  const showView = async (frame, name) => {
    const [mode, trees] = name === 'Baum' ? ['Ersetzung', true] : name === 'Kasten mit Bäumen' ? ['Kasten', true] : [name, false]
    await frame.locator('.visualizer-mode button', { hasText: mode }).click()
    await setTrees(frame, trees)
  }
  // The transcript as it reads, without the entries' Visualize buttons: next
  // to a ">>>" line or on a line of their own, depending on the width.
  const consoleText = (frame) => frame.locator('.console').evaluate((console) => {
    const buttons = [...console.querySelectorAll('.repl-entry-visualize, .repl-entry-tree')]
    for (const button of buttons) button.style.display = 'none'
    const text = console.innerText
    for (const button of buttons) button.style.display = ''
    return text
  })
  // A visualization is shown once its steps are measured: until then the
  // embed draws some steps a second time, hidden, to know their height.
  const measured = (frame) => frame.locator('.visualizer-view[data-steady-height="done"]').waitFor({ timeout: 30000 })
  const programLine = (frame) => frame.locator('.repl-line--program .repl-input')
  // A global variable's box (P53): hovering over its entry in the footer.
  const peekOf = async (frame, name) => {
    // An open box may cover the entry: leave it first, it closes.
    const page = frame.owner().page()
    await page.mouse.move(0, 0)
    await frame.locator('.visualizer-globals-peek').waitFor({ state: 'detached', timeout: 5000 })
    await frame.locator(`.visualizer-globals .locals-row[data-name="${name}"]`).hover()
    const peek = frame.locator('.visualizer-globals-peek')
    await peek.waitFor({ timeout: 5000 })
    return peek
  }
  // A REPL input, once the REPL is free again (until then it keeps the text).
  const enterRepl = async (frame, text) => {
    const repl = frame.locator('.repl-line .repl-input')
    await frame.getByRole('textbox', { name: 'Python-Eingabe' }).fill(text)
    for (let attempt = 0; attempt < 100 && await repl.inputValue() === text; attempt++) {
      await repl.press('Enter')
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  const answer = async (frame, text, prompt = '> ') => {
    await programLine(frame).waitFor({ timeout: 30000 })
    assert.equal(await frame.locator('.repl-line--program .repl-prompt').textContent(), prompt, 'the input line shows the prompt')
    // While it waits, the REPL's >>> line is the program's input line.
    assert.equal(await frame.locator('.repl-line:not(.repl-line--program)').count(), 0, 'no >>> line while the program waits')
    await programLine(frame).fill(text)
    await programLine(frame).press('Enter')
  }
  await testCase('input-isolated', async () => {
    {
      const page = await openEmbed(isolated)
      const frame = page.frameLocator('#embed')
      try {
        await page.evaluate((source) => window.send('run', source), language)
        await frame.locator('.console').getByText('(Keine Ausgabe)').waitFor({ timeout: 60000 })
        await enterRepl(frame, 'repl()')
        // The input line takes the focus (and keeps the >>> line's).
        await programLine(frame).waitFor({ timeout: 30000 })
        assert.ok(await programLine(frame).evaluate((element) => element === document.activeElement), 'the input line has the focus')
        await answer(frame, '1 + 2')
        await answer(frame, '2 * (3 + 4)')
        await answer(frame, 'ende')
        await frame.locator('.repl-line:not(.repl-line--program)').waitFor({ timeout: 30000 })
        assert.match(await consoleText(frame), />>> repl\(\)\n> 1 \+ 2\n3\n> 2 \* \(3 \+ 4\)\n14\n> ende/, 'transcript of the recursive REPL')
        console.log('input(): a recursive REPL in the console: ok')

        // Stop while it waits: EOFError, Python keeps its session.
        await enterRepl(frame, 'repl()')
        await answer(frame, '5 * 5')
        await programLine(frame).waitFor({ timeout: 30000 })
        await page.evaluate(() => document.querySelector('#embed').contentWindow.postMessage({ type: 'glpython:stop', version: 4 }, location.origin))
        await frame.locator('.repl-line:not(.repl-line--program)').waitFor({ timeout: 30000 })
        const stopped = await consoleText(frame)
        assert.match(stopped, /> 5 \* 5\n25\n> \n[\s\S]*EOFError: EOF when reading a line/, 'Stop → EOFError after the prompt')
        assert.doesNotMatch(stopped, /Python wurde neu gestartet/, 'Stop while waiting does not restart Python')
        // Ctrl+D in the empty line does the same.
        await enterRepl(frame, 'input("Name: ")')
        await programLine(frame).waitFor({ timeout: 30000 })
        await programLine(frame).press('Control+d')
        await frame.locator('.repl-line:not(.repl-line--program)').waitFor({ timeout: 30000 })
        // The error may arrive just after the line is back.
        await frame.locator('.console', { hasText: /Name: \n[\s\S]*EOFError/ }).waitFor({ timeout: 10000 }).catch(() => {})
        assert.match(await consoleText(frame), /Name: \n[\s\S]*EOFError/, 'Ctrl+D → EOFError')
        console.log('input(): Stop and Ctrl+D end the wait with EOFError: ok')

        // The visualizer asks while it records, then shows the steps.
        await page.evaluate((source) => window.send('visualize', source), 'text = input("> ")\nprint(eval(text))\n')
        await answer(frame, '2 * 3')
        await frame.locator('.visualizer-step-count').waitFor({ timeout: 60000 })
        await measured(frame)
        console.log('input(): the visualizer asks, then shows the steps: ok')
      } catch (error) {
        failed += 1
        console.error(error.message)
        console.error('console:', JSON.stringify(await consoleText(frame).catch(() => '?')))
      }
      await page.close()
    }
  })
  await testCase('visualizer-lists', async () => {
    // The visualizer (P39), in Ersetzung: indexing a named list is one step,
    // a named list passed to a call is still replaced by its value. A long
    // list is abbreviated in the step and in the variables, within the code's
    // width, and opens in full; an expression tree stays complete.
    {
      const page = await openEmbed({})
      const frame = page.frameLocator('#embed')
      const lines = () => frame.locator('.frame-box--root > .frame-code > .frame-line-row .frame-line').allInnerTexts()
      const stepButton = (index) => frame.locator('.visualizer-controls button').nth(index)
      try {
        await page.evaluate((source) => window.send('visualize', source), 'def notenschnitt(noten):\n    return sum(noten) / len(noten)\n\ndauer = [1, 2, 30]\nx = dauer[0] + dauer[1]\ny = [1, 2, 30][1]\nschnitt = notenschnitt(dauer)\n')
        await frame.locator('.visualizer-step-count').waitFor({ timeout: 60000 })
        await measured(frame)
        const seen = { 5: [], 6: [], 7: [] }
        while (!(await stepButton(2).isDisabled())) {
          await stepButton(2).click()
          const texts = await lines()
          for (const line of [5, 6, 7]) if (seen[line].at(-1) !== texts[line - 1]) seen[line].push(texts[line - 1])
        }
        assert.deepEqual(seen[5], ['x = dauer[0] + dauer[1]', 'x = 1 + dauer[1]', 'x = 1 + 2', 'x = 3'], 'dauer[0] + dauer[1]: one step per element')
        assert.deepEqual(seen[6], ['y = [1, 2, 30][1]', 'y = 2'], 'a list literal indexed directly')
        assert.ok(seen[7].includes('schnitt = notenschnitt([1, 2, 30])'), `a named list passed to a call: ${JSON.stringify(seen[7])}`)
        console.log('visualizer: a named list indexed in one step: ok')

        await page.evaluate((source) => window.send('visualize', source), 'l = list(range(1, 101))\nbaum = ["+", ["*", 2, ["-", 7, 3]], ["/", ["+", 1, 2], 3]]\n')
        await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
        await measured(frame)
        await stepButton(3).click()
        await frame.locator('.locals-row[data-name="baum"]').waitFor({ timeout: 30000 })
        const short = '[1, 2, 3, 4, 5, …, 100]'
        assert.equal((await lines())[0], `l = ${short}`, 'the step: abbreviated')
        const panelValue = frame.locator('.locals-row[data-name="l"] .locals-value')
        assert.equal(await panelValue.innerText(), short, 'the variables: the same abbreviation')
        assert.equal(await frame.locator('.locals-row[data-name="baum"] .locals-value').innerText(), "['+', ['*', 2, ['-', 7, 3]], ['/', ['+', 1, 2], 3]]", 'an expression tree: complete')
        const inline = frame.locator('.frame-box--root .visual-substituted-value.visual-value-more').first()
        const codeBox = await frame.locator('.frame-box--root > .frame-code').boundingBox()
        const valueBox = await inline.boundingBox()
        assert.ok(valueBox.x + valueBox.width <= codeBox.x + codeBox.width, 'the step value stays within the code')
        const full = `[${Array.from({ length: 100 }, (_, index) => index + 1).join(', ')}]`
        // A global variable: its box, on hover. A step's value: the dialog.
        const peek = await peekOf(frame, 'l')
        assert.equal(await peek.locator('.visualizer-globals-value-text').innerText(), full, 'the variables: the full value')
        assert.equal(await peek.locator('.locals-value-length').innerText(), '100 Werte', 'the variables: its length')
        await page.mouse.move(0, 0)
        await peek.waitFor({ state: 'detached', timeout: 5000 })
        for (const [label, target] of [['the step', inline]]) {
          await target.click()
          const dialog = frame.getByRole('dialog')
          assert.equal(await dialog.locator('.full-value-text').innerText(), full, `${label}: the full value`)
          assert.match(await dialog.locator('.input-dialog-heading').innerText(), /100 Werte/, `${label}: its length`)
          await page.keyboard.press('Escape')
          await dialog.waitFor({ state: 'detached', timeout: 5000 })
        }
        console.log('visualizer: a long list abbreviated, in full on request: ok')

        // P40: only the parts that change have steps, in both modes.
        const displays = 'baum = ["+", ["*", 2, ["-", 7, -3]], ["/", ["+", 1, 2], 3]]\nr = [-1, 2]\nx = [1 + 2, 3, 4]\na = 5\ny = [a, 2]\nn = 2\nw = ["+", 1, ["*", n, 3]]\n'
        for (const mode of ['Kasten', 'Ersetzung']) {
          await frame.locator('.visualizer-mode').getByRole('button', { name: mode }).click()
          await page.evaluate((source) => window.send('visualize', source), displays)
          await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
          await measured(frame)
          await frame.locator('.frame-box--root > .frame-code .frame-line').filter({ hasText: 'baum = ' }).waitFor({ timeout: 30000 })
          if (!(await stepButton(0).isDisabled())) await stepButton(0).click()
          await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 5000 })
          const snapshot = async () => JSON.stringify([await lines(), await frame.locator('.locals-row').allInnerTexts()])
          const seen = { 1: [], 3: [], 5: [], 7: [] }
          let previous = await snapshot()
          let steps = 0
          while (!(await stepButton(2).isDisabled())) {
            await stepButton(2).click()
            steps += 1
            const current = await snapshot()
            assert.notEqual(current, previous, `${mode}, step ${steps}: something changes`)
            previous = current
            const texts = await lines()
            for (const line of [1, 3, 5, 7]) if (seen[line].at(-1) !== texts[line - 1]) seen[line].push(texts[line - 1])
          }
          assert.equal(steps, 10, `${mode}: seven assignments and three substitutions`)
          assert.deepEqual(seen[1], ['baum = ["+", ["*", 2, ["-", 7, -3]], ["/", ["+", 1, 2], 3]]'], `${mode}: the literal tree`)
          assert.ok(seen[3].includes('x = [3, 3, 4]'), `${mode}: [1 + 2, 3, 4]: ${JSON.stringify(seen[3])}`)
          assert.ok(seen[5].includes('y = [5, 2]'), `${mode}: [a, 2]: ${JSON.stringify(seen[5])}`)
          assert.ok(seen[7].includes('w = ["+", 1, ["*", 2, 3]]'), `${mode}: the tree with n: ${JSON.stringify(seen[7])}`)
        }
        console.log('visualizer: a display of literals has no steps: ok')
      } catch (error) {
        failed += 1
        console.error(error.message)
      }
      await page.close()
    }
  })
  await testCase('listtree', async () => {
    // listtree (P34): trees in the variables, the dialog and the REPL - and
    // without the feature, none of it.
    for (const query of ['?features=run,repl,visualize,listtree', '']) {
      const label = query ? 'listtree' : 'listtree: not without it in features'
      const page = await openEmbed({}, query)
      const frame = page.frameLocator('#embed')
      try {
        await page.evaluate((source) => window.send('visualize', source), 'baum = ["+", ["var", "x"], ["f", 1, 2]]\ngross = ["+", ["*", 2, ["-", 7, 3]], ["/", ["+", 1, 2], ["liste", "anna", "ben", "carla", 12345]]]\nnamen = ["Anna", "Ben"]\n')
        await frame.locator('.visualizer-step-count').waitFor({ timeout: 60000 })
        await measured(frame)
        await frame.locator('.visualizer-controls button').nth(3).click()
        await frame.locator('.locals-row[data-name="namen"]').waitFor({ timeout: 30000 })
        // The trees of global variables are in their boxes (P53).
        const treeOf = (_name) => frame.locator('.visualizer-globals-peek .value-tree')
        const parts = (tree) => tree.locator('.value-tree-node, .value-tree-leaf').allInnerTexts()
        await frame.getByRole('button', { name: 'Optionen' }).click()
        const toggle = frame.getByRole('menuitemcheckbox', { name: 'Listen als Baum zeigen' })
        if (!query) {
          assert.equal(await frame.locator('.value-tree, .locals-tree').count(), 0, 'no trees')
          assert.equal(await toggle.count(), 0, 'no switch')
        } else {
          await page.keyboard.press('Escape')
          const peek = await peekOf(frame, 'baum')
          assert.deepEqual(await parts(treeOf('baum')), ['+', 'var', "'x'", 'f', '1', '2'], 'the tree, labels without quotes')
          assert.equal(await peek.locator('.value-tree-scroll').getAttribute('aria-label'), "['+', ['var', 'x'], ['f', 1, 2]]", 'its text alternative')
          assert.equal(await frame.locator('.locals-row[data-name="baum"] .locals-value').innerText(), "['+', ['var', 'x'], ['f', 1, 2]]", 'the text stays')
          // No two nodes overlap; each child is below its parent; the tree
          // stays within the box.
          const boxes = await treeOf('baum').locator('.value-tree-node, .value-tree-leaf').evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().toJSON()))
          for (const [index, a] of boxes.entries()) for (const b of boxes.slice(index + 1)) assert.ok(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top, `nodes overlap: ${JSON.stringify([a, b])}`)
          assert.ok(boxes[1].top > boxes[0].bottom, 'a child below its parent')
          const peekBox = await peek.boundingBox()
          assert.ok(Math.max(...boxes.map((box) => box.right)) <= peekBox.x + peekBox.width, 'within the box')
          await peekOf(frame, 'namen')
          assert.deepEqual(await parts(treeOf('namen')), ['Anna', "'Ben'"], 'a list of names reads as a tree too')
          await peekOf(frame, 'gross')
          assert.ok((await parts(treeOf('gross'))).includes('liste'), 'a wide tree: in the box too')
          await page.mouse.move(0, 0)
          await peek.waitFor({ state: 'detached', timeout: 5000 })
          // The switch.
          await frame.getByRole('button', { name: 'Optionen' }).click()
          await toggle.click()
          await page.keyboard.press('Escape')
          await peekOf(frame, 'baum')
          assert.equal(await treeOf('baum').count(), 0, 'switched off: no tree')
          await page.mouse.move(0, 0)
          await peek.waitFor({ state: 'detached', timeout: 5000 })
          await frame.getByRole('button', { name: 'Optionen' }).click()
          if (!(await toggle.isVisible())) await frame.getByRole('button', { name: 'Optionen' }).click()
          await toggle.click()
          await page.keyboard.press('Escape')
          await peekOf(frame, 'baum')
          await treeOf('baum').waitFor({ timeout: 5000 })
          await page.mouse.move(0, 0)
        }
        // The REPL: a «Baum» button for a value that reads as a tree.
        await frame.locator('.visualizer-exit').click()
        await page.evaluate((source) => window.send('run', source), 'def parse(text):\n    return ["+", 2, ["*", 3, 4]]\n')
        await frame.locator('.console').getByText('(Keine Ausgabe)').waitFor({ timeout: 60000 })
        await enterRepl(frame, 'parse("2 + 3 * 4")')
        await frame.locator('.repl-value').getByText("['+', 2, ['*', 3, 4]]").waitFor({ timeout: 30000 })
        const button = frame.getByRole('button', { name: 'Baum: parse("2 + 3 * 4")' })
        if (!query) {
          assert.equal(await button.count(), 0, 'no «Baum» in the REPL')
        } else {
          assert.equal(await button.getAttribute('aria-pressed'), 'false', 'closed at first')
          await button.click()
          assert.deepEqual(await parts(frame.locator('.repl-tree .value-tree')), ['+', '2', '*', '3', '4'], 'the REPL value as a tree')
          await button.click()
          assert.equal(await frame.locator('.repl-tree').count(), 0, 'closed again')
          await enterRepl(frame, '[1, 2]')
          await frame.locator('.repl-value').getByText('[1, 2]', { exact: true }).waitFor({ timeout: 30000 })
          assert.equal(await frame.getByRole('button', { name: 'Baum: [1, 2]' }).count(), 0, 'no «Baum» for a list that is no tree')
        }
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
  })
  // The layout of trees as they come from a parser, and of uneven ones: no
  // two nodes overlap, siblings in order from left to right, each parent
  // above its children and centred over them (over the span from its first
  // child's left edge to its last child's right edge, as d3-flextree does).
  const treeProblems = (tree) => tree.evaluate((element) => {
    const boxes = new Map([...element.querySelectorAll('[data-tree-key]')].map((node) => [node.dataset.treeKey, node.getBoundingClientRect()]))
    const problems = []
    const entries = [...boxes]
    for (const [index, [keyA, a]] of entries.entries()) for (const [keyB, b] of entries.slice(index + 1)) if (!(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top)) problems.push(`${keyA} overlaps ${keyB}`)
    for (const [key, box] of boxes) {
      const children = []
      for (let index = 0; boxes.has(key === '' ? String(index) : `${key}.${index}`); index++) children.push(boxes.get(key === '' ? String(index) : `${key}.${index}`))
      if (children.length === 0) continue
      for (const [index, child] of children.entries()) {
        if (child.top <= box.bottom) problems.push(`child ${index} of "${key}" not below it`)
        if (index > 0 && child.left < children[index - 1].right) problems.push(`child ${index} of "${key}" not right of its sibling`)
      }
      const middle = (children[0].left + children.at(-1).right) / 2
      if (Math.abs((box.left + box.right) / 2 - middle) > 1) problems.push(`"${key}" not centred over its children`)
    }
    return problems
  })
  const layoutTrees = [
    ['breit', "['f', ['g', 'erstes', 'zweites'], ['h', 'drittes', 'viertes'], ['k', 'fünftes']]"],
    ['2 + 3 * 4', "['+', 2, ['*', 3, 4]]"],
    ['(2 + 3) * 4', "['*', ['+', 2, 3], 4]"],
    ['-(1 + 2)', "['-', ['+', 1, 2]]"],
    ['x + 1', "['+', ['var', 'x'], 1]"],
    ['f(1, 2)', "['f', 1, 2]"],
    ['uneven, both sides', "['+', ['*', 2, ['-', 7, 3]], ['/', ['+', 1, 2], 3]]"],
    ['uneven, to the left', "['+', ['+', ['+', 1, 2], 3], ['f', ['var', 'x']]]"],
  ]
  await testCase('listtree-layout', async () => {
    {
      const page = await openEmbed({}, '?features=run,repl,visualize,listtree')
      const frame = page.frameLocator('#embed')
      try {
        await page.evaluate((source) => window.send('run', source), 'pass\n')
        await frame.locator('.console').getByText('(Keine Ausgabe)').waitFor({ timeout: 60000 })
        for (const [name, value] of layoutTrees) {
          await enterRepl(frame, value)
          await frame.getByRole('button', { name: `Baum: ${value}` }).click()
          const tree = frame.locator('.repl-tree .value-tree').last()
          assert.deepEqual(await treeProblems(tree), [], `the layout of ${name}`)
        }
        console.log('listtree: the layout: ok')
      } catch (error) {
        failed += 1
        console.error(`listtree: the layout: ${error.message}`)
      }
      await page.close()
    }
  })
  await testCase('listtree-narrow', async () => {
    // Narrow (420px): a tree wider than the console or the dialog starts with
    // its root in the middle, hints where more is hidden, and the keyboard
    // scrolls it (Home, End, arrows), the hints following.
    {
      const page = await openEmbed({}, '?features=run,repl,visualize,listtree', 420)
      const frame = page.frameLocator('#embed')
      const breit = layoutTrees[0][1]
      const checkNarrow = async (where, scroll) => {
        const state = () => scroll.evaluate((view) => {
          const root = view.querySelector('[data-tree-key=""]').getBoundingClientRect()
          const box = view.getBoundingClientRect()
          const hints = [...view.parentElement.querySelectorAll('.value-tree-hint')].map((hint) => hint.classList.contains('value-tree-hint--left') ? 'left' : 'right')
          return { offCentre: Math.abs((root.left + root.right) / 2 - (box.left + box.width / 2)), wider: view.scrollWidth > view.clientWidth, scrollLeft: view.scrollLeft, hints, focusable: view.tabIndex === 0 }
        })
        const first = await state()
        assert.ok(first.wider, `${where}: wider than its place`)
        assert.ok(first.offCentre <= 2, `${where}: the root in the middle (${first.offCentre}px off)`)
        assert.deepEqual(first.hints, ['left', 'right'], `${where}: a hint at both edges`)
        assert.ok(first.focusable, `${where}: takes the focus`)
        // A hint isn't a node: no border, over the tree's whole height, in a
        // colour of none of the nodes.
        const look = await scroll.evaluate((view) => {
          const box = view.getBoundingClientRect()
          const nodeColours = new Set([...view.querySelectorAll('[data-tree-key]')].map((node) => getComputedStyle(node).color))
          return [...view.parentElement.querySelectorAll('.value-tree-hint')].map((hint) => {
            const style = getComputedStyle(hint)
            const rect = hint.getBoundingClientRect()
            return { border: style.borderTopStyle, fullHeight: Math.abs(rect.top - box.top) <= 1 && Math.abs(rect.bottom - box.bottom) <= 1, ownColour: !nodeColours.has(style.color) }
          })
        })
        assert.deepEqual(look, [{ border: 'none', fullHeight: true, ownColour: true }, { border: 'none', fullHeight: true, ownColour: true }], `${where}: the hints don't look like nodes`)
        await scroll.focus()
        await scroll.press('Home')
        await frame.locator('.value-tree-hint--left').waitFor({ state: 'detached', timeout: 5000 })
        assert.deepEqual((await state()).hints, ['right'], `${where}: at the left end, the right hint only`)
        await scroll.press('ArrowRight')
        assert.ok((await state()).scrollLeft > 0, `${where}: → scrolls`)
        await scroll.press('End')
        await frame.locator('.value-tree-hint--right').waitFor({ state: 'detached', timeout: 5000 })
        assert.deepEqual((await state()).hints, ['left'], `${where}: at the right end, the left hint only`)
      }
      try {
        await page.evaluate((source) => window.send('run', source), `breit = ${breit}\n`)
        await frame.locator('.console').getByText('(Keine Ausgabe)').waitFor({ timeout: 60000 })
        await enterRepl(frame, 'breit')
        await frame.getByRole('button', { name: 'Baum: breit' }).click()
        await checkNarrow('the console', frame.locator('.repl-tree .value-tree-scroll'))
        await page.evaluate((source) => window.send('visualize', source), `breit = ${breit}\n`)
        await frame.locator('.visualizer-step-count').waitFor({ timeout: 60000 })
        await measured(frame)
        await frame.locator('.visualizer-controls button').nth(3).click()
        await checkNarrow('the box', (await peekOf(frame, 'breit')).locator('.value-tree-scroll'))
        console.log('listtree: narrow: ok')
      } catch (error) {
        failed += 1
        console.error(`listtree: narrow: ${error.message}`)
      }
      await page.close()
    }
  })
  await testCase('listtree-call-boxes', async () => {
    // Lists as trees in call boxes (P56): in «Kasten» and «Baum», a box's row
    // is one line - a list that reads as a tree is dotted and opens its tree
    // over the code on hover or focus, like the footer's entries. The arrow
    // from the name in the code still ends at the line; opening the tree
    // changes no height; a list that isn't a tree has no hint.
    for (const mode of ['box', 'tree']) {
      const label = `listtree: trees in call boxes, ${mode === 'box' ? 'Kasten' : 'Baum'}`
      const page = await openEmbed({}, `?features=run,repl,visualize,listtree,tree&visualizer=${mode}`)
      const frame = page.frameLocator('#embed')
      try {
        const program = `def ist_ausgewertet(baum):\n    return isinstance(baum, int)\n\ndef auswerten(baum):\n    if ist_ausgewertet(baum):\n        return baum\n    op = baum[0]\n    links = auswerten(baum[1])\n    rechts = auswerten(baum[2])\n    if op == '+':\n        return links + rechts\n    return links * rechts\n\ndef summe(zahlen):\n    ergebnis = zahlen[0] + zahlen[1] + zahlen[2]\n    return ergebnis\n\nauswerten(['+', 2, ['*', 3, 4]])\nsumme([1, 2, 3])\n`
        await page.evaluate((source) => window.send('visualize', source), program)
        await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
        await measured(frame)
        // The deepest call of auswerten: the most boxes.
        const next = frame.locator('.visualizer-controls button').nth(2)
        const boxes = () => frame.locator('.frame-box[data-frame-id]').count()
        let deepest = { boxes: 0, step: 0 }
        for (let step = 1; await next.isEnabled() && step < 200; step++) {
          await next.click()
          const count = await boxes()
          if (count > deepest.boxes) deepest = { boxes: count, step }
        }
        await frame.locator('.visualizer-controls button').nth(0).click()
        for (let step = 0; step < deepest.step; step++) await next.click()
        const rows = await frame.locator('.visualizer-canvas').evaluate(async (canvas) => {
          await Promise.all(canvas.ownerDocument.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => {})))
          return [...canvas.querySelectorAll('.frame-vars')].map((row) => ({ height: row.getBoundingClientRect().height, trees: row.querySelectorAll('.value-tree').length }))
        })
        const lineHeight = Math.min(...rows.map((row) => row.height))
        assert.ok(rows.length >= 3 && rows.every((row) => row.trees === 0 && row.height <= lineHeight + 1), `every row one line: ${JSON.stringify(rows)}`)
        const triggers = frame.locator('.visualizer-canvas .locals-value--tree')
        // The inner box's row comes first: it is inside the outer box's code.
        assert.deepEqual(await triggers.allInnerTexts(), ["['*', 3, 4]", "['+', 2, ['*', 3, 4]]"], 'the lists that read as a tree, dotted')
        const reported = await page.evaluate(() => window.reported.height)
        for (const [index, parts] of [[0, ['*', '3', '4']], [1, ['+', '2', '*', '3', '4']]]) {
          await page.mouse.move(0, 0)
          await frame.locator('.visualizer-tree-peek').waitFor({ state: 'detached', timeout: 5000 })
          await triggers.nth(index).hover()
          const peek = frame.locator('.visualizer-tree-peek')
          await peek.locator('.value-tree').waitFor({ timeout: 3000 })
          assert.deepEqual(await peek.locator('.value-tree-node, .value-tree-leaf').allInnerTexts(), parts, `the tree of box ${index + 1}`)
          const inside = await peek.evaluate((element) => { const box = element.getBoundingClientRect(); const bounds = element.closest('.visualizer-frame').getBoundingClientRect(); return box.left >= bounds.left - 1 && box.right <= bounds.right + 1 && box.top >= bounds.top - 1 && box.bottom <= bounds.bottom + 1 })
          assert.ok(inside, 'inside the visualizer')
          // Only the tree: the line below already gives name, length and text.
          assert.equal(await peek.locator('.locals-name, .locals-value-length, .visualizer-globals-value-text').count(), 0, 'only the tree in the box')
          assert.equal(await triggers.nth(index).getAttribute('title'), null, 'no tooltip')
          const description = await triggers.nth(index).evaluate((element) => element.getAttribute('aria-describedby').split(' ').map((id) => element.ownerDocument.getElementById(id)?.textContent ?? '').join(' '))
          assert.ok(description.startsWith('Baum zeigen'), `the label for screen readers: ${description}`)
        }
        await page.waitForTimeout(300)
        assert.equal(await page.evaluate(() => window.reported.height), reported, 'the open tree changes no height')
        // The keyboard: focus opens it.
        await page.mouse.move(0, 0)
        await frame.locator('.visualizer-tree-peek').waitFor({ state: 'detached', timeout: 5000 })
        await triggers.nth(1).focus()
        await frame.locator('.visualizer-tree-peek').waitFor({ timeout: 3000 })
        await triggers.nth(1).blur()
        // The arrow from baum in ist_ausgewertet's call ends at a row's line.
        const ends = await frame.locator('.visualizer-canvas').evaluate((canvas) => [...canvas.querySelectorAll('.visualizer-connectors > path')].flatMap((arrow) => [0, arrow.getTotalLength()].map((at) => arrow.getPointAtLength(at))).map((point) => ({ x: point.x, y: point.y })))
        const lines = await frame.locator('.visualizer-canvas').evaluate((canvas) => { const origin = canvas.getBoundingClientRect(); return [...canvas.querySelectorAll('.frame-vars .locals-value')].map((value) => { const box = value.getBoundingClientRect(); return { left: box.left - origin.left, right: box.right - origin.left, top: box.top - origin.top, bottom: box.bottom - origin.top } }) })
        if (ends.length > 0) assert.ok(ends.some((point) => lines.some((line) => point.x >= line.left - 2 && point.x <= line.right + 2 && point.y >= line.top - 2 && point.y <= line.bottom + 2)), `an arrow ends at a row's line: ${JSON.stringify({ ends, lines })}`)
        // summe([1, 2, 3]) (a box: it has a local variable): a list, but not a
        // tree - its line, no hint.
        const zahlen = frame.locator('.frame-box .locals-row[data-name="zahlen"] .locals-value')
        while (await next.isEnabled() && (await zahlen.count() === 0 || await zahlen.innerText() === '\u2026')) await next.click()
        assert.equal(await frame.locator('.locals-row[data-name="zahlen"] .locals-value').innerText(), '[1, 2, 3]', 'the list [1, 2, 3]')
        assert.equal(await frame.locator('.locals-row[data-name="zahlen"] .locals-value--tree').count(), 0, 'no hint on [1, 2, 3]')
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
  })
  await testCase('boxes-fly-in', async () => {
    // A call box flies in from its function's entry in the footer (P57): its
    // first frame is centred on that entry, also for a box inside a box that
    // flew in itself (custom properties are inherited: such a box used to
    // start from its caller's offset), at two widths. While the view scrolls
    // after the step, the box stays on the line from the entry to where it is
    // now (the scroll used to drag its path along). With reduced motion
    // nothing moves: the box only fades in, the view doesn't glide, and the
    // parameters' arrows still come.
    {
      const evaluator = `from parser import ist_liste\n\ndef ist_ausgewertet(baum):\n    if ist_liste(baum):\n        return False\n    else:\n        return True\n\ndef operator_anwenden(op, x, y):\n    if op == "+":\n        return x + y\n    if op == "*":\n        return x * y\n\ndef auswerten(baum):\n    if ist_ausgewertet(baum):\n        return baum\n    return operator_anwenden(baum[0], auswerten(baum[1]), auswerten(baum[2]))\n\nauswerten(['+', 2, ['*', 3, 4]])\n`
      const files = [{ path: 'main.py', source: evaluator }, { path: 'parser.py', source: 'def ist_liste(x):\n    return isinstance(x, list)\n' }]
      for (const [width, cap, reduced] of [[760, 700, false], [480, 500, false], [760, 700, true]]) {
        const label = `call boxes fly in from the footer, ${width}px${reduced ? ', reduced motion' : ''}`
        const page = await openEmbed({}, `?features=visualize,listtree,tree&visualizer=box&cap=${cap}`, width)
        if (reduced) await page.emulateMedia({ reducedMotion: 'reduce' })
        const frame = page.frameLocator('#embed')
        try {
          await page.evaluate((files) => document.querySelector('#embed').contentWindow.postMessage({ type: 'glpython:visualize', version: 4, source: files[0].source, files, mainFile: 'main.py', mode: 'eval' }, location.origin), files)
          await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
          await measured(frame)
          const child = page.frames()[1]
          const next = frame.locator('.visualizer-controls button').nth(2)
          const flights = []
          for (let step = 1; await next.isEnabled() && step < 200; step++) {
            // Follow the box that opens with this step, frame by frame (after
            // each frame's animation callbacks: as drawn): where it is, where it
            // would be without its transform, and the entry of its function in
            // the footer, all in the frame's coordinates.
            await child.evaluate(() => {
              for (const box of document.querySelectorAll('.frame-box[data-frame-id]')) box.dataset.seen = ''
              window.flyIn = null
              const view = document.querySelector('.visualizer-view')
              let frames = 0
              const look = () => {
                const box = document.querySelector('.frame-box[data-frame-id]:not([data-seen])')
                if (!box) { if (++frames < 60) requestAnimationFrame(look); return }
                const bounds = () => document.querySelector('.visualizer-frame').getBoundingClientRect()
                const centre = (rect, f) => [rect.left - f.left + rect.width / 2, rect.top - f.top + rect.height / 2]
                const name = /def (\w+)\(/.exec(box.textContent)?.[1]
                const entry = document.querySelector(`.visualizer-globals .locals-row[data-name="${name}"] .locals-value`)
                const origin = centre(entry.getBoundingClientRect(), bounds())
                const flyIn = window.flyIn = { name, origin, start: centre(box.getBoundingClientRect(), bounds()), offLine: 0, scrolled: 0, moved: false, opacity: Number(getComputedStyle(box).opacity), scroll: [view.scrollLeft, view.scrollTop], positions: [`${view.scrollLeft},${view.scrollTop}`], arrows: 0, frames: [] }
                const begun = performance.now()
                const track = () => {
                  const f = bounds()
                  const at = centre(box.getBoundingClientRect(), f)
                  const matrix = new DOMMatrix(getComputedStyle(box).transform)
                  if (Math.abs(matrix.e) > 0.5 || Math.abs(matrix.f) > 0.5 || Math.abs(matrix.a - 1) > 0.01) flyIn.moved = true
                  const rest = [at[0] - matrix.e, at[1] - matrix.f]
                  const a = [at[0] - origin[0], at[1] - origin[1]]
                  const b = [rest[0] - origin[0], rest[1] - origin[1]]
                  const length = Math.hypot(b[0], b[1])
                  flyIn.frames.push([Math.round(performance.now() - begun), ...at.map(Math.round), ...rest.map(Math.round), view.scrollLeft, view.scrollTop, ...centre(entry.getBoundingClientRect(), f).map(Math.round), Math.round(f.height), box.style.getPropertyValue('--grow-dx'), box.style.getPropertyValue('--grow-dy')].join(' '))
                  if (length > 1) flyIn.offLine = Math.max(flyIn.offLine, Math.abs(a[0] * b[1] - a[1] * b[0]) / length)
                  const position = `${view.scrollLeft},${view.scrollTop}`
                  if (flyIn.positions.at(-1) !== position) flyIn.positions.push(position)
                  flyIn.scrolled = Math.max(flyIn.scrolled, Math.abs(view.scrollLeft - flyIn.scroll[0]) + Math.abs(view.scrollTop - flyIn.scroll[1]))
                  if (performance.now() - begun < 450) requestAnimationFrame(() => setTimeout(track))
                  else flyIn.arrows = document.querySelectorAll('svg.visualizer-connectors > path').length
                }
                requestAnimationFrame(() => setTimeout(track))
              }
              requestAnimationFrame(look)
            })
            await next.click()
            await page.waitForTimeout(650)
            const flyIn = await child.evaluate(() => window.flyIn)
            if (flyIn) flights.push({ step, ...flyIn })
          }
          assert.ok(flights.length >= 10, `the boxes that open: ${flights.length}`)
          const at = (flight) => `step ${flight.step}, ${flight.name}`
          if (reduced) {
            for (const flight of flights) {
              assert.ok(!flight.moved, `${at(flight)}: no movement`)
              assert.ok(flight.opacity < 1, `${at(flight)}: it fades in (opacity ${flight.opacity})`)
              assert.ok(flight.positions.length <= 2, `${at(flight)}: the view jumps to its place, doesn't glide: ${flight.positions.join(' → ')}`)
              assert.ok(flight.arrows > 0, `${at(flight)}: the parameters' arrows`)
            }
          } else {
            for (const flight of flights) {
              assert.ok(Math.hypot(flight.start[0] - flight.origin[0], flight.start[1] - flight.origin[1]) <= 2, `${at(flight)}: starts at its entry in the footer: ${flight.start} vs ${flight.origin}`)
              assert.ok(flight.offLine <= 3, `${at(flight)}: stays on its line while the view scrolls (${Math.round(flight.offLine)}px off; t at rest scroll entry height dx dy: ${flight.frames.join(' | ')})`)
              assert.ok(flight.arrows > 0, `${at(flight)}: the parameters' arrows`)
            }
            if (width === 480) assert.ok(flights.some((flight) => flight.scrolled > 100), 'the view scrolls during a fly-in')
          }
          console.log(`${label}: ok`)
        } catch (error) {
          failed += 1
          console.error(`${label}: ${error.message}`)
        }
        await page.close()
      }
    }
  })
  await testCase('embed-heights', async () => {
    // The embed's own heights (P58; --embed-* in src/embed/style.css): a
    // visualization-only embed reports 160px until its program arrives; the
    // console is as tall as its output up to 480px, then it scrolls; in an
    // iframe shorter than a visualization the editor panel gives way down to
    // 140px.
    {
      const label = 'the embed\'s own heights: loading state, console, editor panel'
      const page = await newPage({ viewport: { width: 800, height: 950 } })
      try {
        await page.route((url) => url.pathname === '/check-console.html', (route) => route.fulfill({ contentType: 'text/html', body: harness.replace('&mode=eval', '&mode=visual') }))
        await page.goto(`${origin}/check-console.html`)
        await page.waitForFunction(() => window.ready && window.reported, null, { timeout: 120000 })
        assert.equal(await page.evaluate(() => window.reported.height), 160, 'a visualization-only embed before its program')
        await page.close()
        const run = await openEmbed({}, '')
        const frame = run.frameLocator('#embed')
        await run.evaluate(() => window.send('run', 'for i in range(100):\n    print(i)'))
        await frame.locator('.console').filter({ hasText: '99' }).waitFor({ timeout: 60000 })
        const console_ = await frame.locator('.console').evaluate((element) => ({ height: element.getBoundingClientRect().height, scrolls: element.scrollHeight > element.clientHeight }))
        assert.ok(Math.abs(console_.height - 480) <= 1 && console_.scrolls, `the console after 100 lines: ${JSON.stringify(console_)}`)
        await run.close()
        const short = await openEmbed({}, '?features=run,repl,visualize&cap=250')
        await short.evaluate(() => window.send('visualize', Array.from({ length: 40 }, (_, i) => `x${i} = ${i}`).join('\n')))
        await short.frameLocator('#embed').locator('.visualizer-step-count').waitFor({ timeout: 60000 })
        await measured(short.frameLocator('#embed'))
        const panel = await short.frameLocator('#embed').locator('.editor-panel').evaluate((element) => element.getBoundingClientRect().height)
        assert.ok(Math.abs(panel - 140) <= 1, `the editor panel in a 250px iframe: ${panel}`)
        await short.close()
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
    }
  })
  await testCase('globals-footer', async () => {
    // The global variables (P53): in a footer below the code that doesn't
    // scroll with it; the arrow from a call to a global function ends at its
    // entry there, also with the current line at the bottom of a long
    // program; hovering opens the definition, highlighted, inside the
    // visualizer. The current call's box, taller than the view, keeps its
    // variable row in sight above the footer. No footer without globals.
    {
      const label = 'global variables in the footer'
      const page = await openEmbed({}, '?visualizer=box&cap=600')
      const frame = page.frameLocator('#embed')
      try {
        const body = Array.from({ length: 30 }, (_, index) => `    s = s + ${index}`).join('\n')
        await page.evaluate((source) => window.send('visualize', source), `def lang(n):\n    s = n\n${body}\n    return s\n\n${'\n'.repeat(20)}x = lang(1)\n`)
        await frame.locator('.visualizer-step-count').waitFor({ timeout: 60000 })
        await measured(frame)
        const next = frame.locator('.visualizer-controls button').nth(2)
        const geometry = () => frame.locator('.visualizer-frame').evaluate(async (box) => {
          await Promise.all(box.ownerDocument.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => {})))
          const rect = (element) => element?.getBoundingClientRect().toJSON() ?? null
          const frameRect = box.getBoundingClientRect()
          const ends = [...box.querySelectorAll('.visualizer-connectors--frame > path')].flatMap((arrow) => [0, arrow.getTotalLength()].map((at) => { const point = arrow.getPointAtLength(at); return { x: point.x + frameRect.left, y: point.y + frameRect.top } }))
          return { frame: rect(box), view: rect(box.querySelector('.visualizer-view')), footer: rect(box.querySelector('.visualizer-globals')), entry: rect(box.querySelector('.visualizer-globals-list > .locals-row[data-name="lang"]')), arrowEnds: ends, sticky: rect(box.querySelector('.frame-box--current > .frame-vars')) }
        })
        // Until the call of lang is about to be looked up: its arrow.
        let state = await geometry()
        const atEntry = ({ arrowEnds, entry }) => arrowEnds.some((point) => point.y >= entry.top - 1 && point.y <= entry.bottom + 1 && point.x >= entry.left - 1 && point.x <= entry.right + 1)
        for (let steps = 0; !(state.entry && atEntry(state)) && steps < 5; steps++) { await next.click(); state = await geometry() }
        assert.ok(state.footer && state.footer.top >= state.view.bottom - 1 && state.footer.bottom <= state.frame.bottom + 1, 'the footer below the code, in the visualizer')
        assert.ok(atEntry(state), `an arrow from the entry of lang: ${JSON.stringify(state)}`)
        // The box of lang, taller than the view: its variables at the bottom.
        for (let steps = 0; !state.sticky && steps < 5; steps++) { await next.click(); state = await geometry() }
        assert.ok(state.sticky && state.sticky.bottom <= state.footer.top + 1 && state.sticky.bottom >= state.view.bottom - 2, `the current box's variables above the footer: ${JSON.stringify(state)}`)
        const peek = await peekOf(frame, 'lang')
        assert.match(await peek.innerText(), /^def lang\(n\):\n {4}s = n\n/, 'the definition')
        assert.ok(await peek.locator('.py-tok-keyword').count() >= 2, 'highlighted')
        const peekBox = await peek.boundingBox()
        const frameBox = await frame.locator('.visualizer-frame').boundingBox()
        assert.ok(peekBox.y >= frameBox.y - 1 && peekBox.x >= frameBox.x - 1 && peekBox.x + peekBox.width <= frameBox.x + frameBox.width + 1 && peekBox.height <= frameBox.height * 2 / 3 + 1, 'inside the visualizer, at most two thirds of its height')
        assert.ok(await peek.evaluate((element) => element.scrollHeight > element.clientHeight), 'a long definition scrolls')
        await page.mouse.move(0, 0)
        await peek.waitFor({ state: 'detached', timeout: 5000 })
        await page.evaluate((source) => window.send('visualize', source), 'print(1 + 2)\n')
        await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
        await measured(frame)
        assert.equal(await frame.locator('.visualizer-globals').count(), 0, 'no footer without globals')
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
  })
  await testCase('steady-height', async () => {
    // A steady height while stepping, in both modes: a recursion taller than
    // the cap (the embed at most 720px: its code scrolls) and a loop that
    // prints. The current line is always in the visualizer's view.
    for (const [label, mode, source] of [
      ['steady height: a recursion, Kasten', 'box', 'def fakultaet(n):\n    if n == 0:\n        return 1\n    return n * fakultaet(n - 1)\n\nprint(fakultaet(4))\n'],
      ['steady height: a recursion, Ersetzung', 'substitution', 'def fakultaet(n):\n    if n == 0:\n        return 1\n    return n * fakultaet(n - 1)\n\nprint(fakultaet(4))\n'],
      ['steady height: a loop that prints', 'substitution', 'for i in range(6):\n    print("Zeile", i)\n'],
    ]) {
      const page = await openEmbed({}, `?visualizer=${mode}&cap=720`)
      const frame = page.frameLocator('#embed')
      try {
        await page.evaluate((program) => window.send('visualize', program), source)
        await frame.locator('.visualizer-step-count').waitFor({ timeout: 60000 })
        await measured(frame)
        // Once the step's animations are over (a call box flies in from its
        // function's entry in the footer, below the code).
        const state = () => frame.locator('.embed-app').evaluate(async (app) => {
          await Promise.all(app.ownerDocument.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => {})))
          const view = app.querySelector('.visualizer-view')
          const line = view.querySelector('.visual-current-line')
          const box = view.getBoundingClientRect()
          const lineBox = line?.getBoundingClientRect()
          return { height: Math.round(app.getBoundingClientRect().height), view: Math.round(box.height), lineInView: !lineBox || (lineBox.top >= box.top - 1 && lineBox.bottom <= box.bottom + 1) }
        })
        const states = [await state()]
        const next = frame.locator('.visualizer-controls button').nth(2)
        while (await next.isEnabled()) {
          await next.click()
          await new Promise((resolve) => setTimeout(resolve, 50))
          states.push(await state())
        }
        assert.ok(states.length > 10, 'some steps')
        assert.deepEqual([...new Set(states.map((step) => step.height))], [states[0].height], 'one height for every step')
        assert.ok(Math.max(...states.map((step) => step.height)) <= 720, `the embed at most as tall as its iframe may be (${Math.max(...states.map((step) => step.height))}px)`)
        assert.deepEqual(states.map((step, index) => step.lineInView ? null : index).filter((index) => index !== null), [], 'the current line in view')
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
  })
  await testCase('embed-height-cap', async () => {
    // The embed's height (P53b): it reports the height its content needs, also
    // while its iframe is smaller (the LiaScript macro caps it at 80% of the
    // course's visible height). Then the visualizer's code scrolls inside,
    // between the step bar and the footer, both in view, and the embed's own
    // page doesn't scroll; a larger cap lets it grow again. A short program
    // scrolls nothing; a long output scrolls the console.
    {
      const label = 'the embed\'s height'
      const page = await openEmbed({}, '?visualizer=box&cap=500')
      const frame = page.frameLocator('#embed')
      try {
        const recursion = 'def fakultaet(n):\n    if n == 0:\n        return 1\n    return n * fakultaet(n - 1)\n\nprint(fakultaet(5))\n'
        await page.evaluate((program) => window.send('visualize', program), recursion)
        await frame.locator('.visualizer-step-count').waitFor({ timeout: 60000 })
        await measured(frame)
        const last = frame.locator('.visualizer-controls button').nth(3)
        await last.click()
        const layout = async () => ({
          iframe: await page.locator('#embed').evaluate((iframe) => iframe.getBoundingClientRect().height),
          reported: await page.evaluate(() => window.reported),
          ...(await frame.locator('.embed-app').evaluate(async (app) => {
            await Promise.all(app.ownerDocument.getAnimations().filter((animation) => animation.effect?.getTiming().iterations !== Infinity).map((animation) => animation.finished.catch(() => {})))
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
            const rect = (selector) => app.querySelector(selector)?.getBoundingClientRect().toJSON() ?? null
            const view = app.querySelector('.visualizer-view')
            const console = app.querySelector('.console')
            return { inner: innerHeight, pageScrolls: document.scrollingElement.scrollHeight > innerHeight + 1, bar: rect('.visualizer-bar'), footer: rect('.visualizer-globals'), view: view && { client: view.clientHeight, scroll: view.scrollHeight }, console: { client: console.clientHeight, scroll: console.scrollHeight } }
          })),
        })
        const settled = async (check) => {
          let state
          for (let tries = 0; tries < 20; tries++) {
            state = await layout()
            if (check(state)) return state
            await new Promise((resolve) => setTimeout(resolve, 100))
          }
          return state
        }
        let state = await settled((s) => s.iframe === 500)
        assert.equal(state.iframe, 500, `the iframe at the cap: ${JSON.stringify(state)}`)
        assert.ok(state.reported.visualizing === true && state.reported.height > 700, `the content's own height reported: ${JSON.stringify(state.reported)}`)
        assert.ok(state.view.scroll > state.view.client, 'the code scrolls')
        assert.ok(state.bar.top >= 0 && state.footer.bottom <= state.inner + 1 && !state.pageScrolls, `step bar and footer in view, the page doesn't scroll: ${JSON.stringify(state)}`)
        const current = await frame.locator('.visualizer-view').evaluate((view) => { const line = view.querySelector('.visual-current-line')?.getBoundingClientRect(); const box = view.getBoundingClientRect(); return !line || (line.top >= box.top - 1 && line.bottom <= box.bottom + 1) })
        assert.ok(current, 'the current line in view')
        const natural = state.reported.height
        await page.evaluate(() => window.setCap(3000))
        state = await settled((s) => s.iframe === natural)
        assert.ok(state.iframe === natural && state.reported.height === natural && state.view.scroll <= state.view.client + 1, `a larger cap: the whole content (${JSON.stringify(state)})`)
        await page.evaluate(() => window.setCap(400))
        state = await settled((s) => s.iframe === 400)
        assert.ok(state.iframe === 400 && state.reported.height === natural, `a smaller cap again: ${JSON.stringify(state)}`)
        await page.evaluate(() => window.setCap(900))
        await page.evaluate((program) => window.send('visualize', program), 'x = 1 + 2\nprint(x)\n')
        await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
        await measured(frame)
        state = await settled((s) => s.reported.height < 500 && s.iframe === s.reported.height)
        assert.ok(state.iframe === state.reported.height && state.view.scroll <= state.view.client + 1 && !state.pageScrolls, `a short program: as tall as it needs (${JSON.stringify(state)})`)
        await page.evaluate(() => window.setCap(400))
        await page.evaluate((program) => window.send('run', program), 'for i in range(60):\n    print(i)\n')
        await frame.locator('.console', { hasText: '59' }).waitFor({ timeout: 60000 })
        state = await settled((s) => s.reported.visualizing === false && s.reported.height > 400 && s.iframe === 400)
        assert.ok(state.iframe === 400 && state.reported.visualizing === false && state.console.scroll > state.console.client && !state.pageScrolls, `a long output scrolls the console: ${JSON.stringify(state)}`)
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
  })
  await testCase('trees-feature', async () => {
    // The trees (P34 A; P65: the option «Ausdrücke als Bäume auswerten», «Baum»
    // = «Ersetzung» with it): only with "tree" in features= - without it no
    // option, and a stored or preset «tree» shows «Ersetzung». With it, each example takes «Ersetzung»'s steps plus one to
    // open and one to close each tree; a reduction moves no node of the tree;
    // each tree is described by its text, step by step as the chain; the embed
    // keeps one height; and a call that stays a box says why, in «Ersetzung»
    // and in «Baum».
    {
      const page = await openEmbed({}, '?visualizer=tree')
      const frame = page.frameLocator('#embed')
      try {
        await page.evaluate((source) => window.send('visualize', source), 'x = 2 + 3 * 4\n')
        await measured(frame)
        assert.deepEqual(await frame.locator('.visualizer-mode button').allInnerTexts(), ['Kasten', 'Ersetzung'], 'the mode buttons')
        assert.equal(await frame.locator('.visualizer-mode button[aria-pressed="true"]').innerText(), 'Ersetzung', 'the mode shown')
        await frame.getByRole('button', { name: 'Optionen' }).click()
        assert.equal(await treesOption(frame).count(), 0, 'no trees option')
        assert.equal(await frame.locator('.value-tree-scroll').count(), 0, 'no tree')
        console.log('Baum: without "tree" no option, a preset «tree» shows «Ersetzung»: ok')
      } catch (error) {
        failed += 1
        console.error(`Baum: without "tree": ${error.message}`)
      }
      await page.close()
    }
  })
  await testCase('trees-baum', async () => {
    {
      const notenschnitt = 'def notenschnitt(noten):\n    summe = sum(noten)\n    anzahl = len(noten)\n    return summe / anzahl\n\nnotenschnitt([4, 5, 4.5])\n'
      const page = await openEmbed({}, '?features=visualize,tree')
      const frame = page.frameLocator('#embed')
      const stepCount = () => frame.locator('.visualizer-step-count').innerText()
      const mode = (name) => showView(frame, name)
      // A mode switch stays at the same point of the program, maybe already at
      // the last step.
      const lastStep = async () => {
        const button = frame.locator('.visualizer-controls button').nth(3)
        if (await button.isEnabled()) await button.click()
        return Number((await stepCount()).match(/von (\d+)/)[1])
      }
      // `pending`: calls about to start inside a tree, which have no step of
      // their own there (P69).
      for (const [label, source, ersetzung, trees, texts, pending] of [
        ['2 + 3 * 4', 'x = 2 + 3 * 4\n', 3, 1, ['2 + 3 * 4', '2 + 12', '14'], 0],
        ['(2 + 3) * 4', 'x = (2 + 3) * 4\n', 3, 1, ['(2 + 3) * 4', '5 * 4', '20'], 0],
        ['quadrat(2 + 1)', 'def quadrat(x):\n    return x * x\n\ny = quadrat(2 + 1)\n', 5, 1, ['quadrat(2 + 1)', 'quadrat(3)', '3 * 3', '9'], 0],
        ['notenschnitt([4, 5, 4.5])', notenschnitt, 13, 4, null, 1],
      ]) {
        try {
          await page.evaluate((program) => window.send('visualize', program), source)
          await frame.locator('.visualizer-step-count', { hasText: 'Vor der' }).waitFor({ timeout: 60000 })
          await measured(frame)
          await mode('Ersetzung')
          assert.equal(await lastStep(), ersetzung, 'the steps of «Ersetzung»')
          await mode('Baum')
          await measured(frame)
          assert.equal(await lastStep(), ersetzung + 2 * trees - pending, '«Ersetzung» plus open and close, without pending calls')
          await frame.locator('.visualizer-controls button').nth(0).click()
          const state = () => frame.locator('.embed-app').evaluate((app) => {
            const tree = app.querySelector('.visualizer-canvas > .frame-box > .frame-code .value-tree-scroll')
            return {
              height: Math.round(app.getBoundingClientRect().height),
              text: tree?.getAttribute('aria-label') ?? null,
              // Each node's centre (a value takes its subtree's place, whatever its width) and row.
              nodes: tree ? Object.fromEntries([...tree.querySelectorAll('[data-tree-key]')].map((node) => [node.dataset.treeKey, `${parseFloat(node.style.left) + parseFloat(node.style.width) / 2} ${node.style.top}`])) : null,
            }
          })
          const states = [await state()]
          const next = frame.locator('.visualizer-controls button').nth(2)
          while (await next.isEnabled()) {
            await next.click()
            states.push(await state())
          }
          assert.deepEqual([...new Set(states.map((step) => step.height))], [states[0].height], 'one height for every step')
          if (texts) assert.deepEqual(states.map((step) => step.text).filter((text, index, all) => text !== null && text !== all[index - 1]), texts, 'the tree described by its text, as the chain')
          // A reduction (no new node) leaves every node where it was.
          states.forEach((step, index) => {
            const before = states[index - 1]?.nodes
            if (!before || !step.nodes || !Object.keys(step.nodes).every((key) => key in before)) return
            for (const [key, place] of Object.entries(step.nodes)) assert.equal(place, before[key], `node ${key} moved at step ${index}`)
          })
          console.log(`Baum: ${label}: ok`)
        } catch (error) {
          failed += 1
          console.error(`Baum: ${label}: ${error.message}`)
        }
      }
      // P44: a call of the program's own labels its arguments' edges with the
      // parameters; a call that stays a box sits in its node's place. Every
      // step: one height, nothing overlapping, and positions that change only
      // where the box opens and closes.
      const callState = () => frame.locator('.embed-app').evaluate((app) => {
        const tree = app.querySelector('.visualizer-canvas > .frame-box > .frame-code .value-tree')
        if (!tree) return { height: Math.round(app.getBoundingClientRect().height), labels: null, nodes: null, overlap: null, box: null }
        const items = [...tree.querySelectorAll(':scope > [data-tree-key], :scope > .value-tree-edge-label')]
        const rects = items.map((item) => ({ name: item.dataset.treeKey ?? `label ${item.textContent}`, rect: (item.dataset.treeBoxKey ? item.firstElementChild ?? item : item).getBoundingClientRect() }))
        const overlap = rects.flatMap((a, i) => rects.slice(i + 1).filter((b) => a.rect.left < b.rect.right - 0.5 && b.rect.left < a.rect.right - 0.5 && a.rect.top < b.rect.bottom - 0.5 && b.rect.top < a.rect.bottom - 0.5).map((b) => `${a.name} / ${b.name}`))
        const box = tree.querySelector(':scope > [data-tree-box-key]')
        return {
          height: Math.round(app.getBoundingClientRect().height),
          labels: [...tree.querySelectorAll(':scope > .value-tree-edge-label')].map((label) => label.textContent),
          nodes: Object.fromEntries([...tree.querySelectorAll(':scope > [data-tree-key]')].map((node) => [node.dataset.treeKey, `${node.style.left} ${node.style.top}`])),
          overlap,
          box: box ? { top: box.style.top, besides: [...tree.querySelectorAll(':scope > [data-tree-key]:not([data-tree-box-key])')].filter((node) => node.style.top === box.style.top).map((node) => node.textContent) } : null,
        }
      })
      const allStates = async (program) => {
        await page.evaluate((source) => window.send('visualize', source), program)
        await frame.locator('.visualizer-step-count', { hasText: 'Vor der' }).waitFor({ timeout: 60000 })
        await measured(frame)
        await mode('Baum')
        await measured(frame)
        const first = frame.locator('.visualizer-controls button').nth(0)
        if (await first.isEnabled()) await first.click()
        const states = [await callState()]
        const next = frame.locator('.visualizer-controls button').nth(2)
        while (await next.isEnabled()) {
          await next.click()
          // After the step's animations (a box grows in, nodes glide).
          await new Promise((resolve) => setTimeout(resolve, 600))
          states.push(await callState())
        }
        return states
      }
      try {
        const states = await allStates('def summe(x, y):\n    return x + y\n\nsumme(2 + 2, 3 * 4)\nlen([1, 2]) + max(2, 5)\n')
        const labelled = states.map((state) => state.labels?.join(',') ?? null).filter((labels) => labels !== null).filter((labels, index, all) => labels !== all[index - 1])
        assert.deepEqual(labelled, ['x,y', '', ], 'x and y until the call is replaced, then none (nor for len and max)')
        assert.deepEqual(states.filter((state) => state.labels?.join(',') === 'x,y').length, 3, 'on the three steps before the call is replaced')
        assert.deepEqual(states.flatMap((state) => state.overlap ?? []), [], 'nothing overlaps')
        assert.deepEqual([...new Set(states.map((state) => state.height))], [states[0].height], 'one height')
        console.log('Baum: parameter names on the edges: ok')
      } catch (error) {
        failed += 1
        console.error(`Baum: parameter names on the edges: ${error.message}`)
      }
      try {
        const states = await allStates('def notenschnitt(noten):\n    summe = sum(noten)\n    anzahl = len(noten)\n    return summe / anzahl\n\nnotenschnitt([4, 5, 4.5]) + 1\n')
        const withBox = states.filter((state) => state.box)
        assert.ok(withBox.length > 10, `the box is open for ${withBox.length} steps`)
        assert.deepEqual([...new Set(withBox.map((state) => JSON.stringify(state.box)))], [JSON.stringify({ top: '2.8em', besides: ['1'] })], 'the box on the row below +, the leaf 1 beside it')
        assert.deepEqual([...new Set(withBox.map((state) => JSON.stringify(state.nodes)))].length, 1, 'nothing moves while the box is open')
        assert.deepEqual(states.flatMap((state) => state.overlap ?? []), [], 'nothing overlaps')
        assert.deepEqual([...new Set(states.map((state) => state.height))], [states[0].height], 'one height')
        console.log('Baum: the box in the call node\'s place: ok')
      } catch (error) {
        failed += 1
        console.error(`Baum: the box in the call node's place: ${error.message}`)
      }
      // The hint at a call that stays a box: in «Ersetzung», not with trees
      // (the box in the call's place says it).
      for (const name of ['Ersetzung', 'Baum']) {
        try {
          await mode(name)
          await measured(frame)
          await frame.locator('.visualizer-controls button').nth(0).click()
          const next = frame.locator('.visualizer-controls button').nth(2)
          for (let index = 0; index < 6; index++) await next.click()
          // Not a closing box's fading copy (.visualizer-closing-boxes).
          const hint = frame.locator('.visualizer-view > .visualizer-canvas > .frame-box .frame-hint[data-box-reason="locals"]')
          if (name === 'Ersetzung') {
            await hint.waitFor({ timeout: 5000 })
            assert.equal(await hint.innerText(), 'notenschnitt hat lokale Variablen – der Aufruf wird als Kasten gezeigt.')
          } else {
            await frame.locator('.visualizer-view > .visualizer-canvas [data-tree-box-key] .frame-box').first().waitFor({ timeout: 5000 })
            assert.equal(await frame.locator('.visualizer-view > .visualizer-canvas .frame-hint').count(), 0, 'no hint in «Baum»')
          }
          assert.equal(await frame.locator('.visualizer-mode button', { hasText: 'Ersetzung' }).getAttribute('aria-pressed'), 'true')
          console.log(`Baum: the hint at the box in «${name}»${name === 'Baum' ? ': none' : ''}: ok`)
        } catch (error) {
          failed += 1
          console.error(`Baum: the hint in «${name}»: ${error.message}`)
        }
      }
      await page.close()
    }
  })
  await testCase('p65-trees-presets', async () => {
    // P65: the presets and the stored choice. A preset sets the mode and the
    // option when the block loads (box and substitution: no trees; tree:
    // «Ersetzung» with trees); without one, the stored mode and option - a
    // «tree» stored before P65 reads as «Ersetzung» with trees. A click stores
    // the choice; a block without "tree" ignores a stored option and keeps it.
    {
      // The visualizer's keys (others, e.g. the animations' switch, aren't
      // this check's).
      const stored = (page) => page.evaluate(() => Object.fromEntries(Object.entries(localStorage).filter(([key]) => key === 'glpython-visualizer-mode' || key === 'glpython-visualizer-trees')))
      const reloadWith = async (page, storage) => {
        await page.evaluate((storage) => {
          localStorage.clear()
          for (const [key, value] of Object.entries(storage)) localStorage.setItem(key, value)
          window.ready = false
          const iframe = document.querySelector('#embed')
          iframe.contentWindow.location.reload()
        }, storage)
        await page.waitForFunction(() => window.ready, null, { timeout: 120000 })
      }
      const viewOf = async (page) => {
        const frame = page.frameLocator('#embed')
        await page.evaluate((source) => window.send('visualize', source), 'x = 2 + 3 * 4\n')
        await frame.locator('.visualizer-step-count', { hasText: 'Vor der' }).waitFor({ timeout: 60000 })
        await measured(frame)
        await frame.locator('.visualizer-controls button').nth(2).click()
        const mode = await frame.locator('.visualizer-mode button[aria-pressed="true"]').innerText()
        const tree = await frame.locator('.visualizer-canvas .value-tree-scroll').count() > 0
        await frame.getByRole('button', { name: 'Optionen' }).click()
        const option = await treesOption(frame).count() === 0 ? null : await treesOption(frame).getAttribute('aria-checked') === 'true'
        await frame.getByRole('button', { name: 'Optionen' }).press('Escape')
        return { mode, option, tree }
      }
      const cases = [
        ['preset box, trees stored on', '&visualizer=box', { 'glpython-visualizer-trees': 'true' }, { mode: 'Kasten', option: false, tree: false }],
        ['preset substitution, trees stored on', '&visualizer=substitution', { 'glpython-visualizer-trees': 'true' }, { mode: 'Ersetzung', option: false, tree: false }],
        ['preset tree, «Kasten» stored', '&visualizer=tree', { 'glpython-visualizer-mode': 'box', 'glpython-visualizer-trees': 'false' }, { mode: 'Ersetzung', option: true, tree: true }],
        ['no preset, nothing stored', '', {}, { mode: 'Ersetzung', option: false, tree: false }],
        ['no preset, «tree» stored before P65', '', { 'glpython-visualizer-mode': 'tree' }, { mode: 'Ersetzung', option: true, tree: true }],
        ['no preset, «Kasten» and trees stored', '', { 'glpython-visualizer-mode': 'box', 'glpython-visualizer-trees': 'true' }, { mode: 'Kasten', option: true, tree: true }],
      ]
      for (const [label, preset, storage, expected] of cases) {
        const page = await openEmbed({}, `?features=visualize,tree${preset}`)
        try {
          await reloadWith(page, storage)
          assert.deepEqual(await viewOf(page), expected)
          // The preset or the stored values themselves stay as they were.
          assert.deepEqual(await stored(page), storage, 'nothing written without a click')
          console.log(`P65 presets: ${label}: ok`)
        } catch (error) {
          failed += 1
          console.error(`P65 presets: ${label}: ${error.message}`)
        }
        await page.close()
      }
      {
        const page = await openEmbed({}, '?features=visualize,tree')
        const frame = page.frameLocator('#embed')
        try {
          await reloadWith(page, { 'glpython-visualizer-mode': 'tree' })
          await viewOf(page)
          // An old «tree»: a click on «Kasten» keeps the trees on.
          await showView(frame, 'Kasten mit Bäumen')
          assert.deepEqual(await stored(page), { 'glpython-visualizer-mode': 'box', 'glpython-visualizer-trees': 'true' }, 'a click stores the mode, the option kept')
          await reloadWith(page, { 'glpython-visualizer-mode': 'box', 'glpython-visualizer-trees': 'true' })
          assert.deepEqual(await viewOf(page), { mode: 'Kasten', option: true, tree: true }, 'remembered')
          console.log('P65 presets: a click stores, a reload shows it: ok')
        } catch (error) {
          failed += 1
          console.error(`P65 presets: a click stores: ${error.message}`)
        }
        await page.close()
      }
      {
        const page = await openEmbed({}, '?features=visualize')
        try {
          await reloadWith(page, { 'glpython-visualizer-mode': 'tree', 'glpython-visualizer-trees': 'true' })
          assert.deepEqual(await viewOf(page), { mode: 'Ersetzung', option: null, tree: false })
          await showView(page.frameLocator('#embed'), 'Kasten').catch(() => {})
          assert.equal(await page.evaluate(() => localStorage.getItem('glpython-visualizer-trees')), 'true', 'the stored option kept')
          console.log('P65 presets: without "tree" the stored option is ignored and kept: ok')
        } catch (error) {
          failed += 1
          console.error(`P65 presets: without "tree": ${error.message}`)
        }
        await page.close()
      }
    }
  })
  await testCase('p65-trees-kasten', async () => {
    // P65: «Kasten» with trees - every call a box, one-line returns too, each
    // box's expressions as trees; and the marker of a deep chain of calls
    // inside a tree, in «Kasten» and in «Baum». Watched (P65): whether the
    // embed keeps one height while stepping.
    {
      // Per step: the embed's height (the iframe's, at most the harness's cap)
      // and the canvas's (the steady height: growing while stepping shows
      // here), the boxes in trees, the trees, the marker.
      const heights = async (frame) => {
        const first = frame.locator('.visualizer-controls button').nth(0)
        if (await first.isEnabled()) await first.click()
        const next = frame.locator('.visualizer-controls button').nth(2)
        const seen = []
        const state = () => frame.locator('.embed-app').evaluate((app) => ({
          height: Math.round(app.getBoundingClientRect().height),
          canvas: Math.round(app.querySelector('.visualizer-view > .visualizer-canvas').getBoundingClientRect().height),
          boxesInTrees: app.querySelectorAll('.visualizer-view [data-tree-box-key] .frame-box').length,
          trees: app.querySelectorAll('.visualizer-view .value-tree-scroll').length,
          marker: app.querySelector('.visualizer-view .frame-collapsed-calls-label')?.textContent ?? null,
          markerInTree: app.querySelector('.visualizer-view [data-tree-box-key] .frame-collapsed-calls') !== null,
        }))
        seen.push(await state())
        while (await next.isEnabled()) {
          await next.click()
          await new Promise((resolve) => setTimeout(resolve, 250))
          seen.push(await state())
        }
        return seen
      }
      const run = async (label, source, view, check) => {
        const page = await openEmbed({}, '?features=visualize,tree')
        const frame = page.frameLocator('#embed')
        try {
          await page.evaluate((source) => window.send('visualize', source), source)
          await frame.locator('.visualizer-step-count', { hasText: 'Vor der' }).waitFor({ timeout: 60000 })
          await showView(frame, view)
          await measured(frame)
          const seen = await heights(frame)
          check(seen)
          console.log(`P65 ${view}: ${label}: ok (embed ${[...new Set(seen.map((state) => state.height))].join(', ')}px, canvas ${[...new Set(seen.map((state) => state.canvas))].join(', ')}px)`)
        } catch (error) {
          failed += 1
          console.error(`P65 ${view}: ${label}: ${error.message}`)
        }
        await page.close()
      }
      const quadrat = 'def quadrat(x):\n    return x * x\n\nquadrat(quadrat(2))\n'
      await run('quadrat(quadrat(2)), one-line calls as boxes in the tree', quadrat, 'Kasten mit Bäumen', (seen) => {
        // The inner call's box in the outer tree, then the outer call's.
        assert.ok(seen.filter((state) => state.boxesInTrees === 1).length >= 4, 'a box in the tree')
        assert.ok(Math.max(...seen.map((state) => state.trees)) >= 2, 'a tree in the box, in the tree')
        assert.deepEqual([...new Set(seen.map((state) => state.canvas))], [seen[0].canvas], 'one canvas height')
      })
      await run('quadrat(quadrat(2)), inline as before', quadrat, 'Baum', (seen) => {
        assert.equal(Math.max(...seen.map((state) => state.boxesInTrees)), 0, 'no box')
        assert.deepEqual([...new Set(seen.map((state) => state.canvas))], [seen[0].canvas], 'one canvas height')
      })
      const auswerten = "def ist_ausgewertet(baum):\n    if isinstance(baum, list):\n        return False\n    return True\n\ndef operator_anwenden(op, x, y):\n    if op == '+':\n        return x + y\n    return x * y\n\ndef auswerten(baum):\n    if ist_ausgewertet(baum):\n        return baum\n    return operator_anwenden(baum[0], auswerten(baum[1]), auswerten(baum[2]))\n\nauswerten(['+', 2, ['*', 3, 4]])\n"
      for (const view of ['Kasten mit Bäumen', 'Baum']) {
        await run('an Etappe 4 evaluator', auswerten, view, (seen) => {
          assert.ok(Math.max(...seen.map((state) => state.boxesInTrees)) >= 2, 'boxes in trees')
          assert.deepEqual([...new Set(seen.map((state) => state.canvas))], [seen[0].canvas], 'one canvas height')
        })
      }
      const deep = 'def summe(n):\n    if n == 0:\n        return 0\n    return n + summe(n - 1)\n\nsumme(9)\n'
      const deepShort = 'def summe(n):\n    return 0 if n == 0 else n + summe(n - 1)\n\nsumme(9)\n'
      for (const [view, source] of [['Baum', deep], ['Kasten mit Bäumen', deep], ['Kasten mit Bäumen', deepShort]]) {
        await run(`the marker of a deep chain in a tree${source === deepShort ? ', one-line calls' : ''}`, source, view, (seen) => {
          const marked = seen.filter((state) => state.marker)
          assert.ok(marked.length > 0, 'the marker shows')
          assert.ok(marked.some((state) => state.markerInTree), 'inside a tree, in a call node\'s place')
          assert.ok(marked.every((state) => /^… \d+ weitere Aufrufe von summe\(/.test(state.marker)), `its text: ${marked[0]?.marker}`)
        })
      }
    }
  })
  await testCase('p67-height-without-input', async () => {
    // P67: without input the embed's height stays put. In an iframe 1px
    // smaller than it reported (the macro's border), the embed measured its
    // code area 1px short, reported 1px more, got it, measured it 1px long,
    // reported 1px less - some 30 times a second, at every step. At each
    // step: after the step has settled, no resize message for 0.7s, and the
    // same height. A file, a REPL input, a failing doctest example; 600 and
    // 760px wide.
    {
      const zeige = 'def zeige_schnitt(noten):\n    """\n    Zeigt den Durchschnitt der Noten in der Liste noten an.\n\n    >>> zeige_schnitt([4, 5, 4.5])\n    4.5\n    >>> zeige_schnitt([4, 5, 4.5]) + 1\n    5.5\n    """\n    print(sum(noten) / len(noten))\n'
      const notenschnitt = 'def notenschnitt(noten):\n    summe = sum(noten)\n    return summe / len(noten)\n\nnotenschnitt([4, 5, 4.5])\n'
      const paths = {
        'a file': async (page) => page.evaluate((source) => window.send('visualize', source), notenschnitt),
        'a REPL input': async (page, frame) => {
          await page.evaluate((source) => window.send('run', source), zeige)
          await frame.locator('.console').getByText('(Keine Ausgabe)').waitFor({ timeout: 60000 })
          await enterRepl(frame, 'zeige_schnitt([4, 5, 4.5]) + 1')
          await frame.locator('.repl-entry .repl-entry-visualize:not([disabled])').last().click({ timeout: 30000 })
        },
        'a failing doctest example': async (page, frame) => {
          await page.evaluate((source) => window.send('test', source), zeige)
          await frame.getByRole('button', { name: 'Beispiel visualisieren' }).click({ timeout: 60000 })
        },
      }
      for (const width of [600, 760]) for (const [name, start] of Object.entries(paths)) {
        const label = `the embed's height stays put without input: ${name}, ${width}px`
        const page = await openEmbed({}, '?features=run,repl,visualize,tests', width)
        const frame = page.frameLocator('#embed')
        try {
          await start(page, frame)
          await frame.locator('.visualizer-step-count', { hasText: 'Vor der' }).waitFor({ timeout: 60000 })
          await measured(frame)
          const next = frame.getByRole('button', { name: 'Nächster Schritt' })
          const seen = []
          for (let step = 0; ; step++) {
            await page.waitForTimeout(700)
            const before = await page.evaluate(() => ({ resizes: window.resizes ?? 0, height: document.querySelector('#embed').getBoundingClientRect().height }))
            await page.waitForTimeout(700)
            const after = await page.evaluate(() => ({ resizes: window.resizes ?? 0, height: document.querySelector('#embed').getBoundingClientRect().height }))
            seen.push({ step, messages: after.resizes - before.resizes, heights: [before.height, after.height] })
            if (!(await next.isEnabled())) break
            await next.click()
          }
          const moving = seen.filter((state) => state.messages > 0 || state.heights[0] !== state.heights[1])
          assert.deepEqual(moving, [], `steps with resize messages or a new height without input (of ${seen.length})`)
          console.log(`${label}: ok (${seen.length} steps)`)
        } catch (error) {
          failed += 1
          console.error(`${label}: ${error.message.split('\n').slice(0, 12).join('\n')}`)
        }
        await page.close()
      }
    }
  })
  await testCase('p68-step-images-menu', async () => {
    // P68: «Schritte als Bilder …» in «⋯ Optionen» - only with "stepimages"
    // in features= (the IDE has it by default; a LiaScript block doesn't).
    // The dialog proposes the current step and the five after it; the zip
    // holds 00.png … one per step of the range, all of one size, and none
    // shows the marking of what comes next, of what has just changed, or of
    // the current and executed lines. For that, the two marking colours are
    // set to colours nothing else uses (green, magenta): on screen they show,
    // in the pictures they don't.
    {
      const label = 'steps as images: none in the embed without "stepimages"'
      const source = 'def doppelt(x):\n    return 2 * x\n\ndef summe(a, b):\n    return doppelt(a) + b\n\nprint(summe(3, 4))\n'
      for (const query of ['', '?features=visualize&visualizer=box']) {
        const page = await openEmbed({}, query)
        const frame = page.frameLocator('#embed')
        try {
          await page.evaluate((source) => window.send('visualize', source), source)
          await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
          await frame.getByRole('button', { name: 'Optionen' }).click()
          await frame.getByRole('menuitem', { name: '→-Kette kopieren' }).or(frame.getByRole('menuitemcheckbox').first()).first().waitFor()
          assert.equal(await frame.getByRole('menuitem', { name: 'Schritte als Bilder …' }).count(), 0, `no item (${query || 'no features='})`)
          console.log(`${label} (${query || 'no features='}): ok`)
        } catch (error) {
          failed += 1
          console.error(`${label} (${query || 'no features='}): ${error.message}`)
        }
        await page.close()
      }
    }
  })
  await testCase('p68-step-images-zip', async () => {
    {
      const label = 'steps as images: a zip of the range, one size, no marks'
      const source = 'def doppelt(x):\n    return 2 * x\n\ndef summe(a, b):\n    return doppelt(a) + b\n\nprint(summe(3, 4))\n'
      const page = await openEmbed({}, '?features=visualize,stepimages&visualizer=box&cap=900')
      const frame = page.frameLocator('#embed')
      // Green and magenta, and their mixes with the backgrounds.
      const marks = (pixels) => {
        let green = 0
        let magenta = 0
        for (let index = 0; index < pixels.length; index += 4) {
          const [r, g, b] = [pixels[index], pixels[index + 1], pixels[index + 2]]
          if (g - Math.max(r, b) > 30) green += 1
          if (r - g > 60 && b - g > 60) magenta += 1
        }
        return { green, magenta }
      }
      const marksIn = (pngs) => page.evaluate(async ({ pngs, marks }) => {
        const count = new Function(`return ${marks}`)()
        const result = []
        for (const base64 of pngs) {
          const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' }))
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
          const context = canvas.getContext('2d')
          context.drawImage(bitmap, 0, 0)
          result.push(count(context.getImageData(0, 0, bitmap.width, bitmap.height).data))
        }
        return result
      }, { pngs, marks: marks.toString() })
      try {
        await page.evaluate((source) => window.send('visualize', source), source)
        await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
        await frame.locator('html').evaluate((html) => { html.style.setProperty('--glp-current', '#00FF00'); html.style.setProperty('--glp-current-outline', '#FF00FF') })
        // Animations off, so a screenshot shows the step as it stays.
        await frame.getByRole('button', { name: 'Optionen' }).click()
        const animate = frame.getByRole('menuitemcheckbox', { name: 'Schritte animieren' })
        if (await animate.getAttribute('aria-checked') === 'true') await animate.click()
        await animate.press('Escape')
        await frame.getByRole('button', { name: 'Letzter Schritt' }).click()
        const total = Number((await frame.locator('.visualizer-step-count').innerText()).match(/von (\d+)/)[1])
        await frame.getByRole('button', { name: 'Erster Schritt' }).click()
        // On screen: the marks show.
        const screens = []
        for (let number = 1; number <= total; number += 1) {
          await frame.getByRole('button', { name: 'Nächster Schritt' }).click()
          screens.push((await frame.locator('.visualizer-view').screenshot()).toString('base64'))
        }
        const onScreen = (await marksIn(screens)).reduce((sum, { green, magenta }) => ({ green: sum.green + green, magenta: sum.magenta + magenta }), { green: 0, magenta: 0 })
        assert.ok(onScreen.green > 1000 && onScreen.magenta > 100, `the marks show on screen: ${JSON.stringify(onScreen)}`)
        // The dialog: the current step and the five after it; Escape cancels.
        await frame.getByRole('button', { name: 'Erster Schritt' }).click()
        for (let number = 0; number < 2; number += 1) await frame.getByRole('button', { name: 'Nächster Schritt' }).click()
        await frame.getByRole('button', { name: 'Optionen' }).click()
        await frame.getByRole('menuitem', { name: 'Schritte als Bilder …' }).click()
        const dialog = frame.getByRole('dialog', { name: 'Schritte als Bilder' })
        await dialog.waitFor()
        assert.equal(await frame.locator('.visualizer-options-menu').count(), 0, 'the menu closed')
        assert.deepEqual([await dialog.getByLabel('Von Schritt').inputValue(), await dialog.getByLabel('bis Schritt').inputValue()], ['2', String(Math.min(total, 7))], 'the current step and the five after it')
        await dialog.getByLabel('Von Schritt').press('Escape')
        await dialog.waitFor({ state: 'detached' })
        // All steps, from «Vor der Ausführung» (00).
        await frame.getByRole('button', { name: 'Optionen' }).click()
        await frame.getByRole('menuitem', { name: 'Schritte als Bilder …' }).click()
        await dialog.getByLabel('Von Schritt').fill('0')
        await dialog.getByLabel('bis Schritt').fill(String(total))
        const downloading = page.waitForEvent('download', { timeout: 120000 })
        await dialog.getByRole('button', { name: 'Herunterladen' }).click()
        const download = await downloading
        await dialog.waitFor({ state: 'detached' })
        const { unzipSync } = await import('fflate')
        const files = unzipSync(new Uint8Array(await readFile(await download.path())))
        const names = Object.keys(files)
        assert.deepEqual(names, Array.from({ length: total + 1 }, (_, number) => `${String(number).padStart(2, '0')}.png`), 'the files')
        const sizes = new Set(names.map((name) => { const view = new DataView(files[name].buffer, files[name].byteOffset); return `${view.getUint32(16)}x${view.getUint32(20)}` }))
        assert.equal(sizes.size, 1, `one size: ${[...sizes]}`)
        const width = await frame.locator('.visualizer-canvas').evaluate((canvas) => canvas.offsetWidth)
        assert.ok(Number([...sizes][0].split('x')[0]) < 2 * width, `cropped to the content, narrower than the canvas, twice: ${[...sizes]} for ${width}px`)
        const inPictures = await marksIn(names.map((name) => Buffer.from(files[name]).toString('base64')))
        inPictures.forEach(({ green, magenta }, index) => assert.ok(green === 0 && magenta === 0, `${names[index]}: no marks (${green} green, ${magenta} magenta)`))
        console.log(`${label}: ok (${names.length} pictures, ${[...sizes][0]})`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
  })
  await testCase('p69-trees-no-repeated-step', async () => {
    // P69: with trees, every step shows something new. A pending call's step
    // inside a tree looked exactly like the one before (the tree draws the
    // call's box when the call starts). Etappe 4's tree cases: slide 6
    // (x = 2 + 3 * 4) and slide 7's evaluator with berechnen("1 + 2") and
    // berechnen("2 + 3"), in «Ersetzung» and «Kasten». A step's look: the
    // canvas's markup without inline styles, without the spans of the syntax
    // colours (Monaco colours at no fixed step) and without leftovers of
    // animations.
    {
      const evaluator = 'from parser import parse, ist_liste\n\ndef ist_ausgewertet(baum):\n    if ist_liste(baum):\n        return False\n    else:\n        return True\n\ndef operator_anwenden(op, x, y):\n    if op == "+":\n        return x + y\n\ndef auswerten(baum):\n    if ist_ausgewertet(baum):\n        return baum\n    return operator_anwenden(baum[0], baum[1], baum[2])\n\ndef berechnen(text):\n    return auswerten(parse(text))\n'
      const parser = 'def parse(text):\n    links, op, rechts = text.split()\n    return [op, int(links), int(rechts)]\n\ndef ist_liste(wert):\n    return type(wert) == list\n'
      const look = (html) => {
        const kept = []
        let out = ''
        for (const part of html.split(/(<\/?span[^>]*>)/)) {
          if (part.startsWith('</span')) { if (kept.pop()) out += part; continue }
          if (part.startsWith('<span')) { const keep = !/^<span(?: class="(?:py-tok-[^"]*)?")?>$/.test(part); kept.push(keep); if (keep) out += part; continue }
          out += part
        }
        return out
      }
      for (const [name, files] of [
        ['slide 6', [{ path: 'main.py', source: 'x = 2 + 3 * 4\n' }]],
        ['berechnen("1 + 2")', [{ path: 'main.py', source: `${evaluator}\nberechnen("1 + 2")\n` }, { path: 'parser.py', source: parser }]],
        ['berechnen("2 + 3")', [{ path: 'main.py', source: `${evaluator}\nberechnen("2 + 3")\n` }, { path: 'parser.py', source: parser }]],
      ]) for (const mode of ['Ersetzung', 'Kasten']) {
        const label = `trees: no step looks like the one before (${name}, «${mode}»)`
        const page = await openEmbed({}, '?features=visualize,listtree,tree&cap=900')
        await page.emulateMedia({ reducedMotion: 'reduce' })
        const frame = page.frameLocator('#embed')
        try {
          await page.evaluate((files) => document.querySelector('#embed').contentWindow.postMessage({ type: 'glpython:visualize', version: 4, source: files[0].source, files, mainFile: 'main.py', mode: 'eval' }, location.origin), files)
          await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
          await showView(frame, mode === 'Kasten' ? 'Kasten mit Bäumen' : 'Baum')
          await frame.getByRole('button', { name: 'Optionen' }).click()
          const animate = frame.getByRole('menuitemcheckbox', { name: 'Schritte animieren' })
          if (await animate.getAttribute('aria-checked') === 'true') await animate.click()
          await animate.press('Escape')
          if (await frame.getByRole('button', { name: 'Erster Schritt' }).isEnabled()) await frame.getByRole('button', { name: 'Erster Schritt' }).click()
          const signature = () => frame.locator('.visualizer-view > .visualizer-canvas').evaluate((canvas) => {
            const copy = canvas.cloneNode(true)
            for (const element of copy.querySelectorAll('.value-tree-ghost, .visualizer-connectors')) element.remove()
            for (const element of [copy, ...copy.querySelectorAll('*')]) element.removeAttribute('style')
            return copy.innerHTML
          })
          const next = frame.getByRole('button', { name: 'Nächster Schritt' })
          let before = null
          const same = []
          let count = 0
          for (;;) {
            // Once it settled: a tree's boxes are sized a render later.
            let now = look(await signature())
            for (let again = null; again !== now; ) { await page.waitForTimeout(120); again = now; now = look(await signature()) }
            const step = await frame.locator('.visualizer-step-count').innerText()
            if (before !== null && now === before.look) same.push(`${before.step} = ${step}`)
            before = { look: now, step }
            count += 1
            if (!(await next.isEnabled())) break
            await next.click()
          }
          assert.ok(count > 3, 'the steps')
          assert.deepEqual(same, [], 'steps that look like the one before')
          console.log(`${label}: ok (${count - 1} steps)`)
        } catch (error) {
          failed += 1
          console.error(`${label}: ${error.message}`)
        }
        await page.close()
      }
    }
  })
  await testCase('p72-steady-height-scrollbars', async () => {
    // P72: the space below the code (the steady height's reserve) holds still
    // where scrollbars take room (Windows; on macOS they float). The reserve
    // made the view scroll, its scrollbar made the canvas narrower, and that
    // started the measuring again without the reserve: the scrollbar went,
    // the canvas widened, and the reserve came back - with the parent page
    // following the embed's height, back and forth by several lines at the
    // first and last step. A browser of its own shows scrollbars (the others
    // hide them), styled at Windows' 17px; device pixel ratio 1.5 and a slow
    // CPU, as on a school computer. Over 6 s after the visualization opens,
    // the reserve never gets smaller while the view keeps its width (it was
    // dropped and set anew within one callback: 313px became 180px and back,
    // again and again). A new width of the view starts it anew, rightly: the
    // embed's own page has a scrollbar while its iframe is still short.
    {
      const label = 'steady height: no back and forth with scrollbars that take room'
      const barsBrowser = await chromium.launch({ channel: 'chrome', headless: true, ignoreDefaultArgs: ['--hide-scrollbars'] })
      try {
        const context = await barsBrowser.newContext({ viewport: { width: 800, height: 950 }, deviceScaleFactor: 1.5 })
        await context.route('https://cdn.jsdelivr.net/**', async (route) => {
          const url = route.request().url()
          if (!cdn.has(url)) cdn.set(url, route.fetch().then(async (response) => ({ status: response.status(), headers: response.headers(), body: await response.body() })))
          const file = await cdn.get(url)
          await route.fulfill({ status: file.status, headers: Object.fromEntries(Object.entries(file.headers).filter(([name]) => name !== 'content-encoding' && name !== 'content-length')), body: file.body })
        })
        await context.addInitScript(() => {
          const add = () => { const style = document.createElement('style'); style.textContent = '::-webkit-scrollbar { width: 17px; height: 17px; background: #f0f0f0 } ::-webkit-scrollbar-thumb { background: #c0c0c0 }'; document.head.append(style) }
          if (document.head) add(); else document.addEventListener('DOMContentLoaded', add)
        })
        const page = await context.newPage()
        await page.route((url) => url.pathname === '/check-console.html', (route) => route.fulfill({ contentType: 'text/html', body: harness }))
        await page.goto(`${origin}/check-console.html?features=visualize&visualizer=substitution`)
        await page.waitForFunction(() => window.ready, null, { timeout: 120000 })
        const cdp = await context.newCDPSession(page)
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: 12 })
        const frame = page.frames().find((other) => other !== page.mainFrame())
        // Every value the reserve (the canvas's min-height) takes, with the
        // view's width (its scrollbar included).
        await frame.evaluate(() => {
          window.reserve = []
          const watch = () => {
            const canvas = document.querySelector('.visualizer-view > .visualizer-canvas')
            if (!canvas) return requestAnimationFrame(watch)
            new MutationObserver(() => window.reserve.push([parseFloat(canvas.style.minHeight) || 0, canvas.parentElement.offsetWidth])).observe(canvas, { attributes: true, attributeFilter: ['style'] })
          }
          watch()
        })
        await page.evaluate((source) => window.send('visualize', source), 'def notenschnitt(noten):\n    summe = sum(noten)\n    anzahl = len(noten)\n    return summe / anzahl\n\nnotenschnitt([4, 5, 4.5])\n')
        await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
        await page.waitForTimeout(6000)
        const reserve = await frame.evaluate(() => window.reserve)
        const drops = reserve.filter(([height, width], index) => index > 0 && height < reserve[index - 1][0] && width === reserve[index - 1][1]).length
        assert.ok(reserve.some(([height]) => height > 0), 'a reserve was set')
        assert.equal(drops, 0, `the reserve got smaller ${drops} times in 6 s at one width (${reserve.slice(0, 8).map(([height, width]) => `${height}px@${width}`).join(' ')} …)`)
        console.log(`${label}: ok (${reserve.length} changes, none smaller)`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await barsBrowser.close()
    }
  })
  await testCase('p68c-step-images-colours', async () => {
    // P68c: the code of the next step keeps its syntax colours in the
    // pictures (it was drawn plain inside the marking, which gave the next
    // step away: in "baum[0], baum[1], baum[2]" the 0 black, 1 and 2 teal).
    // The syntax colours are set to pure red (keywords), blue (strings) and
    // green (numbers); at every step where the next step's area holds a
    // keyword, a string or a number of the code (not a substituted value,
    // which is plain anywhere), the picture shows that colour in that area.
    {
      const label = 'steps as images: the next step\'s code keeps its colours'
      const source = 'def ist_liste(wert):\n    return type(wert) == list\n\n\ndef ist_ausgewertet(baum):\n    if ist_liste(baum):\n        return False\n    else:\n        return True\n\n\ndef operator_anwenden(op, x, y):\n    if op == "+":\n        return x + y\n    if op == "-":\n        return x - y\n    if op == "*":\n        return x * y\n\n\ndef auswerten(baum):\n    if ist_ausgewertet(baum):\n        return baum\n    return operator_anwenden(baum[0], baum[1], baum[2])\n\n\nauswerten([\'-\', 7, 2])\n'
      const page = await openEmbed({}, '?features=visualize,stepimages&visualizer=box&cap=900')
      const frame = page.frameLocator('#embed')
      const kinds = { keyword: /\b(if|elif|else|return|def|not|and|or|in|is)\b/, string: /(["']).*?\1/, number: /(^|[^\w.])\d+($|[^\w.])/ }
      try {
        await page.evaluate((source) => window.send('visualize', source), source)
        await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
        await frame.locator('head').evaluate((head) => { const style = document.createElement('style'); style.textContent = ':root { --glp-syntax-keyword: #FF0000 !important; --glp-syntax-string: #0000FF !important; --glp-syntax-number: #00FF00 !important }'; head.append(style) })
        await frame.getByRole('button', { name: 'Optionen' }).click()
        const animate = frame.getByRole('menuitemcheckbox', { name: 'Schritte animieren' })
        if (await animate.getAttribute('aria-checked') === 'true') await animate.click()
        await animate.press('Escape')
        await frame.getByRole('button', { name: 'Letzter Schritt' }).click()
        const total = Number((await frame.locator('.visualizer-step-count').innerText()).match(/von (\d+)/)[1])
        await frame.getByRole('button', { name: 'Erster Schritt' }).click()
        // Per step, the next step's areas (in the picture's coordinates: the
        // canvas 12px below the view's top) and the code in them.
        const areas = []
        for (let number = 0; number <= total; number += 1) {
          if (number > 0) await frame.getByRole('button', { name: 'Nächster Schritt' }).click()
          areas.push(await frame.locator('.visualizer-canvas').evaluate((canvas) => {
            const origin = canvas.getBoundingClientRect()
            return [...canvas.querySelectorAll('.visual-next-step')].map((marked) => {
              const code = marked.cloneNode(true)
              for (const value of code.querySelectorAll('.visual-substituted-value, .visual-param-annotation, .visual-loop-annotation')) value.remove()
              const box = marked.getBoundingClientRect()
              return { code: marked.matches('.visual-substituted-value') ? '' : code.textContent, left: box.left - origin.left, right: box.right - origin.left, top: box.top - origin.top + 12, bottom: box.bottom - origin.top + 12 }
            })
          }))
        }
        const expected = areas.map((stepAreas) => stepAreas.map((area) => Object.entries(kinds).filter(([, pattern]) => pattern.test(area.code)).map(([kind]) => kind)))
        for (const kind of Object.keys(kinds)) assert.ok(expected.flat(2).includes(kind), `a next step with a ${kind} in its code`)
        await frame.getByRole('button', { name: 'Optionen' }).click()
        await frame.getByRole('menuitem', { name: 'Schritte als Bilder …' }).click()
        const dialog = frame.getByRole('dialog', { name: 'Schritte als Bilder' })
        await dialog.getByLabel('Von Schritt').fill('0')
        await dialog.getByLabel('bis Schritt').fill(String(total))
        const downloading = page.waitForEvent('download', { timeout: 120000 })
        await dialog.getByRole('button', { name: 'Herunterladen' }).click()
        const download = await downloading
        const { unzipSync } = await import('fflate')
        const files = unzipSync(new Uint8Array(await readFile(await download.path())))
        const names = Object.keys(files)
        assert.equal(names.length, total + 1, 'one picture per step')
        const found = await page.evaluate(async ({ pngs, areas }) => {
          const colours = { keyword: (r, g, b) => r > 180 && g < 80 && b < 80, string: (r, g, b) => b > 170 && r < 80 && g < 80, number: (r, g, b) => g > 170 && r < 90 && b < 90 }
          const result = []
          for (const [index, base64] of pngs.entries()) {
            const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' }))
            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
            const context = canvas.getContext('2d')
            context.drawImage(bitmap, 0, 0)
            const { data, width } = context.getImageData(0, 0, bitmap.width, bitmap.height)
            result.push(areas[index].map((area) => {
              const kinds = new Set()
              for (let y = Math.max(0, Math.floor(area.top * 2)); y < Math.min(bitmap.height, Math.ceil(area.bottom * 2)); y += 1) {
                for (let x = Math.max(0, Math.floor(area.left * 2)); x < Math.min(width, Math.ceil(area.right * 2)); x += 1) {
                  const at = (y * width + x) * 4
                  for (const [kind, test] of Object.entries(colours)) if (test(data[at], data[at + 1], data[at + 2])) kinds.add(kind)
                }
              }
              return [...kinds]
            }))
          }
          return result
        }, { pngs: names.map((name) => Buffer.from(files[name]).toString('base64')), areas })
        let checked = 0
        expected.forEach((stepKinds, index) => stepKinds.forEach((kinds, area) => {
          for (const kind of kinds) {
            checked += 1
            assert.ok(found[index][area].includes(kind), `${names[index]}: the ${kind} in the next step's "${areas[index][area].code}" keeps its colour (found: ${found[index][area].join(', ') || 'none'})`)
          }
        }))
        console.log(`${label}: ok (${names.length} pictures, ${checked} tokens in next steps)`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
  })
  // P68d: a step whose tree holds a call's box is whole in its picture, as
  // on screen. In the layer the pictures are drawn in, a step's frame was
  // 0px wide, so a tree (whose room is its view's width) got its least,
  // scrolled and was cut off. The trees' leaves are coloured green, the
  // hints at a tree's hidden edges magenta: no picture shows a hint, and at
  // every step the leaves span as wide in the picture as on screen (at
  // least 80%, less a glyph's sides: a picture starts each tree afresh,
  // where on screen a box in a tree keeps the size it grew to at an earlier
  // step).
  await testCase('p68d-step-images-trees', async () => {
    const label = 'steps as images: trees whole, as on screen'
    const evaluator = 'from parser import parse, ist_liste\n\ndef ist_ausgewertet(baum):\n    if ist_liste(baum):\n        return False\n    else:\n        return True\n\ndef operator_anwenden(op, x, y):\n    if op == "+":\n        return x + y\n\ndef auswerten(baum):\n    if ist_ausgewertet(baum):\n        return baum\n    return operator_anwenden(baum[0], baum[1], baum[2])\n\ndef berechnen(text):\n    return auswerten(parse(text))\n\nberechnen("2 + 3")\n'
    const parser = 'def parse(text):\n    links, op, rechts = text.split()\n    return [op, int(links), int(rechts)]\n\ndef ist_liste(wert):\n    return type(wert) == list\n'
    const files = [{ path: 'main.py', source: evaluator }, { path: 'parser.py', source: parser }]
    const page = await openEmbed({}, '?features=visualize,listtree,tree,stepimages&cap=900')
    const frame = page.frameLocator('#embed')
    try {
      await page.evaluate((files) => document.querySelector('#embed').contentWindow.postMessage({ type: 'glpython:visualize', version: 4, source: files[0].source, files, mainFile: 'main.py', mode: 'eval' }, location.origin), files)
      await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
      await frame.locator('head').evaluate((head) => { const style = document.createElement('style'); style.textContent = '.value-tree-leaf { color: #00FF00 !important } .value-tree-hint { color: #FF00FF !important; background: #FF00FF !important; opacity: 1 !important }'; head.append(style) })
      await showView(frame, 'Baum')
      await frame.getByRole('button', { name: 'Optionen' }).click()
      const animate = frame.getByRole('menuitemcheckbox', { name: 'Schritte animieren' })
      if (await animate.getAttribute('aria-checked') === 'true') await animate.click()
      await animate.press('Escape')
      await frame.getByRole('button', { name: 'Letzter Schritt' }).click()
      const total = Number((await frame.locator('.visualizer-step-count').innerText()).match(/von (\d+)/)[1])
      await frame.getByRole('button', { name: 'Erster Schritt' }).click()
      // Per step, where the leaves' text is, and whether a tree holds a box.
      const places = []
      for (let number = 0; number <= total; number += 1) {
        if (number > 0) await frame.getByRole('button', { name: 'Nächster Schritt' }).click()
        await page.waitForTimeout(150)
        places.push(await frame.locator('.visualizer-canvas').first().evaluate((canvas) => {
          const origin = canvas.getBoundingClientRect()
          // The leaves' text, as the picture's green pixels are only that.
          const range = document.createRange()
          return { box: canvas.querySelector('.value-tree-box') !== null, leaves: [...canvas.querySelectorAll('.value-tree-leaf:not(.value-tree-ghost)')].map((leaf) => { range.selectNodeContents(leaf); const box = range.getBoundingClientRect(); return { text: leaf.textContent, left: box.left - origin.left, right: box.right - origin.left } }) }
        }))
      }
      assert.ok(places.some((place) => place.box && place.leaves.length > 1), 'a step whose tree holds a call\'s box')
      await frame.getByRole('button', { name: 'Optionen' }).click()
      await frame.getByRole('menuitem', { name: 'Schritte als Bilder …' }).click()
      const dialog = frame.getByRole('dialog', { name: 'Schritte als Bilder' })
      await dialog.getByLabel('Von Schritt').fill('0')
      await dialog.getByLabel('bis Schritt').fill(String(total))
      const downloading = page.waitForEvent('download', { timeout: 120000 })
      await dialog.getByRole('button', { name: 'Herunterladen' }).click()
      const download = await downloading
      const { unzipSync } = await import('fflate')
      const zipped = unzipSync(new Uint8Array(await readFile(await download.path())))
      const names = Object.keys(zipped)
      assert.equal(names.length, total + 1, 'one picture per step')
      const results = await page.evaluate(async ({ pngs, places }) => {
        const result = []
        for (const [index, base64] of pngs.entries()) {
          const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' }))
          const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
          const context = canvas.getContext('2d')
          context.drawImage(bitmap, 0, 0)
          const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height)
          let magenta = 0
          let left = Infinity
          let right = -Infinity
          for (let y = 0; y < height; y += 1) {
            for (let x = 0; x < width; x += 1) {
              const at = (y * width + x) * 4
              if (data[at] > 200 && data[at + 2] > 200 && data[at + 1] < 60) magenta += 1
              if (data[at + 1] > 170 && data[at] < 90 && data[at + 2] < 90) { left = Math.min(left, x); right = Math.max(right, x) }
            }
          }
          const leaves = places[index].leaves
          const span = leaves.length > 0 ? (Math.max(...leaves.map((leaf) => leaf.right)) - Math.min(...leaves.map((leaf) => leaf.left))) * 2 : 0
          result.push({ magenta, span, drawn: right >= left ? right - left : 0 })
        }
        return result
      }, { pngs: names.map((name) => Buffer.from(zipped[name]).toString('base64')), places })
      results.forEach(({ magenta, span, drawn }, index) => {
        assert.equal(magenta, 0, `${names[index]}: no hint at a hidden edge${places[index].box ? ' (a tree with a box)' : ''}`)
        assert.ok(drawn >= span * 0.8 - 6, `${names[index]}: the leaves span ${drawn}px in the picture, ${Math.round(span)}px on screen${places[index].box ? ' (a tree with a box)' : ''}`)
      })
      console.log(`${label}: ok (${names.length} pictures, ${places.filter((place) => place.box).length} with a box in a tree)`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
    await page.close()
  })
  await testCase('p68b-step-images-rows', async () => {
    // P68b: a value in a call box's variable row lands in its row in the
    // picture, as on screen - strings too ('+' broke after every character
    // and spilled below the row). The values are coloured blue; at each step
    // every blue pixel of the picture lies in the place a value has on
    // screen (twice its size; the picture starts at the view's top edge, 12px
    // above the canvas). And the pictures are cropped to the content: much
    // narrower than the visualizer here, all of one size, nothing cut off at
    // their right edge.
    {
      const label = 'steps as images: values in their rows, cropped to the content'
      const source = "def anwenden(op, x, y):\n    if op == '+':\n        return x + y\n    return None\n\ndef zeige(wort, liste):\n    return wort + liste[0]\n\na = anwenden('+', 2, 3)\nb = zeige('ab', ['+', 'x'])\n"
      const page = await openEmbed({}, '?features=visualize,stepimages&visualizer=box&cap=900')
      const frame = page.frameLocator('#embed')
      try {
        await page.evaluate((source) => window.send('visualize', source), source)
        await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
        await frame.locator('head').evaluate((head) => { const style = document.createElement('style'); style.textContent = '.frame-vars .locals-value { color: #0000FF !important }'; head.append(style) })
        await frame.getByRole('button', { name: 'Optionen' }).click()
        const animate = frame.getByRole('menuitemcheckbox', { name: 'Schritte animieren' })
        if (await animate.getAttribute('aria-checked') === 'true') await animate.click()
        await animate.press('Escape')
        await frame.getByRole('button', { name: 'Letzter Schritt' }).click()
        const total = Number((await frame.locator('.visualizer-step-count').innerText()).match(/von (\d+)/)[1])
        await frame.getByRole('button', { name: 'Erster Schritt' }).click()
        const places = []
        for (let number = 0; number <= total; number += 1) {
          if (number > 0) await frame.getByRole('button', { name: 'Nächster Schritt' }).click()
          places.push(await frame.locator('.visualizer-canvas').evaluate((canvas) => {
            const origin = canvas.getBoundingClientRect()
            return [...canvas.querySelectorAll('.frame-vars .locals-value')].map((value) => { const box = value.getBoundingClientRect(); return { text: value.textContent, left: box.left - origin.left, right: box.right - origin.left, top: box.top - origin.top + 12, bottom: box.bottom - origin.top + 12 } })
          }))
        }
        assert.ok(places.flat().some((place) => place.text === "'+'") && places.flat().some((place) => place.text === "['+', 'x']"), 'the string values show')
        const canvasWidth = await frame.locator('.visualizer-canvas').evaluate((canvas) => canvas.offsetWidth)
        await frame.getByRole('button', { name: 'Optionen' }).click()
        await frame.getByRole('menuitem', { name: 'Schritte als Bilder …' }).click()
        const dialog = frame.getByRole('dialog', { name: 'Schritte als Bilder' })
        await dialog.getByLabel('Von Schritt').fill('0')
        await dialog.getByLabel('bis Schritt').fill(String(total))
        const downloading = page.waitForEvent('download', { timeout: 120000 })
        await dialog.getByRole('button', { name: 'Herunterladen' }).click()
        const download = await downloading
        const { unzipSync } = await import('fflate')
        const files = unzipSync(new Uint8Array(await readFile(await download.path())))
        const names = Object.keys(files)
        assert.equal(names.length, total + 1, 'one picture per step')
        const results = await page.evaluate(async ({ pngs, places }) => {
          const result = []
          for (const [index, base64] of pngs.entries()) {
            const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))], { type: 'image/png' }))
            const canvas = new OffscreenCanvas(bitmap.width, bitmap.height)
            const context = canvas.getContext('2d')
            context.drawImage(bitmap, 0, 0)
            const { data, width, height } = context.getImageData(0, 0, bitmap.width, bitmap.height)
            const inside = (x, y) => places[index].some((place) => x >= (place.left - 2) * 2 && x <= (place.right + 2) * 2 && y >= (place.top - 2) * 2 && y <= (place.bottom + 2) * 2)
            let blue = 0
            const outside = []
            for (let y = 0; y < height; y += 1) {
              for (let x = 0; x < width; x += 1) {
                const at = (y * width + x) * 4
                if (data[at + 2] > 170 && data[at] < 80 && data[at + 1] < 80) {
                  blue += 1
                  if (!inside(x, y) && outside.length < 3) outside.push([x, y])
                }
              }
            }
            // The rightmost 8 pixel columns: the background only.
            const background = [data[0], data[1], data[2]].join()
            let cut = 0
            for (let y = 0; y < height; y += 1) for (let x = width - 8; x < width; x += 1) if ([data[(y * width + x) * 4], data[(y * width + x) * 4 + 1], data[(y * width + x) * 4 + 2]].join() !== background) cut += 1
            result.push({ width, height, blue, outside, cut })
          }
          return result
        }, { pngs: names.map((name) => Buffer.from(files[name]).toString('base64')), places })
        results.forEach(({ blue, outside }, index) => {
          if (places[index].length > 0) assert.ok(blue > 0, `${names[index]}: the values show`)
          assert.deepEqual(outside, [], `${names[index]}: every value's pixels in its place (${places[index].map((place) => place.text).join(' ')})`)
        })
        assert.equal(new Set(results.map(({ width, height }) => `${width}x${height}`)).size, 1, 'one size')
        assert.ok(results[0].width < 2 * canvasWidth * 0.75, `cropped: ${results[0].width}px for a ${canvasWidth}px wide visualizer`)
        results.forEach(({ cut }, index) => assert.equal(cut, 0, `${names[index]}: nothing at the right edge`))
        console.log(`${label}: ok (${names.length} pictures, ${results[0].width}x${results[0].height} for ${canvasWidth}px)`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
  })
  await testCase('p62-imported-functions', async () => {
    // P62/P63: a function imported from a library or the standard library reads
    // as its name like the file's own (P81), in the footer and in a call box's
    // rows (no file name there); the footer's box shows what it does - the
    // signature, the docstring without its examples, where it comes from - not
    // its body; the file's own function shows its whole definition.
    {
      const label = 'imported functions in the footer: what they do, not how'
      const main = 'from parser import ist_liste\nfrom math import sqrt\n\ndef auswerten(baum, test):\n    if test(baum):\n        return sqrt(baum[1])\n    return baum\n\nauswerten(4, ist_liste)\n'
      const library = 'def ist_liste(x):\n    """Gibt True zurück, wenn x eine Liste ist.\n\n    >>> ist_liste([1])\n    True\n    >>> ist_liste(\n    ...     3)\n    False\n    """\n    return isinstance(x, list)\n'
      const files = [{ path: 'main.py', source: main }, { path: 'parser.py', source: library }]
      const page = await openEmbed({}, '?features=visualize&visualizer=box&cap=700')
      const frame = page.frameLocator('#embed')
      try {
        await page.evaluate((files) => document.querySelector('#embed').contentWindow.postMessage({ type: 'glpython:visualize', version: 4, source: files[0].source, files, mainFile: 'main.py', mode: 'eval' }, location.origin), files)
        await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
        await measured(frame)
        const boxRow = frame.locator('.frame-box .locals-row[data-name="test"]')
        const filled = async () => await boxRow.count() > 0 && await boxRow.locator('.locals-value-pending').count() === 0
        for (let index = 0; index < 20 && !await filled(); index += 1) await frame.getByRole('button', { name: 'Nächster Schritt' }).click()
        assert.equal((await boxRow.innerText()).replace(/\s+/g, ' ').trim(), 'test ist_liste', 'a call box\'s row: no file name')
        await frame.getByRole('button', { name: 'Letzter Schritt' }).click()
        const entries = await frame.locator('.visualizer-globals-list .locals-row').evaluateAll((rows) => rows.map((row) => row.innerText.replace(/\s+/g, ' ').trim()))
        assert.deepEqual(entries, ['ist_liste ist_liste', 'sqrt sqrt', 'auswerten auswerten'], 'the entries: no file name')
        const liste = (await (await peekOf(frame, 'ist_liste')).innerText()).replace(/\n+/g, '\n').trim()
        assert.equal(liste, 'ist_liste(x)\nGibt True zurück, wenn x eine Liste ist.\naus parser.py', 'ist_liste: signature, docstring, origin')
        const sqrt = (await (await peekOf(frame, 'sqrt')).innerText()).replace(/\n+/g, '\n').trim()
        assert.equal(sqrt, 'sqrt(x, /)\nReturn the square root of x.\naus math', 'sqrt: from the standard library')
        const own = await (await peekOf(frame, 'auswerten')).innerText()
        assert.ok(own.startsWith('def auswerten(baum, test):') && own.includes('return baum'), `the file's own function: its definition (${own})`)
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
  })
  await testCase('p63-dev-badge', async () => {
    // P63: the dev channel's badge sits at the left end of the visualizer's
    // bar and takes no row of its own: the same program is exactly as tall in
    // the dev embed as in the live one, at every step; where the bar has no
    // room for it (it would wrap), the badge is left out.
    for (const width of [760, 330]) {
      const label = `the dev badge in the visualizer's bar, ${width}px wide`
      const source = 'def doppelt(x):\n    return 2 * x\n\nprint(doppelt(3) + doppelt(4))\n'
      const heights = async (at) => {
        const page = await openEmbed({}, '?features=visualize&visualizer=box', width, at)
        const frame = page.frameLocator('#embed')
        try {
          await page.evaluate((source) => window.send('visualize', source), source)
          await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
          await measured(frame)
          const seen = []
          const read = async () => {
            await page.waitForTimeout(150)
            seen.push(await page.evaluate(() => window.reported.height), await frame.locator('.visualizer-bar').evaluate((bar) => bar.offsetHeight))
          }
          await read()
          await frame.getByRole('button', { name: 'Nächster Schritt' }).click()
          await read()
          await frame.getByRole('button', { name: 'Letzter Schritt' }).click()
          await read()
          const badge = await frame.locator('.visualizer-bar > .embed-channel-badge').evaluateAll((badges) => badges.map((badge) => ({ shown: !badge.hidden && badge.offsetWidth > 0, first: badge === badge.parentElement.firstElementChild, text: badge.innerText })))
          return { seen, badge, badges: await frame.locator('.embed-channel-badge').count() }
        } finally {
          await page.close()
        }
      }
      try {
        const live = await heights(origin)
        const dev = await heights(devOrigin)
        assert.equal(live.badges, 0, 'no badge in the live embed')
        assert.equal(dev.badges, 1, 'one badge in the dev embed, in the bar')
        assert.equal(dev.badge[0].first, true, 'at the bar\'s left end')
        if (width === 760) assert.deepEqual(dev.badge[0], { shown: true, first: true, text: 'DEV' }, 'shown where there is room')
        assert.deepEqual(dev.seen, live.seen, 'the same heights (reported, bar) at steps 0, 1 and the last')
        console.log(`${label}: ok (${dev.badge[0].shown ? 'shown' : 'left out'})`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
    }
  })
  await testCase('p61-repl-globals', async () => {
    // P61: a visualized REPL input starts with the session's globals in the
    // footer - the file's functions and imported names, an earlier input's
    // variable - and a name the input assigns appears during its steps.
    {
      const label = "a REPL input's footer: the session's globals"
      const page = await openEmbed({}, '?features=run,repl,visualize')
      const frame = page.frameLocator('#embed')
      const names = () => frame.locator('.visualizer-globals-list .locals-row').evaluateAll((rows) => rows.map((row) => row.dataset.name))
      const visualize = async (input) => {
        await enterRepl(frame, input)
        const entry = frame.locator('.repl-entry').last()
        await entry.locator('.repl-entry-visualize:not([disabled])').waitFor({ timeout: 30000 })
        await entry.locator('.repl-entry-visualize').click()
        await frame.locator('.visualizer-step-count', { hasText: 'Vor der' }).waitFor({ timeout: 60000 })
        await measured(frame)
      }
      const leave = () => frame.getByRole('button', { name: 'Visualisierung beenden' }).click()
      try {
        await page.evaluate((source) => window.send('run', source), 'from math import sqrt\n\ndef auswerten(baum):\n    return baum\n\ndef berechnen(text):\n    return auswerten(int(text))\n')
        await frame.locator('.console').getByText('(Keine Ausgabe)').waitFor({ timeout: 60000 })
        await visualize('berechnen("2")')
        assert.deepEqual(await names(), ['sqrt', 'auswerten', 'berechnen'], 'before step 1: the file\'s names')
        await frame.locator('.visualizer-controls button').nth(2).click()
        assert.ok((await frame.locator('.visualizer-step-count').innerText()).startsWith('Schritt 1 von'), 'step 1 is the input\'s first step')
        assert.deepEqual(await names(), ['sqrt', 'auswerten', 'berechnen'], 'step 1: still the file\'s names')
        await leave()
        await enterRepl(frame, 'x = 3')
        await visualize('berechnen("2")')
        assert.deepEqual(await names(), ['sqrt', 'auswerten', 'berechnen', 'x'], 'an earlier input\'s x')
        await leave()
        await visualize('y = berechnen("2")')
        assert.deepEqual(await names(), ['sqrt', 'auswerten', 'berechnen', 'x'], 'before the input ran: no y')
        await frame.locator('.visualizer-controls button').nth(3).click()
        assert.deepEqual(await names(), ['sqrt', 'auswerten', 'berechnen', 'x', 'y'], 'at the end: y as well')
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
  })
  await testCase('p70-chain-steps', async () => {
    // P70: a call shown inline whose step comes after a step of the
    // expression around it, with a substituted value after the call: the
    // marking of the next step drew the call site's old text again next to
    // the call's value ("9dreifach(3) - 3" for "9 - 3"; "max(dreifach(1),
    // 3, 2)" for "max(3, 2)"). Every step's text is the → chain's, in
    // «Ersetzung»; the copied chain too; and «Kasten» step by step.
    {
      const label = 'P70: each step reads as the → chain'
      let page
      let frame
      // The root line's text without its line number, once it settled (a
      // step's animations add nothing to the text, but a render may lag).
      const rootText = () => frame.locator('.visualizer-canvas > .frame-box > .frame-code').first().innerText().then((text) => text.replace(/^1\n/, ''))
      const stepTexts = async (mode) => {
        await frame.locator('.visualizer-mode button', { hasText: mode }).click()
        const first = frame.locator('.visualizer-controls button').nth(0)
        if (await first.isEnabled()) await first.click()
        const next = frame.locator('.visualizer-controls button').nth(2)
        const texts = []
        for (;;) {
          await page.waitForTimeout(300)
          texts.push(await rootText())
          if (!(await next.isEnabled())) return texts
          await next.click()
        }
      }
      const dreifach = 'def dreifach(x):\n    return 3 * x\n\n'
      const cases = [
        // The instructor's case (Etappe 6a, A2): dreifach(3) the left operand
        // of the body that replaced differenz(3, 3).
        [`${dreifach}def differenz(a, b):\n    return dreifach(a) - b\n`, 'differenz(2 + 1, dreifach(1))', ['differenz(3, dreifach(1))', 'differenz(3, 3 * 1)', 'differenz(3, 3)', 'dreifach(3) - 3', '(3 * 3) - 3', '9 - 3', '6']],
        // One level deeper, in parentheses.
        [`${dreifach}def differenz(a, b):\n    return dreifach(a) - b\n\ndef aussen(a, b):\n    return differenz(a, b) * b\n`, 'aussen(3, 2)', ['differenz(3, 2) * 2', '(dreifach(3) - 2) * 2', '((3 * 3) - 2) * 2', '(9 - 2) * 2', '7 * 2', '14']],
        // An argument of a built-in's call, and a call as an argument.
        [`${dreifach}def differenz(a, b):\n    return max(dreifach(a), b)\n`, 'differenz(1, 2)', ['max(dreifach(1), 2)', 'max(3 * 1, 2)', 'max(3, 2)', '3']],
        [`${dreifach}def differenz(a, b):\n    return dreifach(dreifach(a)) - b\n`, 'differenz(1, 2)', ['dreifach(dreifach(1)) - 2', 'dreifach(3 * 1) - 2', 'dreifach(3) - 2', '(3 * 3) - 2', '9 - 2', '7']],
      ]
      try {
        for (const [index, [source, input, chain]] of cases.entries()) {
          // A page of its own: the console of the last call would already
          // show the "(Keine Ausgabe)" this waits for.
          await page?.close()
          page = await openEmbed({}, '?features=run,repl,visualize,export')
          frame = page.frameLocator('#embed')
          await page.evaluate((code) => window.send('run', code), source)
          await frame.locator('.console').getByText('(Keine Ausgabe)').waitFor({ timeout: 60000 })
          await enterRepl(frame, input)
          const entry = frame.locator('.repl-entry').last()
          await entry.locator('.repl-entry-visualize:not([disabled])').waitFor({ timeout: 30000 })
          await entry.locator('.repl-entry-visualize').click()
          await frame.locator('.visualizer-step-count', { hasText: 'Vor der' }).waitFor({ timeout: 60000 })
          assert.deepEqual(await stepTexts('Ersetzung'), [input, ...chain], `${input}: «Ersetzung»'s steps`)
          // At the last step, the chain of the whole input.
          await frame.locator(':root').evaluate(() => { navigator.clipboard.writeText = async (text) => { window.copied = text } })
          await frame.getByRole('button', { name: 'Optionen' }).click()
          await frame.getByRole('menuitem', { name: '→-Kette kopieren' }).click()
          await frame.getByRole('menuitem', { name: 'Kopiert' }).waitFor({ timeout: 5000 })
          await frame.getByRole('menuitem', { name: 'Kopiert' }).press('Escape')
          assert.equal(await frame.locator(':root').evaluate(() => window.copied), [input, ...chain].join('\n→ '), `${input}: the copied chain`)
          if (index === 0) {
            // «Kasten»: each call a box; the root line, boxes and their
            // variables included, never the call site's text next to a value.
            const box = (header, body, vars) => `def ${header}:\n    return ${body}\n${vars}`
            const dreifachBox = (x, body, shown) => box(`dreifach(x=${x})`, body, `x\n${shown}\n`)
            const differenzBox = (body, shown = '3\nb\n3') => box('differenz(a=3, b=3)', body, `a\n${shown}`)
            assert.deepEqual(await stepTexts('Kasten'), [
              input, 'differenz(3, dreifach(1))',
              `differenz(3, \n${dreifachBox(1, '3 * x', '…')})`, `differenz(3, \n${dreifachBox(1, '3 * x', '1')})`, `differenz(3, \n${dreifachBox(1, '3 * 1', '1')})`, `differenz(3, \n${dreifachBox(1, '3', '1')})`,
              'differenz(3, 3)',
              differenzBox('dreifach(a) - b', '…\nb\n…'), differenzBox('dreifach(a) - b'), differenzBox('dreifach(3) - b'),
              differenzBox(`\n${dreifachBox(3, '3 * x', '…')} - b`), differenzBox(`\n${dreifachBox(3, '3 * x', '3')} - b`), differenzBox(`\n${dreifachBox(3, '3 * 3', '3')} - b`), differenzBox(`\n${dreifachBox(3, '9', '3')} - b`),
              differenzBox('9 - b'), differenzBox('9 - 3'), differenzBox('6'),
              '6',
            ], `${input}: «Kasten»'s steps`)
          }
        }
        console.log(`${label}: ok (${cases.length} calls)`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page?.close()
    }
  })
  await testCase('p49-none-results', async () => {
    // P49: a call of the learner's own function that returns None shows None
    // as its last step - a line of the program, a REPL input, a failing
    // doctest example - in each mode; print(...) and xs.append(...) keep their
    // call text. The console prints nothing for None.
    {
      const anwenden = "def anwenden(op, x, y):\n    \"\"\"\n    >>> anwenden('*', 3, 4)\n    12\n    \"\"\"\n    if op == '+':\n        return x + y\n"
      const page = await openEmbed({}, '?features=run,repl,visualize,tests,tree')
      const frame = page.frameLocator('#embed')
      const mode = (name) => showView(frame, name)
      // The root box's code at each step, a tree as its text.
      const lines = () => frame.locator('.visualizer-view > .visualizer-canvas > .frame-box > .frame-code').evaluate((code) => {
        for (const tree of code.querySelectorAll('.value-tree-scroll')) tree.replaceWith(`[${tree.getAttribute('aria-label')}]`)
        return code.innerText
      })
      const steps = async () => {
        await measured(frame)
        const first = frame.locator('.visualizer-controls button').nth(0)
        if (await first.isEnabled()) await first.click()
        const seen = [await lines()]
        const next = frame.locator('.visualizer-controls button').nth(2)
        while (await next.isEnabled()) {
          await next.click()
          seen.push(await lines())
        }
        return seen
      }
      // The line of the root box's code that holds the call (the box's own
      // line numbers are separate lines of innerText).
      const lineOf = (text, call) => text.split('\n').find((line, index, all) => line === call || all[index - 1] === call)
      for (const name of ['Kasten', 'Ersetzung', 'Baum', 'Kasten mit Bäumen']) {
        try {
          await page.evaluate((source) => window.send('visualize', source), `${anwenden}\nxs = []\nanwenden('*', 3, 4)\nprint('x')\nxs.append(1)\n`)
          await frame.locator('.visualizer-step-count', { hasText: 'Vor der' }).waitFor({ timeout: 60000 })
          await mode(name)
          const seen = await steps()
          const last = seen.at(-1).split('\n')
          assert.equal(last[last.indexOf('10') + 1], 'None', 'a line of the program: anwenden(...) ends as None')
          assert.equal(last[last.indexOf('11') + 1], "print('x')", 'print(...) keeps its text')
          assert.equal(last[last.indexOf('12') + 1], 'xs.append(1)', 'xs.append(...) keeps its text')
          assert.ok(seen.every((text) => !text.includes('[None]')), 'no tree of None alone')

          await page.evaluate((source) => window.send('run', source), anwenden)
          await frame.locator('.console').getByText('(Keine Ausgabe)').waitFor({ timeout: 60000 })
          await enterRepl(frame, "anwenden('*', 3, 4)")
          const entry = frame.locator('.repl-entry').last()
          await entry.locator('.repl-entry-visualize:not([disabled])').waitFor({ timeout: 30000 })
          assert.equal(await entry.locator('.repl-value').count(), 0, 'the console shows nothing for None')
          assert.equal(await entry.innerText().then((text) => text.replace('Visualisieren', '').trim()), ">>> anwenden('*', 3, 4)", 'nothing printed')
          await entry.locator('.repl-entry-visualize').click()
          await mode(name)
          const repl = (await steps()).map((text) => lineOf(text, "anwenden('*', 3, 4)") ?? text)
          assert.equal(repl[0], "anwenden('*', 3, 4)", 'the REPL input starts as the call')
          assert.equal(repl.at(-1).split('\n').at(-1), 'None', 'the REPL input ends as None')

          await page.evaluate((source) => window.send('test', source), anwenden)
          await frame.getByRole('button', { name: 'Beispiel visualisieren' }).click()
          await frame.locator('.visualizer-step-count', { hasText: 'Vor der' }).waitFor({ timeout: 60000 })
          await mode(name)
          const example = await steps()
          // The call ends as None, the comparison below it.
          assert.deepEqual(example.at(-1).split('\n').slice(-2), ['None', 'Erhalten: (Keine Ausgabe) · Erwartet: 12'], 'the failing example ends as None')
          assert.equal(lineOf(example[0], "anwenden('*', 3, 4)"), "anwenden('*', 3, 4)", 'the example starts as the call')
          console.log(`None of an own call, «${name}»: a line, a REPL input, a doctest example: ok`)
        } catch (error) {
          failed += 1
          console.error(`None of an own call, «${name}»: ${error.message}`)
        }
      }
      await page.close()
    }
  })
  await testCase('p37-main-module', async () => {
    // P37: the run file is __main__, in Pyodide too.
    {
      const page = await openEmbed({})
      const frame = page.frameLocator('#embed')
      try {
        await page.evaluate((source) => window.send('run', source), 'x = 2\nimport __main__\nprint("x ist", __main__.x)\nif __name__ == "__main__":\n    print("als Programm")\n')
        await frame.locator('.console').getByText('als Programm').waitFor({ timeout: 60000 })
        assert.match(await consoleText(frame), /x ist 2/, 'after a Run')
        await enterRepl(frame, 'y = 5')
        await enterRepl(frame, '__main__.y * 10')
        await frame.locator('.console').getByText('50', { exact: true }).waitFor({ timeout: 30000 })
        console.log('__main__: the run file and the REPL: ok')
      } catch (error) {
        failed += 1
        console.error(error.message)
        console.error('console:', JSON.stringify(await consoleText(frame).catch(() => '?')))
      }
      await page.close()
    }
  })
  await testCase('p75-one-step-functions', async () => {
    // P75: the program's functions marked "# Visualizer: in einem Schritt"
    // directly above their "def" are evaluated in one step, as a library
    // function: no box, its call one step to its value. «⋯ Optionen» lists
    // the program's functions under «Schritt für Schritt», the marked ones
    // unticked; ticking one brings its steps back, unticking one takes them
    // away, and the step shown stays in the same call. Etappe 5, slide 5,
    // in «Ersetzung» and «Kasten», with and without trees.
    const mark = '# Visualizer: in einem Schritt\n'
    const slide5 = 'from parser import ist_liste\n\ndef ist_ausgewertet(baum):\n    if ist_liste(baum):\n        return False\n    else:\n        return True\n\ndef operator_anwenden(op, x, y):\n    if op == "+":\n        return x + y\n    if op == "*":\n        return x * y\n\ndef auswerten(baum):\n    if ist_ausgewertet(baum):\n        return baum\n    return operator_anwenden(baum[0], auswerten(baum[1]), auswerten(baum[2]))\n\nauswerten([\'+\', 2, [\'*\', 3, 4]])\n'
    const marked = slide5.replace('def ist_ausgewertet', `${mark}def ist_ausgewertet`).replace('def operator_anwenden', `${mark}def operator_anwenden`)
    const parser = 'def ist_liste(x):\n    return isinstance(x, list)\n'
    const visualize = async (page, frame, source) => {
      const files = [{ path: 'main.py', source }, { path: 'parser.py', source: parser }]
      // A new trace: its steps differ in number from the one shown.
      const before = await frame.locator('.visualizer-scrubber').getAttribute('max', { timeout: 1000 }).catch(() => null)
      await page.evaluate((files) => document.querySelector('#embed').contentWindow.postMessage({ type: 'glpython:visualize', version: 4, source: files[0].source, files, mainFile: 'main.py', mode: 'eval' }, location.origin), files)
      await frame.locator(before === null ? '.visualizer-scrubber' : `.visualizer-scrubber:not([max="${before}"])`).waitFor({ timeout: 60000 })
      await frame.locator('.visualizer-step-count').filter({ hasText: 'Vor der Ausführung' }).waitFor({ timeout: 60000 })
    }
    const steps = async (frame) => Number(await frame.locator('.visualizer-scrubber').getAttribute('max')) + 1
    const menu = async (frame) => {
      await frame.getByRole('button', { name: 'Optionen' }).click()
      const group = frame.getByRole('group', { name: 'Schritt für Schritt' })
      const entries = await group.getByRole('menuitemcheckbox').evaluateAll((items) => items.map((item) => [item.textContent, item.getAttribute('aria-checked') === 'true']))
      await frame.getByRole('menuitemcheckbox', { name: 'Schritte animieren' }).press('Escape')
      return entries
    }
    // Ticks or unticks a function and waits for the steps traced again.
    const choose = async (frame, name, before) => {
      await frame.getByRole('button', { name: 'Optionen' }).click()
      await frame.getByRole('group', { name: 'Schritt für Schritt' }).getByRole('menuitemcheckbox', { name }).click()
      await frame.getByRole('menuitemcheckbox', { name: 'Schritte animieren' }).press('Escape')
      await frame.locator(`.visualizer-scrubber:not([max="${before - 1}"])`).waitFor({ timeout: 60000 })
    }
    const helperBoxes = (frame) => frame.locator(`${shown}:not(.frame-box--root)`).evaluateAll((boxes) => boxes.filter((box) => !box.textContent.includes('def auswerten')).length)
    // The boxes drawn for the step, not the ghosts of boxes just closed.
    const shown = '.visualizer-view > .visualizer-canvas .frame-box:not(.visual-closing-box-ghost .frame-box)'
    const currentBaum = (frame) => frame.locator(`${shown}.frame-box--current > .frame-vars .locals-row[data-name="baum"]`).innerText()
    const counts = {}
    for (const view of ['Ersetzung', 'Kasten', 'Baum', 'Kasten mit Bäumen']) {
      const label = `one step: slide 5 in «${view}»`
      const page = await openEmbed({}, '?features=visualize,listtree,tree&cap=900')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const frame = page.frameLocator('#embed')
      try {
        await visualize(page, frame, slide5)
        await showView(frame, view)
        const plain = await steps(frame)
        assert.deepEqual(await menu(frame), [['ist_ausgewertet', true], ['operator_anwenden', true], ['auswerten', true]], 'unmarked: every function stepped through')
        await visualize(page, frame, marked)
        const oneStep = await steps(frame)
        assert.deepEqual(await menu(frame), [['ist_ausgewertet', false], ['operator_anwenden', false], ['auswerten', true]], 'marked: the helpers unticked')
        assert.ok(oneStep < plain, `fewer steps with the helpers in one step (${oneStep} of ${plain})`)
        // No step shows a helper's box.
        const next = frame.getByRole('button', { name: 'Nächster Schritt' })
        let boxes = 0
        for (;;) {
          boxes += await helperBoxes(frame)
          if (!(await next.isEnabled())) break
          await next.click()
        }
        assert.equal(boxes, 0, 'no box of a helper')
        // In the third call of auswerten (baum = ['*', 3, 4]), a few steps in:
        // ticking ist_ausgewertet keeps that call.
        await frame.getByRole('button', { name: 'Erster Schritt' }).click()
        let guard = 0
        while (!(await frame.locator(`${shown}.frame-box--current > .frame-vars .locals-row[data-name="baum"]`).count()) || await currentBaum(frame) !== "baum\n['*', 3, 4]") {
          await next.click()
          if ((guard += 1) > oneStep) throw new Error('never in the call with [\'*\', 3, 4]')
        }
        await next.click()
        await next.click()
        const baum = await currentBaum(frame)
        const step = Number(await frame.locator('.visualizer-scrubber').getAttribute('value'))
        await choose(frame, 'ist_ausgewertet', oneStep)
        const ticked = await steps(frame)
        assert.ok(ticked > oneStep, `ticked: its steps back (${ticked} of ${oneStep})`)
        // P76.1: ist_ausgewertet's five calls bring 6 steps each back.
        if (view === 'Kasten') assert.equal(ticked, 75, 'ticked in «Kasten»: 75 steps')
        assert.equal(await currentBaum(frame), baum, 'ticked: still in the same call of auswerten')
        assert.ok(Number(await frame.locator('.visualizer-scrubber').getAttribute('value')) > step, 'ticked: further on, by its steps')
        await choose(frame, 'operator_anwenden', ticked)
        assert.equal(await steps(frame), plain, 'both ticked: as without the marks')
        assert.equal(await currentBaum(frame), baum, 'both ticked: still in the same call of auswerten')
        // Unticking auswerten too: the whole call is one step.
        await choose(frame, 'auswerten', plain)
        const whole = await steps(frame)
        // It was in the call: now at its one step, near the end.
        assert.ok(Number(await frame.locator('.visualizer-scrubber').getAttribute('value')) >= whole - 2, 'auswerten in one step: at its step')
        if (await frame.getByRole('button', { name: 'Letzter Schritt' }).isEnabled()) await frame.getByRole('button', { name: 'Letzter Schritt' }).click()
        assert.equal(await frame.locator(`${shown}:not(.frame-box--root)`).count(), 0, 'auswerten in one step: no box')
        counts[view] = [plain, oneStep, whole]
        console.log(`${label}: ok (${plain} steps, with the helpers marked ${oneStep}, with auswerten too ${whole})`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
    // An error in a function evaluated in one step: at its call.
    {
      const label = 'one step: an error at the call'
      const page = await openEmbed({}, '?features=visualize,listtree,tree&cap=900')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const frame = page.frameLocator('#embed')
      try {
        await visualize(page, frame, `${mark}def kehrwert(x):\n    return hilfe(x)\n\ndef hilfe(x):\n    return 1 / x\n\nprint(kehrwert(0))\n`)
        await showView(frame, 'Kasten')
        await frame.getByRole('button', { name: 'Letzter Schritt' }).click()
        assert.equal(await frame.locator('.visual-error-message').first().innerText(), 'ZeroDivisionError: division by zero', 'the error')
        assert.equal(await frame.locator(`${shown}:not(.frame-box--root)`).count(), 0, 'no box')
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
  })
  // The one-step cases' helpers (P76-P78).
  const mark = '# Visualizer: in einem Schritt\n'
  // Waits for the new program's code in the view (with or without the
  // mark): two programs may have as many steps.
  const visualize = async (page, frame, source) => {
    await page.evaluate((source) => document.querySelector('#embed').contentWindow.postMessage({ type: 'glpython:visualize', version: 4, source, files: [{ path: 'main.py', source }], mainFile: 'main.py', mode: 'eval' }, location.origin), source)
    const firstLine = source.split('\n').find((line) => line.startsWith('def '))
    const lastLine = source.trimEnd().split('\n').at(-1)
    for (let waited = 0; ; waited += 100) {
      const text = await frame.locator('.visualizer-view > .visualizer-canvas').innerText({ timeout: 60000 }).catch(() => '')
      const count = await frame.locator('.visualizer-step-count').innerText().catch(() => '')
      if (text.includes(firstLine) && text.includes(lastLine) && text.includes(mark.trim()) === source.includes(mark) && count.includes('Vor der Ausführung')) break
      if (waited > 60000) throw new Error(`not visualized: ${lastLine}`)
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  const peek = (frame) => frame.locator('#glp-one-step-peek')
  const trigger = (frame) => frame.locator('.visualizer-view > .visualizer-canvas [data-one-step]').first()
  const away = async (page, frame) => {
    await page.mouse.move(0, 0)
    await frame.locator('.visualizer-globals-peek').waitFor({ state: 'detached', timeout: 5000 })
  }
  const last = async (frame) => {
    const button = frame.getByRole('button', { name: 'Letzter Schritt' })
    if (await button.isEnabled()) await button.click()
  }
  await testCase('p76-one-step-inside', async () => {
    // P76: the step of a call evaluated in one step opens what happened
    // inside, as the footer's entries open a definition (hover, tap, focus):
    // after an error the boxes from that call down to the error, at the
    // moment of the error, one inside the other; what it printed. Nothing
    // shows until it is opened. And the menu's functions are indented
    // under «Schritt für Schritt».
    const sources = {
      kehrwert: `${mark}def kehrwert(x):\n    return 1 / x\n\ndef summe_kehrwerte(a, b):\n    return kehrwert(a) + kehrwert(b)\n\nprint(summe_kehrwerte(2, 0))\n`,
      countdown: `${mark}def countdown(n):\n    return 10 / n + countdown(n - 1)\n\ncountdown(3)\n`,
      nested: `${mark}def aussen(x):\n    return innen(x) + 1\n\n${mark}def innen(x):\n    return 1 / x\n\naussen(0)\n`,
      // The instructor's blocks (P77): 5 fails in the fourth call (n = 2),
      // 6 prints twice and returns None, 7 ends in a RecursionError.
      fakultaet: `${mark}def fakultaet(n):\n    if n == 0:\n        return 1\n    return n / (n - 2) * fakultaet(n - 1)\n\nfakultaet(5)\n`,
      printing: `${mark}def melden(name):\n    print("Hallo", name)\n    print("Tschüss", name)\n\n${mark}def doppelt(x):\n    return 2 * x\n\nmelden("Ada")\ndoppelt(4)\n`,
      deep: `${mark}def countdown(n):\n    return countdown(n - 1)\n\nstart = 5\ncountdown(start)\n`,
    }
    // The boxes in the opened box: [function, variables, the failing line].
    const boxes = (frame) => peek(frame).locator('.frame-box').evaluateAll((all) => all.map((box) => [
      box.querySelector('.frame-code')?.textContent.match(/def (\w+)/)?.[1],
      [...box.querySelectorAll(':scope > .frame-vars .locals-row')].map((row) => row.innerText.replace('\n', ' = ')).join(', '),
      box.querySelector(':scope > .frame-code > .visual-error-line')?.innerText.trim() ?? null,
      box.parentElement.closest('.frame-box') !== null,
    ]))

    // On the Mac: hovering opens it, leaving closes it, as the footer's.
    {
      const label = 'one step inside: an error, hovering'
      const page = await openEmbed({}, '?features=visualize,listtree,tree,export&cap=900')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const frame = page.frameLocator('#embed')
      try {
        // The menu (P76.2): the functions indented under «Schritt für
        // Schritt», «Kommentare» outside; every item as high as before.
        await visualize(page, frame, sources.kehrwert)
        await frame.getByRole('button', { name: 'Optionen' }).click()
        const checkLeft = (item) => item.locator('.visualizer-options-check').evaluate((box) => box.getBoundingClientRect().left)
        const functionItem = frame.getByRole('group', { name: 'Schritt für Schritt' }).getByRole('menuitemcheckbox', { name: 'kehrwert', exact: true })
        const comments = frame.getByRole('menuitemcheckbox', { name: 'Kommentare' })
        const indent = await checkLeft(functionItem) - await checkLeft(comments)
        assert.ok(indent >= 16 && indent <= 28, `the functions indented (${indent}px)`)
        const heading = await frame.locator('.visualizer-options-heading').evaluate((element) => element.getBoundingClientRect().left + parseFloat(getComputedStyle(element).paddingLeft))
        assert.ok(await checkLeft(functionItem) > heading, 'the checkboxes right of the heading\'s text')
        assert.equal(await functionItem.evaluate((item) => item.offsetHeight), await comments.evaluate((item) => item.offsetHeight), 'a function as high as «Kommentare»')
        await comments.press('Escape')

        // kehrwert(0) from summe_kehrwerte(2, 0): x = 0 and the failing line.
        await showView(frame, 'Kasten')
        await last(frame)
        assert.equal(await peek(frame).count(), 0, 'nothing open at first')
        assert.equal(await trigger(frame).innerText(), 'kehrwert(0)', 'the failing call opens it')
        assert.equal(await frame.locator('.visualizer-view .visualizer-one-step-peek, .visualizer-view .visualizer-one-step-frames').count(), 0, 'nothing drawn in the view for it')
        await trigger(frame).hover()
        await peek(frame).waitFor({ timeout: 5000 })
        assert.deepEqual(await boxes(frame), [['kehrwert', 'x = 0', 'return 1 / 0', false]], 'kehrwert\'s box at the error')
        assert.match(await peek(frame).innerText(), /ZeroDivisionError: division by zero/, 'with the error')
        await away(page, frame)
        // The footer's entry behaves the same way.
        await frame.locator('.visualizer-globals .locals-row[data-name="kehrwert"]').hover()
        await frame.locator('.visualizer-globals-peek').waitFor({ timeout: 5000 })
        await away(page, frame)
        // Focus opens it too.
        await trigger(frame).focus()
        await peek(frame).waitFor({ timeout: 5000 })
        await trigger(frame).press('Escape')
        await peek(frame).waitFor({ state: 'detached', timeout: 5000 })
        // Only on that step.
        await frame.getByRole('button', { name: 'Vorheriger Schritt' }).click()
        assert.equal(await frame.locator('.visualizer-view > .visualizer-canvas [data-one-step]').count(), 0, 'not on the step before')

        // In every view, the same boxes.
        for (const view of ['Ersetzung', 'Baum', 'Kasten mit Bäumen']) {
          await showView(frame, view)
          await last(frame)
          await away(page, frame)
          await trigger(frame).hover()
          await peek(frame).waitFor({ timeout: 5000 })
          assert.deepEqual(await boxes(frame), [['kehrwert', 'x = 0', 'return 1 / 0', false]], `the box in «${view}»`)
        }
        await away(page, frame)

        // The stack: countdown(3) fails at depth 4, its four boxes nested.
        await visualize(page, frame, sources.countdown)
        await showView(frame, 'Kasten')
        await last(frame)
        await trigger(frame).hover()
        await peek(frame).waitFor({ timeout: 5000 })
        assert.deepEqual(await boxes(frame), [
          ['countdown', 'n = 3', null, false], ['countdown', 'n = 2', null, true], ['countdown', 'n = 1', null, true],
          ['countdown', 'n = 0', 'return 10 / 0 + countdown(n - 1)', true],
        ], 'four boxes, one in the other, the innermost failing')
        assert.equal(await peek(frame).locator('.frame-box .frame-box .frame-box .frame-box').count(), 1, 'nested in call order')
        await away(page, frame)
        // A marked function failing in another marked one: both boxes.
        await visualize(page, frame, sources.nested)
        await last(frame)
        await trigger(frame).hover()
        await peek(frame).waitFor({ timeout: 5000 })
        assert.deepEqual(await boxes(frame), [['aussen', 'x = 0', null, false], ['innen', 'x = 0', 'return 1 / 0', true]], 'aussen with innen inside')
        await away(page, frame)

        // P77.1: the failing line as at the error, the same text as the
        // visualizer's own error step with the function stepped through
        // («Kasten», the box of the failing call).
        const ownErrorLine = async (source) => {
          await visualize(page, frame, source.replaceAll(mark, ''))
          await showView(frame, 'Kasten')
          await last(frame)
          return (await frame.locator('.visualizer-view > .visualizer-canvas .frame-box--current > .frame-code > .visual-error-line').innerText()).trim()
        }
        for (const [name, want] of [['kehrwert', 'return 1 / 0'], ['fakultaet', 'return 2 / 0 * fakultaet(n - 1)']]) {
          const own = await ownErrorLine(sources[name])
          assert.equal(own, want, `${name} stepped through: the error step's line`)
          await visualize(page, frame, sources[name])
          for (const view of ['Kasten', 'Ersetzung', 'Baum', 'Kasten mit Bäumen']) {
            await showView(frame, view)
            await last(frame)
            await away(page, frame)
            await trigger(frame).hover()
            await peek(frame).waitFor({ timeout: 5000 })
            const failing = (await boxes(frame)).at(-1)
            assert.equal(failing[2], own, `${name} in «${view}»: the failing line as at the error`)
            assert.equal(await peek(frame).locator('.frame-box--current .visual-error-node').count() > 0, true, `${name} in «${view}»: the failing part underlined`)
          }
          await away(page, frame)
        }
        // The pending lines of the outer frames as «Kasten» shows them.
        await trigger(frame).hover()
        await peek(frame).waitFor({ timeout: 5000 })
        const pendingLines = await peek(frame).locator('.frame-box').evaluateAll((all) => all.map((box) => {
          const line = [...box.querySelectorAll(':scope > .frame-code > .frame-line')].find((element) => element.textContent.includes('return') && element.querySelector('.frame-child-zone'))
          if (!line) return null
          const copy = line.cloneNode(true)
          for (const child of copy.querySelectorAll('.frame-child-zone')) child.remove()
          return copy.textContent.trim()
        }))
        assert.deepEqual(pendingLines, ['return 1.6666666666666667 *', 'return 2.0 *', 'return 3.0 *', null], 'fakultaet: the outer lines with their values, the call a box')
        await away(page, frame)

        // P77.4: a deep stack - the 3 outer boxes, «… n weitere Aufrufe von
        // countdown(…) …» and the innermost box, scrolled into view.
        await visualize(page, frame, sources.deep)
        await showView(frame, 'Kasten')
        await last(frame)
        const started = Date.now()
        await trigger(frame).hover()
        await peek(frame).waitFor({ timeout: 5000 })
        assert.ok(Date.now() - started < 3000, `the deep stack opens at once (${Date.now() - started} ms)`)
        const marker = await peek(frame).locator('.frame-collapsed-calls-label').innerText()
        const hidden = Number(marker.match(/(\d+) weitere Aufrufe von countdown\(…\)/)?.[1])
        assert.ok(hidden > 100, `the hidden calls counted: «${marker}»`)
        assert.equal(await peek(frame).locator('.frame-box').count(), 4, 'three outer boxes and the innermost')
        assert.match(await peek(frame).innerText(), /RecursionError/, 'the innermost with the error')
        const inView = await peek(frame).evaluate((box) => {
          const inner = box.querySelector('.frame-box--current .visual-error-node').getBoundingClientRect()
          const outer = box.getBoundingClientRect()
          return inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom
        })
        assert.ok(inView, 'the failing line in view')
        await away(page, frame)

        // P77.2/3: what melden("Ada") printed opens from its None on every
        // step that shows it, in every view; doppelt(4) opens nothing.
        await visualize(page, frame, sources.printing)
        const next = frame.getByRole('button', { name: 'Nächster Schritt' })
        const none = frame.locator('.visualizer-view > .visualizer-canvas').getByText('None', { exact: true })
        for (const view of ['Kasten', 'Ersetzung', 'Baum', 'Kasten mit Bäumen']) {
          await showView(frame, view)
          if (await frame.getByRole('button', { name: 'Erster Schritt' }).isEnabled()) await frame.getByRole('button', { name: 'Erster Schritt' }).click()
          let hovered = 0
          for (let more = true; more; more = await next.isEnabled() && (await next.click(), true)) {
            const triggers = await frame.locator('.visualizer-view > .visualizer-canvas [data-one-step]').evaluateAll((all) => all.map((element) => element.textContent))
            assert.ok(triggers.every((text) => text === 'None'), `«${view}»: only melden's None opens something (${triggers})`)
            if (!(await none.count())) continue
            await away(page, frame)
            await none.first().hover()
            await peek(frame).waitFor({ timeout: 5000 })
            assert.equal(await peek(frame).innerText(), 'Wirkung\nAusgegeben:\nHallo Ada\nTschüss Ada', `«${view}»: «Wirkung», «Ausgegeben:» and the two lines`)
            hovered += 1
          }
          await away(page, frame)
          assert.ok(hovered >= 2, `«${view}»: hovered on ${hovered} steps`)
        }
        // A failing call that printed: the boxes first, then «Wirkung».
        await visualize(page, frame, `${mark}def f(x):\n    print("vorher")\n    return 1 / x\n\nf(0)\n`)
        await last(frame)
        await trigger(frame).hover()
        await peek(frame).waitFor({ timeout: 5000 })
        assert.match(await peek(frame).innerText(), /^def f\(x=0\):[^]*ZeroDivisionError: division by zero[^]*\nWirkung\nAusgegeben:\nvorher$/, 'the error boxes, then «Wirkung»')
        await away(page, frame)
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
    // On an iPad: a tap opens it, another tap closes it, as the footer's.
    {
      const label = 'one step inside: an error, tapping'
      const page = await openEmbed({}, '?features=visualize,listtree,tree&cap=900', 760, origin, { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const frame = page.frameLocator('#embed')
      try {
        await visualize(page, frame, sources.kehrwert)
        await showView(frame, 'Kasten')
        await last(frame)
        // A second tap on the trigger, where the open box doesn't cover it
        // (the box starts at the point tapped).
        const tapAgain = async (locator) => {
          const position = await locator.evaluate((element) => {
            const rect = element.getBoundingClientRect()
            for (const fy of [0.15, 0.85, 0.5]) for (const fx of [0.1, 0.5, 0.9]) {
              const x = rect.left + rect.width * fx
              const y = rect.top + rect.height * fy
              if (element.contains(document.elementFromPoint(x, y))) return { x: x - rect.left, y: y - rect.top }
            }
            return null
          })
          assert.ok(position, 'the trigger not covered whole')
          await locator.tap({ position })
        }
        const entry = frame.locator('.visualizer-globals .locals-row[data-name="kehrwert"]')
        const footerPeek = frame.locator('.visualizer-globals-peek:not(#glp-one-step-peek)')
        await entry.tap()
        await footerPeek.waitFor({ timeout: 5000 })
        await tapAgain(entry)
        await footerPeek.waitFor({ state: 'detached', timeout: 5000 })
        await trigger(frame).tap()
        await peek(frame).waitFor({ timeout: 5000 })
        assert.deepEqual(await boxes(frame), [['kehrwert', 'x = 0', 'return 1 / 0', false]], 'kehrwert\'s box at the error')
        await tapAgain(trigger(frame))
        await peek(frame).waitFor({ state: 'detached', timeout: 5000 })
        // A tap elsewhere closes it, as the footer's.
        await trigger(frame).tap()
        await peek(frame).waitFor({ timeout: 5000 })
        await frame.locator('.visualizer-bar').tap({ position: { x: 5, y: 5 } })
        await peek(frame).waitFor({ state: 'detached', timeout: 5000 })
        // melden("Ada")'s None opens by tap on the steps after its own too.
        await visualize(page, frame, sources.printing)
        await last(frame)
        await frame.locator('.visualizer-view > .visualizer-canvas').getByText('None', { exact: true }).tap()
        await peek(frame).waitFor({ timeout: 5000 })
        assert.equal(await peek(frame).innerText(), 'Wirkung\nAusgegeben:\nHallo Ada\nTschüss Ada', 'tapped on the last step')
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
  })
  await testCase('p78-one-step-effect-recursion', async () => {
    // P78.1: a call in one step that printed and failed: its boxes scroll
    // to the error, «Wirkung» stays below them, so one hover shows both.
    // P78.2: «Rekursion zu tief» at the innermost line for a
    // RecursionError, for no other error.
    const sources = {
      printing: `${mark}def f(x):\n    print("vorher")\n    return 1 / x\n\nf(0)\n`,
      deepPrinting: `${mark}def f(n):\n    if n == 0:\n        print("am Ende")\n    return 1 / n + f(n - 1)\n\nf(6)\n`,
      kehrwert: `${mark}def kehrwert(x):\n    return 1 / x\n\ndef summe_kehrwerte(a, b):\n    return kehrwert(a) + kehrwert(b)\n\nprint(summe_kehrwerte(2, 0))\n`,
      deep: `${mark}def countdown(n):\n    return countdown(n - 1)\n\nstart = 5\ncountdown(start)\n`,
    }
    // The error's message and every line of «Wirkung» inside the box's
    // visible area, the box itself not scrolled.
    const bothShown = (frame, printed) => peek(frame).evaluate((box, printed) => {
      const inside = (element, area) => { const rect = element.getBoundingClientRect(); const outer = area.getBoundingClientRect(); return rect.height > 0 && rect.top >= outer.top - 0.5 && rect.bottom <= outer.bottom + 0.5 }
      const frames = box.querySelector('.visualizer-one-step-frames')
      const effect = box.querySelector('.visualizer-one-step-effect')
      return {
        message: inside(box.querySelector('.frame-box--current .visual-error-message'), frames) && inside(box.querySelector('.frame-box--current .visual-error-message'), box),
        effect: effect !== null && inside(effect, box) && effect.scrollHeight <= effect.clientHeight + 0.5,
        text: effect?.innerText,
        boxScrolled: box.scrollTop !== 0,
        printed,
      }
    }, printed)
    const check = async (frame, printed, where) => {
      const shown = await bothShown(frame, printed)
      assert.ok(shown.message, `${where}: the error in sight`)
      assert.ok(shown.effect, `${where}: «Wirkung» in sight`)
      assert.equal(shown.text, `Wirkung\nAusgegeben:\n${printed}`, `${where}: «Wirkung» and what was printed`)
      assert.equal(shown.boxScrolled, false, `${where}: the box itself not scrolled`)
    }
    const deepPrinted = 'am Ende'
    {
      const label = 'one step: «Wirkung» stays in sight, hovering'
      const page = await openEmbed({}, '?features=visualize,listtree,tree&cap=900')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const frame = page.frameLocator('#embed')
      try {
        for (const [name, printed] of [['printing', 'vorher'], ['deepPrinting', deepPrinted]]) {
          await visualize(page, frame, sources[name])
          for (const view of ['Kasten', 'Ersetzung', 'Baum', 'Kasten mit Bäumen']) {
            await showView(frame, view)
            await last(frame)
            await away(page, frame)
            await trigger(frame).hover()
            await peek(frame).waitFor({ timeout: 5000 })
            await check(frame, printed, `${name} in «${view}»`)
          }
          await away(page, frame)
        }
        // The deep one needs the scrolling: its boxes are taller than their part.
        await trigger(frame).hover()
        await peek(frame).waitFor({ timeout: 5000 })
        assert.ok(await peek(frame).locator('.visualizer-one-step-frames').evaluate((part) => part.scrollHeight > part.clientHeight && part.scrollTop > 0), 'the deep boxes scrolled within their part')
        await away(page, frame)

        // P78.2: block 7 has the note at the innermost line, in every view;
        // block 4 (ZeroDivisionError) has none.
        await visualize(page, frame, sources.deep)
        for (const view of ['Kasten', 'Ersetzung', 'Baum', 'Kasten mit Bäumen']) {
          await showView(frame, view)
          await last(frame)
          await away(page, frame)
          await trigger(frame).hover()
          await peek(frame).waitFor({ timeout: 5000 })
          const notes = await peek(frame).locator('.visual-error-line-note').evaluateAll((all) => all.map((note) => [note.innerText, note.closest('.frame-line').classList.contains('visual-error-line'), note.closest('.frame-box').classList.contains('frame-box--current')]))
          assert.deepEqual(notes, [['Rekursion zu tief', true, true]], `countdown in «${view}»: the note at the innermost line`)
          assert.ok(await peek(frame).locator('.visual-error-line-note').evaluate((note) => { const rect = note.getBoundingClientRect(); const box = note.closest('#glp-one-step-peek').getBoundingClientRect(); return rect.left >= box.left && rect.right <= box.right && rect.top >= box.top && rect.bottom <= box.bottom }), `countdown in «${view}»: the note in sight`)
        }
        await away(page, frame)
        await visualize(page, frame, sources.kehrwert)
        await showView(frame, 'Kasten')
        await last(frame)
        await trigger(frame).hover()
        await peek(frame).waitFor({ timeout: 5000 })
        assert.equal(await peek(frame).locator('.visual-error-line-note').count(), 0, 'kehrwert: no note for a ZeroDivisionError')
        assert.equal(await frame.locator('.visual-error-line-note').count(), 0, 'nor anywhere else')
        await away(page, frame)
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
    {
      const label = 'one step: «Wirkung» stays in sight, tapping'
      const page = await openEmbed({}, '?features=visualize,listtree,tree&cap=900', 760, origin, { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const frame = page.frameLocator('#embed')
      try {
        for (const [name, printed] of [['printing', 'vorher'], ['deepPrinting', deepPrinted]]) {
          await visualize(page, frame, sources[name])
          await showView(frame, 'Kasten')
          await last(frame)
          await trigger(frame).tap()
          await peek(frame).waitFor({ timeout: 5000 })
          await check(frame, printed, `${name}, tapped`)
          await frame.locator('.visualizer-bar').tap({ position: { x: 5, y: 5 } })
          await peek(frame).waitFor({ state: 'detached', timeout: 5000 })
        }
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
  })
  await testCase('p79-recursion-note-error-step', async () => {
    // P79: a recursion stepped through that ends in a RecursionError has
    // «Rekursion zu tief» at the end of the innermost failing line of the
    // visualizer's own error step, in every view; no other error has it.
    const label = 'the error step: «Rekursion zu tief»'
    const page = await openEmbed({}, '?features=visualize,listtree,tree&cap=900')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const frame = page.frameLocator('#embed')
    const notes = () => frame.locator('.visualizer-view > .visualizer-canvas .visual-error-line-note').evaluateAll((all) => all.map((note) => {
      const line = note.closest('.frame-line')
      const box = line.getBoundingClientRect()
      const rect = note.getBoundingClientRect()
      return [note.innerText, line.classList.contains('visual-error-line'), line.querySelector('.visual-error-node') !== null, Math.abs(rect.top + rect.height / 2 - (box.top + box.height / 2)) < box.height / 2]
    }))
    try {
      // Block 7 with countdown stepped through (unticked in the menu).
      await visualize(page, frame, `def countdown(n):\n    return countdown(n - 1)\n\nstart = 5\ncountdown(start)\n`)
      for (const view of ['Kasten', 'Ersetzung', 'Baum', 'Kasten mit Bäumen']) {
        await showView(frame, view)
        await last(frame)
        assert.deepEqual(await notes(), [['Rekursion zu tief', true, true, true]], `countdown in «${view}»: the note at the failing line`)
        assert.match(await frame.locator('.visualizer-view').innerText(), /Die Funktion ruft sich immer wieder selbst auf/, `countdown in «${view}»: the hint stays`)
        await frame.getByRole('button', { name: 'Vorheriger Schritt' }).click()
        assert.equal((await notes()).length, 0, `countdown in «${view}»: not before the error step`)
      }
      // Block 4, its error step: no note, with kehrwert marked or not.
      for (const source of [`${mark}def kehrwert(x):\n    return 1 / x\n\ndef summe_kehrwerte(a, b):\n    return kehrwert(a) + kehrwert(b)\n\nprint(summe_kehrwerte(2, 0))\n`, `def kehrwert(x):\n    return 1 / x\n\ndef summe_kehrwerte(a, b):\n    return kehrwert(a) + kehrwert(b)\n\nprint(summe_kehrwerte(2, 0))\n`]) {
        await visualize(page, frame, source)
        for (const view of ['Kasten', 'Ersetzung', 'Baum', 'Kasten mit Bäumen']) {
          await showView(frame, view)
          await last(frame)
          assert.match(await frame.locator('.visualizer-view').innerText(), /ZeroDivisionError/, `kehrwert in «${view}»: at the error`)
          assert.equal((await notes()).length, 0, `kehrwert in «${view}»: no note`)
        }
      }
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
    await page.close()
  })
  await testCase('p80-scopes-closures', async () => {
    // P80: `global`, closures and `nonlocal` give Python's result in every
    // view; in «Kasten» the globals footer follows a global assigned in a
    // function, and an inner function's box lists the enclosing variables
    // it uses after its own, «aus <function>» in their rows.
    const label = 'scopes: global, closures, nonlocal'
    const page = await openEmbed({}, '?features=visualize,listtree,tree&cap=900')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const frame = page.frameLocator('#embed')
    const programs = {
      counter: ['n = 0\ndef counter():\n    global n\n    n = n + 1\n    print(n)\n\ncounter()\ncounter()\ncounter()\n', '1\n2\n3'],
      closure: ["def outer_function(x):\n    # Outer function: takes 'x' and defines inner_function\n    def inner_function(y):\n        return x + y  # 'x' is remembered from outer_function\n    return inner_function  # Returns inner function (closure)\n\n# Create a closure with x = 10\nclosure = outer_function(10)\n\n# Call the closure with different values of 'y'\nprint(closure(5))\nprint(closure(20))\n", '15\n30'],
      nonlocal: ['def make_counter():\n    count = 0\n    def inc():\n        nonlocal count\n        count = count + 1\n        return count\n    return inc\n\na = make_counter()\nb = make_counter()\nprint(a(), a(), a(), b())\n', '1 2 3 1'],
    }
    const next = frame.getByRole('button', { name: 'Nächster Schritt' })
    const first = async () => { const button = frame.getByRole('button', { name: 'Erster Schritt' }); if (await button.isEnabled()) await button.click() }
    const output = () => frame.locator('.output-panel pre').first().innerText()
    // Each call box's rows: [frame id, [[name, value, «aus …» or null]]].
    const boxRows = () => frame.locator('.visualizer-view > .visualizer-canvas .frame-box[data-frame-id]').evaluateAll((boxes) => boxes.filter((box) => box.querySelector(':scope > .frame-vars')).map((box) => [box.dataset.frameId, [...box.querySelectorAll(':scope > .frame-vars > .locals-row')].map((row) => [row.querySelector('.locals-name').innerText, row.querySelector('.locals-value').innerText, row.querySelector('.locals-from')?.innerText ?? null])]))
    try {
      for (const [name, [source, printed]] of Object.entries(programs)) {
        await visualize(page, frame, source)
        for (const view of ['Kasten', 'Ersetzung', 'Baum', 'Kasten mit Bäumen']) {
          await showView(frame, view)
          await last(frame)
          assert.equal((await output()).trim(), printed, `${name} in «${view}»: Python's output`)
          assert.equal(await frame.locator('.visual-error-message').count(), 0, `${name} in «${view}»: no error`)
        }
      }

      // Bug 1: n in the footer, 0 to 3, in «Kasten».
      await visualize(page, frame, programs.counter[0])
      await showView(frame, 'Kasten')
      await first()
      const shown = []
      for (let more = true; more; more = await next.isEnabled() && (await next.click(), true)) {
        const value = await frame.locator('.visualizer-globals .locals-row[data-name="n"] .locals-value').innerText().catch(() => null)
        if (value !== null && value !== '…' && shown.at(-1) !== value) shown.push(value)
      }
      assert.deepEqual(shown, ['0', '1', '2', '3'], 'counter: n in the footer')

      // Bug 2: closure(5) shows y 5, then x 10 aus outer_function.
      await visualize(page, frame, programs.closure[0])
      await showView(frame, 'Kasten')
      await first()
      const seen = []
      for (let more = true; more; more = await next.isEnabled() && (await next.click(), true)) {
        for (const [, rows] of await boxRows()) if (rows.some(([, , from]) => from)) seen.push(JSON.stringify(rows))
      }
      assert.ok(seen.includes(JSON.stringify([['y', '5', null], ['x', '10', 'aus outer_function']])), `closure(5): its rows (${[...new Set(seen)].join(' | ')})`)
      assert.ok(seen.includes(JSON.stringify([['y', '20', null], ['x', '10', 'aus outer_function']])), 'closure(20): its rows')
      const style = await (async () => {
        await first()
        for (let more = true; more; more = await next.isEnabled() && (await next.click(), true)) {
          const from = frame.locator('.locals-from').first()
          if (await from.count()) return from.evaluate((element) => ({ color: getComputedStyle(element).color, row: element.parentElement.getBoundingClientRect().height, name: element.parentElement.querySelector('.locals-name').getBoundingClientRect().height }))
        }
        return null
      })()
      assert.ok(style && style.row < style.name * 2, `«aus outer_function» in the variable's own row (${JSON.stringify(style)})`)

      // nonlocal: count aus make_counter at the end of each inc() box.
      await visualize(page, frame, programs.nonlocal[0])
      await showView(frame, 'Kasten')
      await first()
      const lastCount = new Map()
      for (let more = true; more; more = await next.isEnabled() && (await next.click(), true)) {
        for (const [frameId, rows] of await boxRows()) {
          const row = rows.find(([rowName, , from]) => rowName === 'count' && from === 'aus make_counter')
          if (row) lastCount.set(frameId, row[1])
        }
      }
      assert.deepEqual([...lastCount.values()], ['1', '2', '3', '1'], 'count aus make_counter: 1, 2, 3 for a, 1 for b')
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
    await page.close()
  })
  await testCase('p81-function-values', async () => {
    // P81: a function value reads as its name wherever a value is shown,
    // and its name opens a box (hover, tap) that tells which function it
    // is: where it was defined and what it keeps, with the values at the
    // step. And a global written in a call is visible while the call's box
    // is still there, and the call's box gets no row for it (P81 item 9).
    const label = 'function values: names and their box'
    const closure = "def outer_function(x):\n    def inner_function(y):\n        return x + y\n    return inner_function\n\nclosure = outer_function(10)\nprint(closure(5))\nprint(closure(20))\n"
    const counter = 'def make_counter():\n    count = 0\n    def inc():\n        nonlocal count\n        count = count + 1\n        return count\n    return inc\n\na = make_counter()\nb = make_counter()\nprint(a(), a(), a(), b())\n'
    const functionBox = (frame) => frame.locator('#glp-function-peek')
    // (Not in the copy of a box that closes, which fades out.)
    const names = (frame) => frame.locator('.visualizer-view > .visualizer-canvas [data-function-peek]:not(.visualizer-closing-boxes [data-function-peek])')
    const next = (frame) => frame.getByRole('button', { name: 'Nächster Schritt' })
    const first = async (frame) => { const button = frame.getByRole('button', { name: 'Erster Schritt' }); if (await button.isEnabled()) await button.click() }
    {
      const page = await openEmbed({}, '?features=visualize,listtree,tree&cap=900')
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const frame = page.frameLocator('#embed')
      try {
        // The closure: «inner_function» in place of its repr, in every view.
        await visualize(page, frame, closure)
        for (const view of ['Kasten', 'Ersetzung', 'Baum', 'Kasten mit Bäumen']) {
          await showView(frame, view)
          await first(frame)
          let named = false
          for (let more = true; more; more = await next(frame).isEnabled() && (await next(frame).click(), true)) {
            const text = await frame.locator('.visualizer-frame').innerText()
            assert.ok(!text.includes('<function'), `${view}: no repr of a function (${text})`)
            named ||= /closure = inner_function/.test(text.replace(/\s+/g, ' '))
          }
          assert.ok(named, `${view}: closure = inner_function`)
        }
        await showView(frame, 'Kasten')
        await last(frame)
        assert.equal(await frame.locator('.visualizer-globals .locals-row[data-name="closure"] .locals-value').innerText(), 'inner_function', 'the footer: the name')
        const name = names(frame).filter({ hasText: 'inner_function' }).first()
        await name.hover()
        await functionBox(frame).waitFor({ timeout: 5000 })
        assert.equal(await functionBox(frame).innerText(), 'Funktion inner_function, definiert in outer_function. Merkt sich: x = 10.', 'hovering over inner_function')
        await page.mouse.move(0, 0)
        await functionBox(frame).waitFor({ state: 'detached', timeout: 5000 })

        // The nonlocal counter: a's and b's inc keep their own count, and
        // their boxes follow it.
        await visualize(page, frame, counter)
        await showView(frame, 'Kasten')
        await first(frame)
        const seen = []
        for (let more = true; more; more = await next(frame).isEnabled() && (await next(frame).click(), true)) {
          const shown = []
          for (const element of await names(frame).filter({ hasText: /^inc$/ }).all()) {
            await element.hover({ timeout: 5000 })
            await functionBox(frame).waitFor({ timeout: 5000 })
            shown.push(await functionBox(frame).innerText())
            await page.mouse.move(0, 0)
            await functionBox(frame).waitFor({ state: 'detached', timeout: 5000 })
          }
          if (shown.length && seen.at(-1) !== shown.join(' | ')) seen.push(shown.join(' | '))
        }
        const box = (count) => `Funktion inc, definiert in make_counter. Merkt sich: count = ${count}.`
        assert.deepEqual(seen, [box(0), `${box(0)} | ${box(0)}`, `${box(1)} | ${box(0)}`, `${box(2)} | ${box(0)}`, `${box(3)} | ${box(0)}`, `${box(3)} | ${box(1)}`], 'count follows, for a and for b')

        // A global written in a call: the call's box is still there.
        await visualize(page, frame, 'n = 0\ndef counter():\n    global n\n    n = n + 1\n    print(n)\n\ncounter()\ncounter()\ncounter()\n')
        await showView(frame, 'Kasten')
        await first(frame)
        const changes = []
        let previous = null
        for (let more = true; more; more = await next(frame).isEnabled() && (await next(frame).click(), true)) {
          const value = await frame.locator('.visualizer-globals .locals-row[data-name="n"] .locals-value').innerText().catch(() => null)
          assert.equal(await frame.locator('.visualizer-view .frame-box[data-frame-id]:not([data-frame-id="0"]) .locals-row[data-name="n"]').count(), 0, `no row n in counter's box (${await frame.locator('.visualizer-step-count').innerText()})`)
          if (value !== previous && value !== '…' && previous !== null && previous !== '…') changes.push(await frame.locator('.visualizer-view .frame-box[data-frame-id]:not([data-frame-id="0"])').count())
          previous = value
        }
        assert.deepEqual(changes, [1, 1, 1], 'n changes while counter\'s box is shown')
        console.log(`${label}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${label}: ${error.message}`)
      }
      await page.close()
    }
    // On an iPad: a tap opens it, another tap or a tap elsewhere closes it.
    {
      const tapLabel = 'function values: tapping'
      const page = await openEmbed({}, '?features=visualize,listtree,tree&cap=900', 760, origin, { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })
      await page.emulateMedia({ reducedMotion: 'reduce' })
      const frame = page.frameLocator('#embed')
      try {
        await visualize(page, frame, closure)
        await showView(frame, 'Kasten')
        await last(frame)
        const name = names(frame).filter({ hasText: 'inner_function' }).first()
        // The second tap where the open box doesn't cover the name (it
        // starts at the point tapped).
        const uncovered = () => name.evaluate((element) => {
          const rect = element.getBoundingClientRect()
          for (const fy of [0.15, 0.85, 0.5]) for (const fx of [0.1, 0.5, 0.9]) {
            const x = rect.left + rect.width * fx
            const y = rect.top + rect.height * fy
            if (element.contains(document.elementFromPoint(x, y))) return { x: x - rect.left, y: y - rect.top }
          }
          return null
        })
        await name.tap()
        await functionBox(frame).waitFor({ timeout: 5000 })
        assert.equal(await functionBox(frame).innerText(), 'Funktion inner_function, definiert in outer_function. Merkt sich: x = 10.', 'tapped')
        const position = await uncovered()
        assert.ok(position, 'the name not covered whole')
        await name.tap({ position })
        await functionBox(frame).waitFor({ state: 'detached', timeout: 5000 })
        await name.tap()
        await functionBox(frame).waitFor({ timeout: 5000 })
        await frame.locator('.visualizer-bar').tap({ position: { x: 5, y: 5 } })
        await functionBox(frame).waitFor({ state: 'detached', timeout: 5000 })
        console.log(`${tapLabel}: ok`)
      } catch (error) {
        failed += 1
        console.error(`${tapLabel}: ${error.message}`)
      }
      await page.close()
    }
  })
  await testCase('p82-scope-arrows', async () => {
    // P82: arrows between scopes - a global read in a call from its footer
    // entry, a write to a global into it, a write through nonlocal into the
    // row «count … aus make_counter» - and every step looks the same
    // however it is reached: forwards, backwards, by the slider, the first
    // and last step, after a view option.
    const label = 'arrows between scopes, steps however reached'
    const programs = {
      local: 'def f(x):\n    n = 3\n    return x * n\n\nprint(f(3))\n',
      counter: 'n = 0\ndef counter():\n    global n\n    n = n + 1\n    print(n)\n\ncounter()\ncounter()\ncounter()\n',
      closure: 'def outer_function(x):\n    def inner_function(y):\n        return x + y\n    return inner_function\n\nclosure = outer_function(10)\nprint(closure(5))\nprint(closure(20))\n',
      nonlocal: 'def make_counter():\n    count = 0\n    def inc():\n        nonlocal count\n        count = count + 1\n        return count\n    return inc\n\na = make_counter()\nb = make_counter()\nprint(a(), a(), a(), b())\n',
    }
    const page = await openEmbed({}, '?features=visualize,listtree,tree&cap=900')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const frame = page.frameLocator('#embed')
    const button = (name) => frame.getByRole('button', { name })
    // A step as drawn: its arrows (each end in the canvas's coordinates,
    // and where it ends: the footer, a variable row or the code), the
    // view's and the footer's text, the next step's mark.
    const drawn = () => frame.locator('.visualizer-frame').evaluate((root) => {
      const canvas = root.querySelector('.visualizer-view > .visualizer-canvas').getBoundingClientRect()
      const frameRect = root.getBoundingClientRect()
      const arrows = [...root.querySelectorAll('svg.visualizer-connectors > path:not(.visual-flight-arrow)')].map((path) => {
        const shift = path.closest('.visualizer-connectors--frame') ? [frameRect.left - canvas.left, frameRect.top - canvas.top] : [0, 0]
        const numbers = path.getAttribute('d').match(/-?\d+(\.\d+)?/g).map(Number)
        const [x1, y1, x2, y2] = [numbers[0] + shift[0], numbers[1] + shift[1], numbers.at(-2) + shift[0], numbers.at(-1) + shift[1]]
        // What an end touches: a variable row (in the footer or a box), or
        // the code - looked for a few pixels around it.
        const at = (x, y) => {
          let code = false
          for (const [dx, dy] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3], [3, 3], [-3, -3], [3, -3], [-3, 3]]) {
            const elements = document.elementsFromPoint(x + dx + canvas.left, y + dy + canvas.top)
            const row = elements.map((e) => e.closest('.locals-row')).find(Boolean)
            if (row) return `${row.closest('.visualizer-globals') ? 'footer' : 'row'}:${row.dataset.name}`
            code ||= elements.some((e) => e.closest('.frame-line'))
          }
          return code ? 'code' : '?'
        }
        return `${at(x1, y1)}->${at(x2, y2)} ${Math.round(x1)},${Math.round(y1)},${Math.round(x2)},${Math.round(y2)}`
      }).sort()
      // (Not what fades or flies out of the step before.)
      const transient = [...root.querySelectorAll('.visualizer-closing-boxes, .visualizer-flights')]
      for (const element of transient) element.style.display = 'none'
      const view = root.querySelector('.visualizer-view > .visualizer-canvas').innerText
      for (const element of transient) element.style.display = ''
      return JSON.stringify({ arrows, view, footer: root.querySelector('.visualizer-globals')?.innerText ?? '', next: [...root.querySelectorAll('.visualizer-view .visual-next-step')].map((e) => e.innerText).join('|') })
    })
    // Waits until the step holds still (a box grows, then its arrows come).
    const moving = () => frame.locator('.visualizer-frame').evaluate((root) => root.ownerDocument.getAnimations().some((animation) => animation.playState === 'running') || root.querySelector('.visualizer-flights, .visualizer-closing-boxes') !== null)
    const settled = async () => {
      let last = null
      for (let tries = 0; tries < 40; tries += 1) {
        await new Promise((resolve) => setTimeout(resolve, 60))
        if (await moving()) continue
        const now = await drawn()
        if (now === last) return now
        last = now
      }
      return last ?? drawn()
    }
    // The positions: before the start, then each step (the slider's value
    // is the position minus one).
    const count = async () => Number(await frame.locator('.visualizer-scrubber').getAttribute('max')) + 2
    try {
      const forwards = {}
      for (const [name, source] of Object.entries(programs)) {
        await visualize(page, frame, source)
        await showView(frame, 'Kasten')
        const steps = await count()
        const seen = [await settled()]
        for (let index = 1; index < steps; index += 1) {
          await button('Nächster Schritt').click()
          seen.push(await settled())
        }
        forwards[name] = seen
        // Backwards: the same steps.
        for (let index = steps - 2; index >= 0; index -= 1) {
          await button('Vorheriger Schritt').click()
          assert.equal(await settled(), seen[index], `${name}, step ${index} backwards`)
        }
        // By the slider, and the last and first step.
        for (const index of [Math.floor(steps / 2), 2, steps - 2]) {
          await frame.locator('.visualizer-scrubber').fill(String(index - 1))
          assert.equal(await settled(), seen[index], `${name}, step ${index} by the slider`)
        }
        await button('Letzter Schritt').click()
        assert.equal(await settled(), seen[steps - 1], `${name}, the last step`)
        await button('Erster Schritt').click()
        assert.equal(await settled(), seen[0], `${name}, the first step`)
        // After a view option, back in «Kasten».
        await frame.locator('.visualizer-scrubber').fill('1')
        await showView(frame, 'Ersetzung')
        await showView(frame, 'Kasten')
        assert.equal(await settled(), seen[2], `${name}, step 2 after another view`)
      }
      const arrowsOf = (name) => forwards[name].map((step) => JSON.parse(step).arrows.map((arrow) => arrow.split(' ')[0]))
      // The instructor's program: step 2 has the argument's arrow.
      assert.deepEqual(arrowsOf('local')[2], ['code->row:x'], 'f(3): the argument\'s arrow in step 2')
      // n = 0, then per call of counter: n read from the footer, written
      // into it, read again for print(n).
      const counter = arrowsOf('counter').flat().filter((arrow) => arrow.includes(':n'))
      assert.deepEqual(counter, ['code->footer:n', ...Array(3).fill(['footer:n->code', 'code->footer:n', 'footer:n->code']).flat()], 'counter: reads and writes of n')
      // The closure's read arrow, unchanged; nonlocal: a write per call.
      assert.equal(arrowsOf('closure').flat().filter((arrow) => arrow === 'row:x->code').length, 2, 'closure: x read from its row')
      const nonlocal = arrowsOf('nonlocal').flat()
      assert.equal(nonlocal.filter((arrow) => arrow === 'code->row:count').length, 4 + 2, `nonlocal: a write per call of a and b, and count = 0 in each make_counter (${nonlocal})`)
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
    await page.close()
  })
  await testCase('p82-function-names', async () => {
    // P82: function names are dotted like every value that opens a box;
    // functions in lists read as their names and open the box too; the box
    // opens in a tree and in the frames inside a one-step call's box; a
    // generator function isn't listed in «Schritt für Schritt».
    const label = 'function names: lists, trees, one-step frames, the menu'
    const page = await openEmbed({}, '?features=visualize,listtree,tree&cap=900')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const frame = page.frameLocator('#embed')
    const box = frame.locator('#glp-function-peek')
    const next = frame.getByRole('button', { name: 'Nächster Schritt' })
    const hoverText = async (locator) => {
      await locator.hover()
      await box.waitFor({ timeout: 5000 })
      const text = await box.innerText()
      await page.mouse.move(0, 0)
      await box.waitFor({ state: 'detached', timeout: 5000 })
      return text
    }
    try {
      // A list of functions in a call box's row.
      await visualize(page, frame, 'def f(x):\n    return x\n\ndef zaehle(n):\n    for i in range(n):\n        yield i\n\ndef anwenden(fs, x):\n    return [g(x) for g in fs]\n\nprint(anwenden([f, abs], -2))\nprint([len, max])\nprint(list(zaehle(2)))\n')
      await showView(frame, 'Kasten')
      let found = false
      for (let more = true; more && !found; more = await next.isEnabled() && (await next.click(), true)) {
        const row = frame.locator('.visualizer-view .frame-box .locals-row[data-name="fs"] .locals-value')
        if (await row.count() && (await row.innerText()) === '[f, abs]') {
          found = true
          const abs = row.locator('[data-function-peek]', { hasText: 'abs' })
          assert.equal(await abs.evaluate((element) => getComputedStyle(element).textDecorationStyle), 'dotted', 'dotted like a value with more')
          assert.equal(await hoverText(abs), 'Funktion abs.', 'abs in the list')
          assert.equal(await hoverText(row.locator('[data-function-peek]', { hasText: 'f' })), 'Funktion f.', 'f in the list')
        }
      }
      assert.ok(found, 'the row fs [f, abs]')
      await last(frame)
      assert.ok(!(await frame.locator('.visualizer-frame').innerText()).includes('<built-in'), 'no repr of a built-in function')
      // A generator function isn't in the menu.
      await frame.getByRole('button', { name: 'Optionen' }).click()
      const entries = await frame.getByRole('group', { name: 'Schritt für Schritt' }).getByRole('menuitemcheckbox').evaluateAll((items) => items.map((item) => item.textContent))
      await frame.getByRole('menuitemcheckbox', { name: 'Schritte animieren' }).press('Escape')
      assert.deepEqual(entries, ['f', 'anwenden'], 'Schritt für Schritt: no zaehle')

      // In a tree: the call's value, once it is one.
      await visualize(page, frame, 'def outer_function(x):\n    def inner_function(y):\n        return x + y\n    return inner_function\n\nclosure = outer_function(10)\n')
      await showView(frame, 'Baum')
      found = false
      for (let more = true; more && !found; more = await next.isEnabled() && (await next.click(), true)) {
        const leaf = frame.locator('.visualizer-view .value-tree [data-function-peek]')
        if (await leaf.count()) {
          found = true
          assert.equal(await hoverText(leaf.first()), 'Funktion inner_function, definiert in outer_function. Merkt sich: x = 10.', 'in a tree')
        }
      }
      assert.ok(found, 'inner_function in a tree')

      // In a frame inside a one-step call's box: the box stays open.
      await visualize(page, frame, `${mark}def anwenden(g, x):\n    return g(x) / 0\n\nprint(anwenden(abs, 3))\n`)
      await showView(frame, 'Kasten')
      await last(frame)
      await trigger(frame).hover()
      await peek(frame).waitFor({ timeout: 5000 })
      const inside = peek(frame).locator('[data-function-peek]', { hasText: 'abs' }).first()
      await inside.hover()
      await box.waitFor({ timeout: 5000 })
      assert.equal(await box.innerText(), 'Funktion abs.', 'in a one-step frame')
      await box.hover()
      await new Promise((resolve) => setTimeout(resolve, 400))
      assert.equal(await peek(frame).count(), 1, 'the one-step box stays open')
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
    await page.close()
  })
  // P83: objects with arrows, an option of «⋯ Optionen» (off by default).
  const objectPrograms = {
    shared: 'a = [1, 2]\nb = a\nb.append(3)\nprint(a)\n',
    argument: 'def null_anhaengen(xs):\n    xs.append(0)\n\nzahlen = [4, 5]\nnull_anhaengen(zahlen)\nprint(zahlen)\n',
    grid: 'gitter = [[0] * 3] * 3\ngitter[0][0] = 1\nprint(gitter)\n',
    defaults: 'def f(x, acc=[]):\n    acc.append(x)\n    return acc\n\nf(1)\nprint(f(2))\n',
    nonlocal: 'def make_counter():\n    count = 0\n    def inc():\n        nonlocal count\n        count += 1\n        return count\n    return inc\n\na = make_counter()\nb = make_counter()\nprint(a())\nprint(a())\nprint(b())\n',
    closure: 'def outer_function(x):\n    def inner_function(y):\n        return x + y\n    return inner_function\n\nclosure = outer_function(10)\nprint(closure(5))\nprint(closure(20))\n',
    gone: 'xs = []\nfor i in range(4):\n    xs = xs + [i]\n',
    kept: 'xs = []\nfor i in range(4):\n    xs.append(i)\n',
    // P86
    append: 'xs = [0]\nxs.append([1])\n',
    // P88 check 7
    konto: 'class Konto:\n    def __init__(self, stand):\n        self.stand = stand\n\n    def einzahlen(self, betrag):\n        self.stand = self.stand + betrag\n        return self.stand\n\nk = Konto(10)\nn = k.einzahlen(5)\nprint(n)\n',
    returned: 'def neu():\n    zahlen = [1, 2]\n    return zahlen\n\nprint(neu())\n',
    klass: 'class K:\n    items = []\n\nk1 = K()\nk2 = K()\nk1.items.append(1)\nprint(k2.items)\n',
    tuple: 't = ([1], 2)\n',
    match: 'match ["gehe", [3, 4]]:\n    case ["gehe", ziel]:\n        print(ziel)\n',
    with: 'class Ort:\n    def __enter__(self):\n        return self\n    def __exit__(self, *args):\n        return False\n\nwith Ort() as ort:\n    print(1)\n',
  }
  // Waits for the program's first and last line in the view.
  const showProgram = async (page, frame, source) => {
    await page.evaluate((source) => document.querySelector('#embed').contentWindow.postMessage({ type: 'glpython:visualize', version: 4, source, files: [{ path: 'main.py', source }], mainFile: 'main.py', mode: 'eval' }, location.origin), source)
    const lines = source.trimEnd().split('\n')
    for (let waited = 0; ; waited += 100) {
      const text = await frame.locator('.visualizer-view > .visualizer-canvas').innerText({ timeout: 60000 }).catch(() => '')
      const count = await frame.locator('.visualizer-step-count').innerText().catch(() => '')
      if (text.includes(lines[0]) && text.includes(lines.at(-1)) && text.split('\n').filter((line) => /^\d+$/.test(line)).length >= lines.length && count.includes('Vor der Ausführung')) break
      if (waited > 60000) throw new Error(`not visualized: ${lines.at(-1)}`)
      await new Promise((resolve) => setTimeout(resolve, 100))
    }
  }
  const objectsOption = (frame) => frame.getByRole('menuitemcheckbox', { name: 'Objekte mit Pfeilen zeigen' })
  const objectsChecked = async (frame) => {
    await frame.getByRole('button', { name: 'Optionen' }).click()
    const checked = await objectsOption(frame).getAttribute('aria-checked') === 'true'
    await objectsOption(frame).press('Escape')
    return checked
  }
  // Turns the option on or off; the program is traced again, with or
  // without its objects.
  const setObjects = async (frame, on) => {
    await frame.getByRole('button', { name: 'Optionen' }).click()
    const item = objectsOption(frame)
    if ((await item.getAttribute('aria-checked') === 'true') !== on) await item.click()
    await item.press('Escape').catch(() => {})
    await frame.locator('.visualizer-view > .visualizer-canvas > .visualizer-with-objects').waitFor({ state: on ? 'attached' : 'detached', timeout: 60000 })
  }
  // What a step shows of its objects: each object (key, label, values - a
  // value that is one as its key), every variable's row (by frame, «g» for
  // the footer) and how many arrows lead to objects.
  const objectState = (frame) => frame.locator('.visualizer-frame').evaluate((root) => {
    const canvas = root.querySelector('.visualizer-view > .visualizer-canvas')
    const valueOf = (element) => element.querySelector('[data-object-ref]')?.dataset.objectRef ?? element.innerText.trim()
    return JSON.stringify({
      objects: [...canvas.querySelectorAll('.visualizer-object')].map((object) => ({ key: object.dataset.objectKey, label: object.querySelector('.visualizer-object-label').innerText.trim(), values: [...object.querySelectorAll('.visualizer-object-value')].map(valueOf) })),
      rows: Object.fromEntries([...root.querySelectorAll('.visualizer-globals-list .locals-row[data-name], .visualizer-view > .visualizer-canvas .frame-vars .locals-row[data-name]')].map((row) => [`${row.closest('.visualizer-globals') ? 'g' : row.closest('[data-frame-id]').dataset.frameId}:${row.dataset.name}`, valueOf(row.querySelector('.locals-value'))])),
      arrows: root.querySelectorAll('.visualizer-object-arrows > path, .visualizer-object-arrows--frame > path').length,
      // P89: the objects the arrows from the code and from the boxes' rows go to.
      codeArrows: [...root.querySelectorAll('.visualizer-object-arrows > path[data-from="code"]')].map((path) => path.dataset.key),
      rowArrows: [...root.querySelectorAll('.visualizer-object-arrows > path[data-from="row"]')].map((path) => path.dataset.key),
      code: [...canvas.querySelectorAll('.visual-object-ref')].filter((ref) => !ref.closest('.frame-vars, .visualizer-objects')).length,
      codeKeys: [...canvas.querySelectorAll('.visual-object-ref')].filter((ref) => !ref.closest('.frame-vars, .visualizer-objects')).map((ref) => ref.dataset.objectRef),
      marks: canvas.innerText.split('●').length - 1,
      rowTexts: Object.fromEntries([...root.querySelectorAll('.visualizer-globals-list .locals-row[data-name]')].map((row) => [row.dataset.name, row.querySelector('.locals-value').innerText.trim()])),
      // (Not a closing box's ghost.)
      header: [...canvas.querySelectorAll('.visual-param-annotation [data-object-ref]')].filter((ref) => !ref.closest('.visualizer-closing-boxes')).map((ref) => ref.dataset.objectRef),
      texts: [...canvas.querySelectorAll('.visualizer-object')].map((object) => object.querySelector('.visualizer-object-sequence, .visualizer-object-rows')?.innerText.replace(/\s+/g, ' ').trim() ?? ''),
      colors: [...new Set([...root.querySelectorAll('.visualizer-object-arrows > path, .visualizer-object-arrows--frame > path, .visualizer-object-arrows marker path, .visualizer-object-arrows--frame marker path, .visual-object-ref')].map((element) => { const style = getComputedStyle(element); return element.matches('.visual-object-ref') ? `dot ${style.color} ${style.opacity}` : element.closest('marker') ? `head ${style.fill}` : `arrow ${style.stroke} ${getComputedStyle(element.closest('svg')).opacity}` }))].sort(),
      writeArrows: root.querySelectorAll('.visualizer-write-arrows > path[data-arrow="write"]').length,
      readArrows: root.querySelectorAll('.visualizer-write-arrows > path[data-arrow="read"]').length,
      // P88: where each of those arrows ends: the part of an object
      // ("index:0", "attr:n") or "-" (the box, the end of its content).
      writeEnds: [...root.querySelectorAll('.visualizer-write-arrows > path[data-arrow="write"]')].map((path) => {
        const end = path.getPointAtLength(path.getTotalLength())
        const at = path.ownerSVGElement.getBoundingClientRect()
        const hit = root.ownerDocument.elementsFromPoint(at.left + end.x, at.top + end.y + 3).find((element) => element.matches('[data-object-part], .visualizer-object'))
        return hit?.dataset.objectPart ?? '-'
      }),
      nextText: [...canvas.querySelectorAll('.visual-next-step')].map((element) => element.innerText).join(''),
      lookups: root.querySelectorAll('.visualizer-connectors:not(.visualizer-object-arrows):not(.visualizer-object-arrows--frame):not(.visualizer-write-arrows) > path').length,
      // P90: the grey arrows between the code and the rows, without a value's flight.
      connectors: root.querySelectorAll('.visualizer-connectors:not(.visualizer-object-arrows):not(.visualizer-object-arrows--frame):not(.visualizer-write-arrows) > path:not(.visual-flight-arrow)').length,
      canvasText: canvas.innerText + '\n' + (root.querySelector('.visualizer-globals')?.innerText ?? ''),
      written: [...canvas.querySelectorAll('.visualizer-object-written')].map((element) => element.closest('.visualizer-object').dataset.objectKey),
      writeSource: [...canvas.querySelectorAll('.visual-write-source')].map((element) => element.innerText).join(''),
      readColors: [...new Set([...root.querySelectorAll('.visualizer-connectors:not(.visualizer-object-arrows):not(.visualizer-object-arrows--frame) > path')].map((path) => getComputedStyle(path).stroke))],
    })
  })
  const objectSteps = async (frame) => {
    const next = frame.getByRole('button', { name: 'Nächster Schritt' })
    await frame.getByRole('button', { name: 'Erster Schritt' }).click().catch(() => {})
    const settle = async () => {
      let last = null
      for (let tries = 0; tries < 30; tries += 1) {
        await new Promise((resolve) => setTimeout(resolve, 50))
        const now = await objectState(frame)
        if (now === last) return JSON.parse(now)
        last = now
      }
      return JSON.parse(last)
    }
    const states = [await settle()]
    while (await next.isEnabled()) {
      await next.click()
      states.push(await settle())
    }
    return states
  }
  const objectChecks = async (label, views) => {
    const page = await openEmbed({}, '?features=visualize,tree&cap=900')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const frame = page.frameLocator('#embed')
    try {
      // Off by default: nothing of it.
      await showProgram(page, frame, objectPrograms.shared)
      await showView(frame, 'Kasten')
      assert.equal(await objectsChecked(frame), false, 'off by default')
      await last(frame)
      assert.equal(await frame.locator('.visualizer-with-objects, .visual-object-ref').count(), 0, 'no objects, no ●, with the option off')
      // P85 check 1: after b.append(3) the footer shows the new content,
      // both rows with the mark of a changed value (their value drawn anew).
      const rowValue = (name) => frame.locator(`.visualizer-globals .locals-row[data-name="${name}"] .locals-value`)
      assert.deepEqual([await rowValue('a').innerText(), await rowValue('b').innerText()], ['[1, 2, 3]', '[1, 2, 3]'], 'option off: a and b after the append')
      await frame.getByRole('button', { name: 'Erster Schritt' }).click()
      const next = frame.getByRole('button', { name: 'Nächster Schritt' })
      for (let index = 0; index < 3; index += 1) await next.click()
      assert.deepEqual([await rowValue('a').innerText(), await rowValue('b').innerText()], ['[1, 2]', '[1, 2]'], 'option off: a and b before the append')
      await frame.locator('.visualizer-globals').evaluate((footer) => { window.__rowsBefore = [...footer.querySelectorAll('.locals-row[data-name="a"] .locals-value, .locals-row[data-name="b"] .locals-value')] })
      await next.click()
      assert.deepEqual([await rowValue('a').innerText(), await rowValue('b').innerText()], ['[1, 2, 3]', '[1, 2, 3]'], 'option off: a and b in the append\'s step')
      assert.deepEqual(await frame.locator('.visualizer-globals').evaluate(() => window.__rowsBefore.map((element) => element.isConnected)), [false, false], 'option off: both rows marked as changed')
      // P85 check 2: the caller's zahlen in the step of xs.append(0).
      await showProgram(page, frame, objectPrograms.argument)
      await frame.getByRole('button', { name: 'Erster Schritt' }).click().catch(() => {})
      let appended = false
      while (await next.isEnabled()) {
        await next.click()
        const line = await frame.locator('.visualizer-step-count').innerText()
        const xs = await frame.locator('.frame-vars .locals-row[data-name="xs"] .locals-value').innerText().catch(() => null)
        if (xs === '[4, 5, 0]') {
          assert.equal(await rowValue('zahlen').innerText(), '[4, 5, 0]', `option off: zahlen in the step of xs.append(0) (${line})`)
          appended = true
          break
        }
      }
      assert.ok(appended, 'option off: xs.append(0) reached')
      await showProgram(page, frame, objectPrograms.shared)
      await setObjects(frame, true)
      const byKey = (state) => Object.fromEntries(state.objects.map((object) => [object.key, object]))
      for (const view of views) {
        await showView(frame, view)
        // 1. a and b: one «Liste»; after append 1 2 3.
        await showProgram(page, frame, objectPrograms.shared)
        let states = await objectSteps(frame)
        let end = states.at(-1)
        assert.deepEqual(end.objects.map(({ label, values }) => [label, values]), [['Liste', ['1', '2', '3']]], `${view}: shared: one list`)
        assert.deepEqual(end.texts, ['[1, 2, 3]'], `${view}: shared: in Python's notation`)
        assert.deepEqual(end.colors, ['arrow rgb(109, 65, 170) 0.55', 'dot rgb(109, 65, 170) 1', 'head rgb(109, 65, 170)'], `${view}: shared: violet arrows and dots`)
        assert.ok(end.rows['g:a'] === end.objects[0].key && end.rows['g:b'] === end.objects[0].key, `${view}: shared: a and b point to it`)
        assert.ok(end.arrows >= 2, `${view}: shared: the arrows`)
        assert.ok(states.some((state) => state.code > 0), `${view}: shared: ● in the code`)
        assert.ok((await frame.locator('.console').innerText()).includes('[1, 2, 3]'), `${view}: shared: the output`)
        // 3. One outer list, its three elements the same inner one.
        await showProgram(page, frame, objectPrograms.grid)
        states = await objectSteps(frame)
        end = states.at(-1)
        const outer = end.objects.find((object) => object.key === end.rows['g:gitter'])
        assert.equal(end.objects.length, 2, `${view}: grid: two lists, never those of the statement (P86)`)
        const bound = states.findIndex((state) => state.rows['g:gitter']?.startsWith('object#'))
        assert.ok(bound > 0 && states.slice(0, bound).every((state) => state.objects.length === 0) && states.slice(bound).every((state) => state.objects.length === 2), `${view}: grid: none before gitter is bound, two from then on (${states.map((state) => state.objects.length)})`)
        assert.equal(states[bound].texts[states[bound].objects.indexOf(states[bound].objects.find((object) => object.key !== states[bound].rows['g:gitter']))], '[0, 0, 0]', `${view}: grid: the inner list before the item assignment`)
        assert.equal(new Set(outer.values).size, 1, `${view}: grid: three times the same inner list`)
        assert.deepEqual(byKey(end)[outer.values[0]].values, ['1', '0', '0'], `${view}: grid: the inner list`)
        assert.equal(end.texts[end.objects.indexOf(outer)], '[●, ●, ●]', `${view}: grid: the outer list reads [●, ●, ●]`)
        assert.equal(end.texts[end.objects.indexOf(byKey(end)[outer.values[0]])], '[1, 0, 0]', `${view}: grid: the inner list reads [1, 0, 0]`)
        if (view === 'Baum') continue
        // 2. xs in the call's box and zahlen: the same list.
        await showProgram(page, frame, objectPrograms.argument)
        states = await objectSteps(frame)
        const inCall = states.find((state) => Object.entries(state.rows).some(([name, value]) => name.endsWith(':xs') && value.startsWith('object#')))
        assert.ok(inCall, `${view}: argument: xs points to an object`)
        assert.equal(Object.entries(inCall.rows).find(([name]) => name.endsWith(':xs'))[1], inCall.rows['g:zahlen'], `${view}: argument: xs and zahlen, one list`)
        assert.deepEqual(states.at(-1).objects.map(({ values }) => values), [['4', '5', '0']], `${view}: argument: the list changed`)
        // 4. The default's list stays one list from call to call.
        await showProgram(page, frame, objectPrograms.defaults)
        states = await objectSteps(frame)
        const accs = new Set(states.flatMap((state) => Object.entries(state.rows).filter(([name]) => name.endsWith(':acc')).map(([, value]) => value)))
        assert.equal(accs.size, 1, `${view}: defaults: one list in both calls (${[...accs]})`)
        assert.ok(states.some((state) => state.objects.some((object) => object.values.join() === '1,2')), `${view}: defaults: the list has both values`)
        const acc = [...accs][0]
        const firstCall = states.findIndex((state) => Object.keys(state.rows).some((name) => name.endsWith(':acc')))
        const secondCall = states.findIndex((state, index) => index > firstCall && Object.entries(state.rows).some(([name, value]) => name.endsWith(':x') && value === '2'))
        assert.ok(states.slice(firstCall, secondCall + 1).every((state) => state.objects.some((object) => object.key === acc)), `${view}: defaults: the list stays between the calls`)
        // P86: «Funktion f» with «Standardwert acc ●» from the def.
        const defined = states.findIndex((state) => state.rows['g:f']?.startsWith('object#'))
        const fn = states[defined].objects.find((object) => object.label === 'Funktion f')
        assert.ok(fn && fn.values[0] === acc, `${view}: defaults: «Funktion f» from its def (${JSON.stringify(states[defined].objects)})`)
        assert.equal(states[defined].texts[states[defined].objects.indexOf(fn)], 'Standardwert acc ●', `${view}: defaults: the row «Standardwert acc ●»`)
        if (view === 'Kasten') {
          assert.deepEqual(states[secondCall].header, [acc], `${view}: defaults: f(2)'s header acc=●[1] points to it`)
          assert.ok(states[secondCall].arrows >= 2, `${view}: defaults: an arrow from the header too (${states[secondCall].arrows})`)
        }
        // 5. Two «Funktion inc», each with its own «Zelle».
        await showProgram(page, frame, objectPrograms.nonlocal)
        states = await objectSteps(frame)
        end = states.at(-1)
        const objects = byKey(end)
        const cellOf = (name) => objects[objects[end.rows[`g:${name}`]].values[0]]
        assert.deepEqual(end.objects.map((object) => object.label), ['Zelle', 'Funktion inc', 'Zelle', 'Funktion inc'], `${view}: nonlocal: the objects`)
        assert.deepEqual([cellOf('a').values, cellOf('b').values], [['2'], ['1']], `${view}: nonlocal: a's cell and b's`)
        // 6. In closure(5): x ● aus outer_function → the cell with 10 (in
        // «Ersetzung» the call is replaced by its expression: no box).
        if (view === 'Kasten') {
        await showProgram(page, frame, objectPrograms.closure)
        states = await objectSteps(frame)
        const call = states.find((state) => Object.keys(state.rows).some((name) => name.endsWith(':y')) && Object.entries(state.rows).some(([name, value]) => name.endsWith(':x') && value.startsWith('object#')))
        assert.ok(call, `${view}: closure: the row x points to an object`)
        const cell = Object.entries(call.rows).find(([name]) => name.endsWith(':x'))[1]
        const inner = call.objects.find((object) => object.label === 'Funktion inner_function')
        assert.deepEqual([byKey(call)[cell].label, byKey(call)[cell].values, inner.values], ['Zelle', ['10'], [cell]], `${view}: closure: «Merkt sich: x» and the row, one cell`)
        assert.ok(call.colors.includes('arrow rgb(109, 65, 170) 0.55'), `${view}: closure: the arrow to «Zelle» violet (${call.colors})`)
        const reads = states.flatMap((state) => state.readColors)
        assert.ok(reads.length > 0 && reads.every((color) => color === 'rgb(75, 85, 99)'), `${view}: closure: read arrows stay grey (${[...new Set(reads)]})`)
        }
        // 7. P86: the loop shows only the current xs; "[i]" and "xs + [i]"
        // never, nor a "●" in front of them; the old list goes in the step
        // xs is rebound.
        await showProgram(page, frame, objectPrograms.gone)
        states = await objectSteps(frame)
        assert.ok(states.every((state) => state.objects.length <= 1), `${view}: loop: at most the current xs (${states.map((state) => state.objects.length)})`)
        assert.ok(states.every((state) => !state.rows['g:xs']?.startsWith('object#') || state.objects.map((object) => object.key).join() === state.rows['g:xs']), `${view}: loop: the list shown is the current xs (${JSON.stringify(states.map((state) => [state.rows['g:xs'], state.objects.map((object) => object.key)]))})`)
        assert.ok(states.every((state) => state.codeKeys.every((key) => state.objects.some((object) => object.key === key))), `${view}: loop: a "●" in the code only for a shown object`)
        assert.ok(states.every((state) => state.marks === state.codeKeys.length + state.objects.reduce((count, object, index) => count + (state.texts[index].split('●').length - 1), 0)), `${view}: loop: no "●" without its object`)
        end = states.at(-1)
        assert.deepEqual(end.texts, ['[0, 1, 2, 3]'], `${view}: loop: the last list`)
        await showProgram(page, frame, objectPrograms.kept)
        states = await objectSteps(frame)
        assert.equal(new Set(states.flatMap((state) => state.objects.map((object) => object.key))).size, 1, `${view}: kept: one list throughout`)
      }
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
    await page.close()
  }
  await testCase('p83-objects', () => objectChecks('objects with arrows: the checks in «Kasten» and with trees', ['Kasten', 'Baum']))
  await testCase('p83-objects-ersetzung', () => objectChecks('objects with arrows: the checks in «Ersetzung»', ['Ersetzung']))
  // P86: shown while a binder reaches it; defaults and classes as binders;
  // the same objects in «Kasten» and «Ersetzung».
  await testCase('p86-objects', async () => {
    const label = 'objects while reachable: P86 checks 3, 5-8, 10'
    const page = await openEmbed({}, '?features=visualize,tree&cap=900')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const frame = page.frameLocator('#embed')
    try {
      await showProgram(page, frame, objectPrograms.append)
      await setObjects(frame, true)
      const sets = {}
      const setsOf = (states) => states.map((state) => JSON.stringify(state.objects.map(({ label }, index) => [label, state.texts[index]])))
      for (const view of ['Kasten', 'Ersetzung']) {
        await showView(frame, view)
        // 3. The list [1] appears in the append's step, inside xs.
        await showProgram(page, frame, objectPrograms.append)
        let states = await objectSteps(frame)
        sets[`${view}:append`] = setsOf(states)
        assert.deepEqual(states.map((state) => state.objects.length), [0, 1, 2], `${view}: append: [], [xs], [xs, [1]]`)
        assert.deepEqual(states.at(-1).texts, ['[0, ●]', '[1]'], `${view}: append: [1] inside xs`)
        // 5. Shown while neu runs, gone after the return.
        await showProgram(page, frame, objectPrograms.returned)
        states = await objectSteps(frame)
        sets[`${view}:returned`] = setsOf(states)
        const inNeu = states.findIndex((state) => state.objects.length > 0)
        assert.ok(inNeu > 0 && states[inNeu].texts.join() === '[1, 2]', `${view}: returned: shown in neu`)
        assert.equal(states.at(-1).objects.length, 0, `${view}: returned: gone after the return`)
        assert.ok((await frame.locator('.console').innerText()).includes('[1, 2]'), `${view}: returned: printed`)
        // 6. «Klasse K» with items: ●, the output [1].
        await showProgram(page, frame, objectPrograms.klass)
        states = await objectSteps(frame)
        sets[`${view}:klass`] = setsOf(states)
        const end = states.at(-1)
        const klass = end.objects.find((object) => object.label === 'Klasse K')
        assert.ok(klass, `${view}: class: «Klasse K» (${end.objects.map((object) => object.label)})`)
        assert.equal(end.texts[end.objects.indexOf(klass)], 'items: ●', `${view}: class: its row items: ●`)
        assert.deepEqual(end.objects.find((object) => object.key === klass.values[0]).values, ['1'], `${view}: class: the list`)
        assert.ok(states.findIndex((state) => state.objects.some((object) => object.label === 'Klasse K')) <= states.findIndex((state) => state.rows['g:K']), `${view}: class: from its definition`)
        assert.ok((await frame.locator('.console').innerText()).includes('[1]'), `${view}: class: the output`)
        // 7. A tuple's list.
        await showProgram(page, frame, objectPrograms.tuple)
        states = await objectSteps(frame)
        sets[`${view}:tuple`] = setsOf(states)
        assert.deepEqual(states.at(-1).texts, ['[1]'], `${view}: tuple: the list`)
        assert.equal(states.at(-1).rowTexts.t, '(●, 2)', `${view}: tuple: t's row`)
        // 8. Bound by real Python: shown from the binding.
        await showProgram(page, frame, objectPrograms.match)
        states = await objectSteps(frame)
        sets[`${view}:match`] = setsOf(states)
        const bound = states.findIndex((state) => state.rows['g:ziel'])
        assert.ok(bound > 0 && states.slice(0, bound).every((state) => state.objects.length === 0) && states[bound].texts.join() === '[3, 4]', `${view}: match: from the binding`)
        await showProgram(page, frame, objectPrograms.with)
        states = await objectSteps(frame)
        sets[`${view}:with`] = setsOf(states)
        // (The footer has no row ort before a later step with the rows: a
        // defect of «with … as» with the option off too, not P86's.)
        assert.deepEqual(states.map((state) => state.objects.map((object) => object.label).join()), ['', '', '', 'Ort'], `${view}: with: the instance from the binding`)
      }
      // 10. The same objects in both views: every set «Ersetzung» shows,
      // «Kasten» shows too, and they end alike.
      for (const name of ['append', 'returned', 'klass', 'tuple', 'match', 'with']) {
        const box = new Set(sets[`Kasten:${name}`])
        assert.ok(sets[`Ersetzung:${name}`].every((set) => box.has(set)), `${name}: «Ersetzung» shows only what «Kasten» shows`)
        assert.equal(sets[`Ersetzung:${name}`].at(-1), sets[`Kasten:${name}`].at(-1), `${name}: both end alike`)
      }
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
    await page.close()
  })
  await testCase('p85-function-object', async () => {
    // P85 check 7: «Funktion inc» opens the definition of inc, on hover; on
    // a touch screen a tap shows it, a second tap or a tap elsewhere hides it.
    const label = 'objects with arrows: a function object opens its definition'
    try {
      for (const touch of [false, true]) {
        const page = touch
          ? await openEmbed({}, '?features=visualize,tree&cap=900', 760, origin, { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })
          : await openEmbed({}, '?features=visualize,tree&cap=900')
        await page.emulateMedia({ reducedMotion: 'reduce' })
        const frame = page.frameLocator('#embed')
        await showProgram(page, frame, objectPrograms.nonlocal)
        await showView(frame, 'Kasten')
        await setObjects(frame, true)
        await last(frame)
        const object = frame.locator('.visualizer-object[data-object-definition]').first()
        const box = frame.locator('#glp-object-definition-peek')
        const definition = 'def inc():\n    nonlocal count\n    count += 1\n    return count'
        if (!touch) {
          await object.hover()
          await box.waitFor({ timeout: 5000 })
          assert.equal(await box.innerText(), definition, `hover: the definition of inc: ${JSON.stringify(await box.innerText())}`)
          await frame.locator('.visualizer-step-count').hover()
          await box.waitFor({ state: 'detached', timeout: 5000 })
        } else {
          await object.tap()
          await box.waitFor({ timeout: 5000 })
          assert.equal(await box.innerText(), definition, 'tap: the definition of inc')
          await object.tap()
          await box.waitFor({ state: 'detached', timeout: 5000 })
          await object.tap()
          await box.waitFor({ timeout: 5000 })
          await frame.locator('.visualizer-bar').tap({ position: { x: 5, y: 5 } })
          await box.waitFor({ state: 'detached', timeout: 5000 })
        }
        await page.close()
      }
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
  })
  // P87: class attributes on instances, the class's source on hover, write
  // arrows for changes in place.
  const p87Programs = {
    shadow: 'class K:\n    items = []\n    zaehler = 0\n\nk1 = K()\nk2 = K()\nk1.items = []\nk1.zaehler += 1\n',
    inherit: 'class A:\n    items = []\n\nclass B(A):\n    pass\n\nb = B()\n',
    writes: 'xs = [0, 0]\nd = {}\nclass P:\n    pass\nk = P()\nxs.append(1)\nxs[0] = 1\nxs += [1]\ndel xs[0]\nd["a"] = 1\nk.n = 1\nxs.count(0)\nlen(xs)\nprint(xs)\n',
    oneStep: '# Visualizer: in einem Schritt\ndef anhaengen(xs):\n    xs.append(0)\n\nzahlen = [4, 5]\nanhaengen(zahlen)\nprint(zahlen)\n',
  }
  // The steps with write arrows (P88: the step before the change) and the
  // objects marked as changed in the step after them.
  const writeSteps = (states) => states.flatMap((state, index) => state.writeArrows > 0 ? [{ arrows: state.writeArrows, source: state.writeSource, ends: state.writeEnds, written: states[index + 1]?.written ?? [] }] : [])
  const p87Checks = async (label, views) => {
    const page = await openEmbed({}, '?features=visualize,tree&cap=900')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const frame = page.frameLocator('#embed')
    try {
      await showProgram(page, frame, objectPrograms.klass)
      await setObjects(frame, true)
      const targets = {}
      const textOf = (state, key) => state.texts[state.objects.findIndex((object) => object.key === key)]
      for (const view of views) {
        await showView(frame, view)
        // 1. Both K's rows from the class, to its list; the append's arrow.
        await showProgram(page, frame, objectPrograms.klass)
        let states = await objectSteps(frame)
        let end = states.at(-1)
        const klass = end.objects.find((object) => object.label === 'Klasse K')
        const list = klass.values[0]
        for (const name of ['k1', 'k2']) {
          assert.equal(textOf(end, end.rows[`g:${name}`]), 'items: ● aus Klasse K', `${view}: class: ${name}'s row`)
          assert.deepEqual(end.objects.find((object) => object.key === end.rows[`g:${name}`]).values, [list], `${view}: class: ${name} points to K's list`)
        }
        // P88: the arrow in the step before the change, the mark after it.
        const appended = writeSteps(states)
        // (With trees it starts at the call's node in the tree.)
        assert.deepEqual(appended.map((step) => [step.arrows, step.written, view === 'Baum' ? '' : step.source]), [[1, [list], view === 'Baum' ? '' : 'k1.items.append(1)']], `${view}: class: one write arrow, from k1.items.append(1) to the list`)
        targets[`${view}:klass`] = states.map((state) => state.written.join())
        // 2. Shadowing.
        await showProgram(page, frame, p87Programs.shadow)
        states = await objectSteps(frame)
        end = states.at(-1)
        assert.equal(textOf(end, end.rows['g:k1']), 'items: ● zaehler: 1', `${view}: shadowing: k1's own`)
        assert.equal(textOf(end, end.rows['g:k2']), 'items: ● aus Klasse K zaehler: 0 aus Klasse K', `${view}: shadowing: k2 from K`)
        targets[`${view}:shadow`] = states.map((state) => state.written.join())
        // 3. Inheritance.
        await showProgram(page, frame, p87Programs.inherit)
        end = (await objectSteps(frame)).at(-1)
        assert.equal(textOf(end, end.rows['g:b']), 'items: ● aus Klasse A', `${view}: inheritance`)
        // 5. One write arrow for each change in place, none for reading.
        await showProgram(page, frame, p87Programs.writes)
        states = await objectSteps(frame)
        const writing = writeSteps(states)
        assert.deepEqual(writing.map((step) => [step.arrows, step.written.length]), Array(6).fill([1, 1]), `${view}: writes: six steps with one arrow each (${JSON.stringify(writing.map((step) => step.source))})`)
        // P88: to the element, entry or row (a new one: after the content).
        assert.deepEqual(writing.map((step) => step.ends[0]), ['-', 'index:0', '-', 'index:0', '-', '-'], `${view}: writes: the arrows' ends`)
        // (k in k.n reads as its value, as without P87.)
        if (view !== 'Baum') assert.deepEqual(writing.map((step) => step.source), ['xs.append(1)', 'xs[0]', 'xs', 'xs[0]', 'd["a"]', 'k.n'], `${view}: writes: from the expressions`)
        targets[`${view}:writes`] = states.map((state) => state.written.join())
        // 6. Nested: the inner list only.
        await showProgram(page, frame, objectPrograms.grid)
        states = await objectSteps(frame)
        end = states.at(-1)
        const outer = end.objects.find((object) => object.key === end.rows['g:gitter'])
        assert.deepEqual(writeSteps(states).map((step) => step.written), [[outer.values[0]]], `${view}: nested: the inner list only (${JSON.stringify(states.map((state) => [state.writeArrows, state.written, state.nextText, state.writeSource]))})`)
        targets[`${view}:grid`] = states.map((state) => state.written.join())
        // 7. A one-step call: from the call.
        await showProgram(page, frame, p87Programs.oneStep)
        states = await objectSteps(frame)
        const call = writeSteps(states)
        assert.equal(call.length, 1, `${view}: one step: one arrow`)
        // P88: from the call, before it is replaced.
        if (view !== 'Baum') assert.match(call[0].source, /^anhaengen\(/, `${view}: one step: from the call`)
        targets[`${view}:oneStep`] = states.map((state) => state.written.join())
        // 8. The mutable default: in both calls.
        await showProgram(page, frame, objectPrograms.defaults)
        states = await objectSteps(frame)
        const appends = writeSteps(states)
        assert.equal(appends.length, 2, `${view}: defaults: an arrow in both calls`)
        assert.equal(new Set(appends.map((step) => step.written.join())).size, 1, `${view}: defaults: to the one list`)
        targets[`${view}:defaults`] = states.map((state) => state.written.join())
      }
      // 9. The same targets in every view («Ersetzung» shows a subset of
      // the steps).
      if (views.includes('Ersetzung')) for (const name of ['klass', 'shadow', 'writes', 'grid', 'oneStep', 'defaults']) {
        assert.deepEqual(targets[`Ersetzung:${name}`].filter(Boolean), targets[`Kasten:${name}`].filter(Boolean), `${name}: the same write targets in «Ersetzung»`)
      }
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
    await page.close()
  }
  await testCase('p87-objects', () => p87Checks('objects with arrows: class rows, write arrows (P87), «Kasten» and «Ersetzung»', ['Kasten', 'Ersetzung']))
  await testCase('p87-objects-trees', () => p87Checks('objects with arrows: class rows, write arrows (P87), with trees', ['Baum']))
  // P88: instances in the code, reads and writes at the element, write
  // arrows before the change.
  const p88Programs = {
    notation: 'class K:\n    def __init__(self, wert):\n        self.wert = wert\n\nk1 = K(5)\nleute = [k1, K(7)]\nb = leute[0]\nprint(leute[1].wert)\n',
    shadowPlus: 'class K:\n    zaehler = 0\n\nk1 = K()\nk1.zaehler += 1\n',
    reads: 'xs = [3, 4]\nd = {"a": 1}\nprint(xs[1] + d["a"])\nprint(len(xs))\n',
    chain: 'class Knoten:\n    def __init__(self, wert, nachfolger=None):\n        self.wert = wert\n        self.nachfolger = nachfolger\n\ndef naechster(k):\n    return k.nachfolger\n\nk = Knoten(1, Knoten(2))\nprint(naechster(k).wert)\n',
    counter: 'def make_counter():\n    count = 0\n    def inc():\n        nonlocal count\n        count += 1\n        return count\n    return inc\n\na = make_counter()\n',
    dataclass: 'from dataclasses import dataclass\n\n@dataclass\nclass P:\n    x: int\n    y: int\n\np = P(1, 2)\n',
    variable: 'x = 5\n',
  }
  const p88Checks = async (label, views) => {
    const page = await openEmbed({}, '?features=visualize,tree&cap=900')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const frame = page.frameLocator('#embed')
    try {
      await showProgram(page, frame, p88Programs.variable)
      await setObjects(frame, true)
      const seen = {}
      for (const view of views) {
        await showView(frame, view)
        // 1. Notation: K(5) read from the row K, then (●: K); k1 and
        // leute[0] as written; leute[1].wert in one step from the row wert.
        await showProgram(page, frame, p88Programs.notation)
        let states = await objectSteps(frame)
        seen[`${view}:notation`] = states.map((state) => JSON.stringify([state.objects.map((object) => object.label), state.writeEnds]))
        assert.ok(states.every((state) => !state.canvasText.includes('0x')), `${view}: notation: no address`)
        // (With trees the class's node is the next step a state later.)
        assert.ok(states.some((state) => (state.nextText === 'K(5)' || (view === 'Baum' && state.nextText === 'K')) && state.lookups > 0), `${view}: notation: K(5) read from the row K (${JSON.stringify(states.map((state) => [state.nextText, state.lookups]))})`)
        assert.ok(states.some((state) => state.canvasText.includes('k1 = (●: K)')), `${view}: notation: k1 = (●: K) (${states.map((state) => state.canvasText.split('\n').find((line) => line.startsWith('k1 = ')))})`)
        assert.ok(states.some((state) => state.canvasText.includes('leute = [k1, (●: K)]') || state.canvasText.includes('leute = [k1, (K)]')), `${view}: notation: K(7) in the list`)
        assert.ok(states.every((state) => !/b = (?!leute\[0\])/.test(state.canvasText)), `${view}: notation: b = leute[0] as written`)
        // (P90: the read arrow the step before the value is in the line.)
        const read = states.findIndex((state) => state.canvasText.includes('print(7)'))
        // (A tree draws the line as its nodes.)
        assert.ok(view === 'Baum' ? states.filter((state) => state.readArrows === 1).length === 1 : read > 0 && states[read - 1].readArrows === 1 && states[read - 1].nextText === 'leute[1].wert' && states[read].readArrows === 0, `${view}: notation: leute[1].wert in one step, read from its row (${states.map((state) => state.readArrows)})`)
        // 2. Shadowing with +=: as written, a read and a write arrow.
        await showProgram(page, frame, p88Programs.shadowPlus)
        states = await objectSteps(frame)
        seen[`${view}:shadowPlus`] = states.map((state) => JSON.stringify([state.objects.map((object) => object.label), state.writeEnds]))
        assert.ok(states.slice(1).every((state) => state.canvasText.includes('k1.zaehler += 1')), `${view}: shadowing: the line as written`)
        const before = states.findIndex((state) => state.writeArrows === 1 && state.readArrows === 1)
        assert.ok(before >= 0, `${view}: shadowing: a read and a write arrow before the change`)
        const k1 = (state) => state.texts[state.objects.findIndex((object) => object.key === state.rows['g:k1'])]
        assert.deepEqual([k1(states[before]), k1(states[before + 1])], ['zaehler: 0 aus Klasse K', 'zaehler: 1'], `${view}: shadowing: k1's row before and after`)
        // 4. Reads: the element and the entry, none for len(xs).
        await showProgram(page, frame, p88Programs.reads)
        states = await objectSteps(frame)
        assert.equal(states.filter((state) => state.readArrows > 0).length, 2, `${view}: reads: xs[1] and d["a"]`)
        // 5. Returned objects.
        await showProgram(page, frame, p88Programs.chain)
        states = await objectSteps(frame)
        // (A tree draws the values as its nodes, not in the line.)
        const shows = (state, line, value) => state.canvasText.includes(view === 'Baum' ? value : line)
        assert.ok(states.some((state) => shows(state, 'print((●: Knoten).wert)', '(●: Knoten)')), `${view}: chain: (●: Knoten).wert (${JSON.stringify(states.map((state) => state.canvasText.split('\n').filter((line) => line.includes('print(')).join(' | ')))})`)
        assert.ok(states.some((state) => shows(state, 'print(2)', '2')), `${view}: chain: the value`)
        await showProgram(page, frame, p88Programs.counter)
        states = await objectSteps(frame)
        assert.ok(states.some((state) => shows(state, 'a = (●: Funktion inc)', '(●: Funktion inc)')), `${view}: closure: a = (●: Funktion inc)`)
        await showProgram(page, frame, p88Programs.dataclass)
        states = await objectSteps(frame)
        assert.ok(states.some((state) => shows(state, 'p = ●P(x=1, y=2)', '●P(x=1, y=2)')), `${view}: dataclass: p = ●P(x=1, y=2)`)
        // 6. A variable's write arrow already comes the step before.
        await showProgram(page, frame, p88Programs.variable)
        states = await objectSteps(frame)
        assert.ok(states[0].lookups > 0, `${view}: x = 5: the arrow to the row before the binding`)
      }
      // 9. The same objects and arrows' ends in «Ersetzung».
      if (views.includes('Ersetzung')) for (const name of ['notation', 'shadowPlus']) {
        const box = new Set(seen[`Kasten:${name}`])
        assert.ok(seen[`Ersetzung:${name}`].every((state) => box.has(state)), `${name}: «Ersetzung» shows what «Kasten» shows`)
      }
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
    await page.close()
  }
  // P88 item 6: stepping into the program's methods.
  const p88MethodChecks = async (label, views) => {
    const page = await openEmbed({}, '?features=visualize,tree&cap=900')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const frame = page.frameLocator('#embed')
    try {
      await showProgram(page, frame, p88Programs.variable)
      await setObjects(frame, true)
      for (const view of views) {
        await showView(frame, view)
        const shows = (state, line, value) => state.canvasText.includes(view === 'Baum' ? value : line)
        // 7. __init__'s box with the empty «Konto», then einzahlen's.
        await showProgram(page, frame, objectPrograms.konto)
        let states = await objectSteps(frame)
        const init = states.findIndex((state) => state.canvasText.includes('def __init__(self=●, stand=10):'))
        assert.ok(init >= 0, `${view}: methods: __init__'s header`)
        assert.deepEqual(states[init].objects.map((object) => [object.label, states[init].texts[states[init].objects.indexOf(object)]]), [['Konto', '']], `${view}: methods: the empty «Konto» from the box's first step`)
        const write = writeSteps(states).find((step) => step.source === 'self.stand' || view === 'Baum')
        assert.ok(write, `${view}: methods: a write arrow for self.stand = stand`)
        assert.ok(states.some((state) => shows(state, 'k = (●: Konto)', '(●: Konto)')), `${view}: methods: k = (●: Konto)`)
        const call = states.findIndex((state) => state.canvasText.includes('def einzahlen(self=●, betrag=5):'))
        assert.ok(call > init, `${view}: methods: einzahlen's header`)
        assert.ok(states.slice(call).some((state) => state.readArrows > 0), `${view}: methods: self.stand read from the row`)
        assert.ok(states.some((state) => shows(state, 'n = 15', '15')), `${view}: methods: n = 15`)
        assert.ok((await frame.locator('.console').innerText()).includes('15'), `${view}: methods: the output`)
        // 8. super(): B.__init__ and, inside it, A.__init__, one object;
        // __repr__ and __eq__ in one step.
        await showProgram(page, frame, 'class A:\n    def __init__(self, x):\n        self.x = x\n\nclass B(A):\n    def __init__(self, x):\n        super().__init__(x)\n\n    def __repr__(self):\n        return f"B({self.x})"\n\n    def __eq__(self, other):\n        return self.x == other.x\n\nb = B(1)\nprint(b)\nprint(b == b)\n')
        states = await objectSteps(frame)
        assert.ok(states.some((state) => state.canvasText.split('def __init__(self=●, x=1):').length === 3 && state.objects.length === 1), `${view}: super: both boxes, one object`)
        assert.ok(states.every((state) => !state.canvasText.includes('def __repr__(self=') && !state.canvasText.includes('def __eq__(self=')), `${view}: super: __repr__ and __eq__ in one step`)
      }
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
    await page.close()
  }
  // P89: names point to objects, the code only marks them. A "●" in the
  // code has its arrow only while no binder in the stack (the footer, the
  // running calls' rows; through a «Zelle» its value) points to its object.
  const p89Bound = (state) => {
    const keys = new Set(Object.values(state.rows).filter((value) => /^object#\d+$/.test(value)))
    for (const key of [...keys]) {
      const object = state.objects.find((candidate) => candidate.key === key)
      if (object && object.label === 'Zelle') for (const value of object.values) if (/^object#\d+$/.test(value)) keys.add(value)
    }
    return keys
  }
  const p89Checks = async (label, views) => {
    const page = await openEmbed({}, '?features=visualize,tree&cap=900')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const frame = page.frameLocator('#embed')
    try {
      await showProgram(page, frame, p88Programs.variable)
      await setObjects(frame, true)
      const programs = {
        konto: objectPrograms.konto,
        counter: 'def make_counter():\n    n = 0\n    def inc():\n        nonlocal n\n        n += 1\n        return n\n    return inc\n\na = make_counter()\n',
        append: 'a = [1, 2]\na.append(3)\n',
        sammler: 'def make_sammler():\n    items = []\n    def add(x):\n        items.append(x)\n        return items\n    return add\n\ns = make_sammler()\ns(1)\n',
        // (P88 keeps the target gitter[0][0] as written: the inner list is
        // replaced in a read.)
        grid: 'gitter = [[0] * 3] * 3\ngitter[0][0] = 1\nprint(gitter[0][1])\n',
        defaults: objectPrograms.defaults,
        notation: p88Programs.notation,
        // (It prints: a one-step call has its box only where it printed or failed, P76.)
        oneStep: '# Visualizer: in einem Schritt\ndef neue_liste(n):\n    xs = [0] * n\n    print(xs)\n    return xs\n\na = neue_liste(3)\n',
      }
      const seen = {}
      for (const view of views) {
        await showView(frame, view)
        const tree = view === 'Baum' || view === 'Kasten mit Bäumen'
        const all = {}
        for (const [name, source] of Object.entries(programs)) {
          await showProgram(page, frame, source)
          const states = await objectSteps(frame)
          all[name] = states
          // The rule, in every step.
          states.forEach((state, index) => {
            const bound = p89Bound(state)
            const wrong = state.codeArrows.filter((key) => bound.has(key))
            assert.deepEqual(wrong, [], `${view}: ${name}, state ${index}: no arrow from the code to an object a binder points to`)
          })
          seen[`${view}:${name}`] = states.some((state) => state.codeArrows.length > 0)
        }
        const bound = (state, row) => state.rows[row]?.startsWith('object#') ?? false
        // 1. __init__ and einzahlen: the header's self=● without an arrow,
        // the row self with one.
        // (A box's rows are there a step early, "…" until the call binds them.)
        const boxed = all.konto.filter((state) => state.header.length > 0 && Object.entries(state.rows).some(([row, value]) => row.endsWith(':self') && value.startsWith('object#')))
        assert.ok(all.konto.every((state) => state.header.every((key) => !state.codeArrows.includes(key))), `${view}: konto: no arrow from a header's self=●`)
        assert.ok(boxed.length > 0 && boxed.every((state) => state.header.every((key) => !state.codeArrows.includes(key) && state.rowArrows.includes(key))), `${view}: konto: self=● in the header without an arrow, the row self with one`)
        // 2. a = make_counter(): an arrow until the row a appears.
        const counter = all.counter
        assert.ok(counter.some((state) => !bound(state, 'g:a') && state.codeArrows.length === 1), `${view}: counter: the result's arrow before the row a`)
        assert.ok(counter.every((state) => !bound(state, 'g:a') || state.codeArrows.length === 0), `${view}: counter: none from the code once the row a is there`)
        // 3. a.append(3): no violet arrow from the code, the row a's arrow
        // and the write arrow kept. (The name a in a.append gets no step of
        // its own since P88: the line stays as written.)
        assert.ok(all.append.every((state) => state.codeArrows.length === 0), `${view}: append: no arrow from the code`)
        assert.ok(all.append.some((state) => state.writeArrows === 1 && bound(state, 'g:a') && state.arrows === 1), `${view}: append: the row a's arrow and the write arrow`)
        // 4. Through a cell: none inside add's box; at the module after
        // s(1), the list's arrow.
        const list = (state) => state.objects.find((object) => object.label === 'Liste')?.key
        const inside = all.sammler.filter((state) => Object.keys(state.rows).some((row) => row.endsWith(':items')) && state.canvasText.includes('.append('))
        assert.ok(inside.length > 0 && inside.every((state) => !state.codeArrows.includes(list(state))), `${view}: sammler: no arrow from the code to items' list inside add`)
        const after = all.sammler.filter((state) => !Object.keys(state.rows).some((row) => !row.startsWith('g:')) && state.codeArrows.includes(list(state)) && state.canvasText.includes('●[1]'))
        assert.ok(after.length > 0, `${view}: sammler: ●[1] keeps its arrow at the module`)
        // 5. The inner list replaced in a read keeps its arrow.
        assert.ok(all.grid.some((state) => state.codeArrows.length > 0 && state.codeArrows.every((key) => key !== state.rows['g:gitter'])), `${view}: grid: the inner list's arrow`)
        // 6. f(2)'s header acc=●[1] without an arrow, the row acc with one.
        const f2 = all.defaults.filter((state) => state.canvasText.includes('acc=●[1]') && state.header.length > 0 && Object.entries(state.rows).some(([row, value]) => row.endsWith(':acc') && value.startsWith('object#')))
        assert.ok(f2.length > 0 && f2.every((state) => state.header.every((key) => !state.codeArrows.includes(key) && state.rowArrows.includes(key))), `${view}: defaults: acc=●[1] without an arrow, the row acc with one`)
        // 7. k1 = (●: K): its arrow until the row k1 appears.
        assert.ok(all.notation.some((state) => !bound(state, 'g:k1') && state.codeArrows.length > 0 && state.canvasText.includes(tree ? '(●: K)' : 'k1 = (●: K)')), `${view}: notation: k1 = (●: K) with its arrow before the row k1`)
        // 8. A one-step call's result: the arrows the same, its box open or
        // not. (Its list is reached by no binder before a is bound, so P86
        // doesn't show it in the step after the call: [0, 0, 0] without ●.)
        const index = all.oneStep.findIndex((state) => state.rows['g:a'] === '…')
        assert.ok(index > 0 && all.oneStep[index].objects.length === 0, `${view}: one step: the step after the call, the list not shown yet`)
        const arrowsOf = (state) => JSON.stringify([state.codeArrows, state.rowArrows, state.arrows])
        const closed = arrowsOf(all.oneStep[index])
        await frame.getByRole('button', { name: 'Erster Schritt' }).click()
        for (let step = 0; step < index; step += 1) await frame.getByRole('button', { name: 'Nächster Schritt' }).click()
        await trigger(frame).first().hover()
        await frame.locator('#glp-one-step-peek').waitFor({ timeout: 5000 })
        await new Promise((resolve) => setTimeout(resolve, 300))
        assert.equal(arrowsOf(JSON.parse(await objectState(frame))), closed, `${view}: one step: the same arrows with the box open`)
        assert.ok(all.oneStep.some((state) => bound(state, 'g:a') && state.codeArrows.length === 0 && state.arrows > 0), `${view}: one step: once a is bound, the arrow from its row only`)
        await page.mouse.move(0, 0)
      }
      // 9. The same objects reached from the code in every view.
      for (const name of Object.keys(programs)) assert.equal(new Set(views.map((view) => seen[`${view}:${name}`])).size, 1, `${name}: the same in every view`)
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
    await page.close()
  }
  // P90: a read arrow announces the read: in the last step before its value
  // is in the line, to the expression the next step replaces.
  const p90Checks = async (label, views) => {
    const page = await openEmbed({}, '?features=visualize,tree&cap=900')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const frame = page.frameLocator('#embed')
    try {
      await showProgram(page, frame, p88Programs.variable)
      for (const view of views) {
        await showView(frame, view)
        const tree = view === 'Baum' || view === 'Kasten mit Bäumen'
        await setObjects(frame, true)
        // The arrow's step: before the value, at the expression it replaces;
        // gone in the next.
        const announced = (states, expression, value, what) => {
          const at = states.map((state, index) => state.readArrows > 0 ? index : -1).filter((index) => index >= 0)
          assert.equal(at.length, 1, `${view}: ${what}: one step with the read arrow (${states.map((state) => state.readArrows)})`)
          const [index] = at
          if (!tree) assert.equal(states[index].nextText, expression, `${view}: ${what}: the arrow's step marks ${expression}`)
          assert.ok(!states[index].canvasText.includes(value) && states[index + 1].canvasText.includes(value), `${view}: ${what}: the value in the line the step after (${states[index].canvasText} / ${states[index + 1].canvasText})`)
        }
        // 1. The instructor's case.
        await showProgram(page, frame, 'xs = [4, 5]\nprint(xs[0])\n')
        announced(await objectSteps(frame), 'xs[0]', tree ? 'print\n4\n' : 'print(4)', 'xs[0]')
        // 2. An entry and an attribute after an element.
        await showProgram(page, frame, 'd = {"a": 1}\nprint(d["a"])\n')
        announced(await objectSteps(frame), 'd["a"]', tree ? 'print\n1\n' : 'print(1)', 'd["a"]')
        await showProgram(page, frame, p88Programs.notation)
        announced(await objectSteps(frame), 'leute[1].wert', tree ? 'print\n7\n' : 'print(7)', 'leute[1].wert')
        // 3. +=: the read with the write, the step before the change.
        await showProgram(page, frame, p88Programs.shadowPlus)
        const states = await objectSteps(frame)
        const both = states.findIndex((state) => state.writeArrows === 1 && state.readArrows === 1)
        assert.ok(both >= 0 && states.every((state, index) => index === both || state.readArrows === 0), `${view}: +=: read and write arrow in one step`)
        assert.ok(states[both + 1].texts.includes('zaehler: 1') && !states[both].texts.includes('zaehler: 1'), `${view}: +=: k1 gets zaehler: 1 the step after`)
        // 4. The row x, with the option on and off: while x + 1 is shown.
        for (const on of [true, false]) {
          await setObjects(frame, on)
          await showProgram(page, frame, 'x = 5\nprint(x + 1)\n')
          const rows = await objectSteps(frame)
          // (The step before x = 5 has the assignment's arrow to the row.)
          const read = rows.findIndex((state) => state.nextText === 'x')
          assert.ok(read > 0 && rows[read].connectors === 1 && rows.slice(read + 1).every((state) => state.connectors === 0) && (tree || (rows[read].canvasText.includes('print(x + 1)') && rows[read + 1].canvasText.includes('print(5 + 1)'))), `${view}, option ${on ? 'on' : 'off'}: x: the row's arrow while x + 1 is shown, none the step after (${JSON.stringify(rows.map((state) => [state.connectors, state.nextText]))})`)
        }
      }
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
    await page.close()
  }
  await testCase('p90-read-arrows', () => p90Checks('objects with arrows: read arrows announce the read (P90), «Kasten» and «Ersetzung»', ['Kasten', 'Ersetzung']))
  await testCase('p90-read-arrows-trees', () => p90Checks('objects with arrows: read arrows announce the read (P90), with trees', ['Baum', 'Kasten mit Bäumen']))
  await testCase('p89-code-arrows', () => p89Checks('objects with arrows: no arrow from the code where a binder points (P89), «Kasten» and «Ersetzung»', ['Kasten', 'Ersetzung']))
  await testCase('p89-code-arrows-trees', () => p89Checks('objects with arrows: no arrow from the code where a binder points (P89), with trees', ['Baum', 'Kasten mit Bäumen']))
  await testCase('p88-methods', () => p88MethodChecks('objects with arrows: stepping into methods (P88), «Kasten» and «Ersetzung»', ['Kasten', 'Ersetzung']))
  await testCase('p88-methods-trees', () => p88MethodChecks('objects with arrows: stepping into methods (P88), with trees', ['Baum']))
  await testCase('p88-objects', () => p88Checks('objects with arrows: instances, reads and writes at the element (P88), «Kasten» and «Ersetzung»', ['Kasten', 'Ersetzung']))
  await testCase('p88-objects-trees', () => p88Checks('objects with arrows: instances, reads and writes at the element (P88), with trees', ['Baum']))
  await testCase('p87-instance-source', async () => {
    // P87 check 4: an instance opens its class's source, on hover; on a
    // touch screen a tap shows it, a second tap or a tap elsewhere hides it.
    const label = 'objects with arrows: an instance opens its class'
    try {
      for (const touch of [false, true]) {
        const page = touch
          ? await openEmbed({}, '?features=visualize,tree&cap=900', 760, origin, { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true })
          : await openEmbed({}, '?features=visualize,tree&cap=900')
        await page.emulateMedia({ reducedMotion: 'reduce' })
        const frame = page.frameLocator('#embed')
        await showProgram(page, frame, objectPrograms.klass)
        await showView(frame, 'Kasten')
        await setObjects(frame, true)
        await last(frame)
        const object = frame.locator('.visualizer-object[data-object-definition]').filter({ hasText: /^K/ }).first()
        assert.equal(await object.locator('.visualizer-object-label .visual-value-more-text').innerText(), 'K', 'the class name dotted')
        const box = frame.locator('#glp-object-definition-peek')
        const source = 'class K:\n    items = []'
        if (!touch) {
          await object.hover()
          await box.waitFor({ timeout: 5000 })
          assert.equal(await box.innerText(), source, `hover: the source of K: ${JSON.stringify(await box.innerText())}`)
          await frame.locator('.visualizer-step-count').hover()
          await box.waitFor({ state: 'detached', timeout: 5000 })
        } else {
          await object.tap()
          await box.waitFor({ timeout: 5000 })
          assert.equal(await box.innerText(), source, 'tap: the source of K')
          await object.tap()
          await box.waitFor({ state: 'detached', timeout: 5000 })
          await object.tap()
          await box.waitFor({ timeout: 5000 })
          await frame.locator('.visualizer-bar').tap({ position: { x: 5, y: 5 } })
          await box.waitFor({ state: 'detached', timeout: 5000 })
        }
        await page.close()
      }
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
  })
  await testCase('p83-objects-mark', async () => {
    // 8. A block whose program starts with the mark starts ticked; one
    // without it with the stored choice (off), and unticking is kept.
    const label = 'objects with arrows: the course mark'
    const marked = '# Visualizer: Objekte mit Pfeilen\nxs = [1]\n'
    const plain = 'xs = [1]\n'
    try {
      const page = await openEmbed({}, '?features=visualize&cap=900')
      const frame = page.frameLocator('#embed')
      await showProgram(page, frame, marked)
      assert.equal(await objectsChecked(frame), true, 'with the mark: ticked')
      await frame.locator('.visualizer-with-objects').waitFor({ timeout: 10000 })
      await setObjects(frame, false)
      assert.equal(await objectsChecked(frame), false, 'the learner can untick it')
      // The next block on the same page, without the mark: unticked.
      const other = await page.context().newPage()
      await other.route((url) => url.pathname === '/check-console.html', (route) => route.fulfill({ contentType: 'text/html', body: harness }))
      await other.goto(`${origin}/check-console.html?features=visualize&cap=900`)
      await other.waitForFunction(() => window.ready, null, { timeout: 120000 })
      const otherFrame = other.frameLocator('#embed')
      await showProgram(other, otherFrame, plain)
      assert.equal(await objectsChecked(otherFrame), false, 'without the mark: unticked')
      assert.equal(await otherFrame.locator('.visualizer-with-objects').count(), 0, 'without the mark: no objects')
      await page.close()
      // A fresh browser: without the mark, off.
      const fresh = await openEmbed({}, '?features=visualize&cap=900')
      const freshFrame = fresh.frameLocator('#embed')
      await showProgram(fresh, freshFrame, plain)
      assert.equal(await objectsChecked(freshFrame), false, 'a fresh block without the mark: unticked')
      await fresh.close()
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
  })
  await testCase('p83-objects-steps-alike', async () => {
    // 9. Every step looks the same however it is reached (P82), with the
    // objects: their order, places and arrows - forwards, backwards, by the
    // slider, the first and last step, after the option off and on again.
    const label = 'objects with arrows: steps alike however reached'
    const page = await openEmbed({}, '?features=visualize,tree&cap=900')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    const frame = page.frameLocator('#embed')
    const button = (name) => frame.getByRole('button', { name })
    const drawn = () => frame.locator('.visualizer-frame').evaluate((root) => {
      const canvas = root.querySelector('.visualizer-view > .visualizer-canvas')
      const canvasRect = canvas.getBoundingClientRect()
      const frameRect = root.getBoundingClientRect()
      const round = (d, dx, dy) => d.match(/-?\d+(\.\d+)?/g).map((number, index) => Math.round(Number(number) + (index % 2 === 0 ? dx : dy))).join(',')
      const layout = canvas.querySelector('.visualizer-with-objects')?.getBoundingClientRect()
      const arrows = [
        ...[...canvas.querySelectorAll('.visualizer-object-arrows > path')].map((path) => round(path.getAttribute('d'), layout.left - canvasRect.left, layout.top - canvasRect.top)),
        ...[...root.querySelectorAll('.visualizer-object-arrows--frame > path')].map((path) => `f:${round(path.getAttribute('d'), frameRect.left - canvasRect.left, frameRect.top - canvasRect.top)}`),
      ].sort()
      const places = [...canvas.querySelectorAll('.visualizer-object')].map((object) => { const rect = object.getBoundingClientRect(); return `${object.dataset.objectKey}@${Math.round(rect.left - canvasRect.left)},${Math.round(rect.top - canvasRect.top)}` })
      const transient = [...root.querySelectorAll('.visualizer-closing-boxes, .visualizer-flights')]
      for (const element of transient) element.style.display = 'none'
      const view = canvas.innerText
      for (const element of transient) element.style.display = ''
      return JSON.stringify({ arrows, places, view, footer: root.querySelector('.visualizer-globals')?.innerText ?? '' })
    })
    const moving = () => frame.locator('.visualizer-frame').evaluate((root) => root.ownerDocument.getAnimations().some((animation) => animation.playState === 'running') || root.querySelector('.visualizer-flights, .visualizer-closing-boxes') !== null)
    const settled = async () => {
      let last = null
      for (let tries = 0; tries < 40; tries += 1) {
        await new Promise((resolve) => setTimeout(resolve, 60))
        if (await moving()) continue
        const now = await drawn()
        if (now === last) return now
        last = now
      }
      return last ?? drawn()
    }
    const count = async () => Number(await frame.locator('.visualizer-scrubber').getAttribute('max')) + 2
    try {
      let first = true
      for (const [name, view] of [['shared', 'Kasten'], ['grid', 'Kasten'], ['grid', 'Ersetzung'], ['grid', 'Baum'], ['nonlocal', 'Kasten'], ['gone', 'Kasten'], ['konto', 'Kasten'], ['konto', 'Ersetzung']]) {
        const what = `${name} in ${view}`
        await showProgram(page, frame, objectPrograms[name])
        await showView(frame, view)
        if (first) { await setObjects(frame, true); first = false }
        const steps = await count()
        await button('Erster Schritt').click().catch(() => {})
        const seen = [await settled()]
        for (let index = 1; index < steps; index += 1) {
          await button('Nächster Schritt').click()
          seen.push(await settled())
        }
        assert.ok(seen.some((step) => JSON.parse(step).arrows.length > 0), `${what}: arrows to objects`)
        for (let index = steps - 2; index >= 0; index -= 1) {
          await button('Vorheriger Schritt').click()
          assert.equal(await settled(), seen[index], `${what}, step ${index} backwards`)
        }
        for (const index of [Math.floor(steps / 2), 2, steps - 2]) {
          await frame.locator('.visualizer-scrubber').fill(String(index - 1))
          assert.equal(await settled(), seen[index], `${what}, step ${index} by the slider`)
        }
        await button('Letzter Schritt').click()
        assert.equal(await settled(), seen[steps - 1], `${what}, the last step`)
        await button('Erster Schritt').click()
        assert.equal(await settled(), seen[0], `${what}, the first step`)
        // The option off and on again: traced again, the same step. Konto's
        // middle step is inside a method, which only the option steps
        // through (P88), so it's checked at a step of the module.
        const index = name === 'konto' ? 1 : Math.max(1, Math.floor(steps / 2))
        await frame.locator('.visualizer-scrubber').fill(String(index - 1))
        await settled()
        await setObjects(frame, false)
        await setObjects(frame, true)
        assert.equal(await settled(), seen[index], `${what}, step ${index} after the option off and on`)
      }
      console.log(`${label}: ok`)
    } catch (error) {
      failed += 1
      console.error(`${label}: ${error.message}`)
    }
    await page.close()
  })
  await testCase('p74b-output-leading-spaces', async () => {
    // P74 B (P59.2): a Run's output keeps its first line's leading spaces,
    // and the lines after it stay as printed. The run's final output
    // replaces what was streamed while it ran, so it's read once the run is
    // over: the console takes a REPL input only then.
    {
      const page = await openEmbed({})
      const frame = page.frameLocator('#embed')
      try {
        await page.evaluate((source) => window.send('run', source), 'print("  a")\nprint("b")\nprint("    c  d")\nprint(" e")\n')
        await frame.locator('.console').getByText('c  d').waitFor({ timeout: 60000 })
        await enterRepl(frame, '"fertig"')
        await frame.locator('.console').getByText("'fertig'").waitFor({ timeout: 30000 })
        assert.equal(await frame.locator('.console > pre').first().textContent(), '  a\nb\n    c  d\n e', 'the output as Python printed it')
        console.log('a Run\'s output keeps its first line\'s leading spaces: ok')
      } catch (error) {
        failed += 1
        console.error(error.message)
        console.error('console:', JSON.stringify(await consoleText(frame).catch(() => '?')))
      }
      await page.close()
    }
  })
  await testCase('input-not-isolated', async () => {
    // Without isolation (as in LiaScript): Python's error and the hint.
    {
      const page = await openEmbed({})
      const frame = page.frameLocator('#embed')
      try {
        await page.evaluate((source) => window.send('run', source), 'x = input("> ")\n')
        await frame.locator('.console').getByText('RuntimeError: input() is not available here').waitFor({ timeout: 60000 })
        assert.match(await consoleText(frame), /`?input\(\)`? funktioniert hier nicht/, 'the hint')
        assert.equal(await frame.locator('.input-dialog').count(), 0, 'no dialog')
        console.log('input() without isolation: error and hint: ok')
      } catch (error) {
        failed += 1
        console.error(error.message)
      }
      await page.close()
    }
  })
} finally {
  await browser.close()
  stopServer()
}
if (listOnly) {
  for (let index = 1; index <= shardCount; index++) {
    const names = [...caseNames].filter((name) => shardOf(name) === index)
    console.log(`shard ${index}/${shardCount} (${names.length}): ${names.join(' ')}`)
  }
  const unlisted = shardCount === shardMap.shards ? [...caseNames].filter((name) => shardMap.cases[name] === undefined) : []
  if (unlisted.length > 0) console.log(`not in console-shards.json (a part by their name): ${unlisted.join(' ')}`)
  process.exit(0)
}
// Each case's duration (console-shards.json is balanced by them), and the
// failed ones, with the part they ran in.
console.log(`\n${shardLabel}: ${timings.length} cases, ${(timings.reduce((sum, [, ms]) => sum + ms, 0) / 1000).toFixed(0)} s`)
for (const [name, ms] of timings) console.log(`  ${(ms / 1000).toFixed(1).padStart(6)} s  ${name}`)
if (failures.length > 0) {
  console.error(`${shardLabel}: failed: ${failures.join(', ')}`)
  if (process.env.GITHUB_ACTIONS) for (const name of failures) console.log(`::error title=test:console ${shardLabel}::${name} failed (see the log above)`)
}
if (failed > 0) process.exit(1)
console.log(`jsDelivr: ${cdn.size} files fetched once, ${served - cdn.size} requests served from memory.`)
console.log('Console browser checks passed.')
