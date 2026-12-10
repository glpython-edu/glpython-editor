import type { CoreStrings } from './GlPythonWorkspace'
import type { ErrorHint, ErrorHintContext } from './errorHints'

export type UiLocale = 'en' | 'de'

export const uiLocales: readonly UiLocale[] = ['en', 'de']

// The workspace's UI strings in every supported language - the only copy:
// the embed uses them directly and the glpython IDE builds its translations
// on top of them, so a course and the IDE use the same terms.
export const coreStrings: Record<UiLocale, CoreStrings> = {
  en: {
    exitVisualizer: 'Exit visualizer',
    readyOutput: 'No output yet – run the code.',
    resetOutput: 'Reset',
    visualize: 'Visualize',
    visualizing: 'Visualizing...',
    runProject: 'Run',
    running: 'Running...',
    runningOutput: (mainFile) => `Running ${mainFile} and its project files...`,
    visualizerBeforeStart: 'Before execution',
    visualizerStepOf: (current, total) => `Step ${current} of ${total}`,
    visualizerNoSteps: 'No steps recorded. Run a program with at least one statement first.',
    visualizerRestart: 'Restart',
    visualizerPrevStep: 'Previous step',
    visualizerFirstStep: 'First step',
    visualizerLastStep: 'Last step',
    visualizerOptions: 'Options',
    visualizerNextStep: 'Next step',
    visualizerAnimate: 'Animate steps',
    visualizerError: (message) => `Visualizer error: ${message}`,
    visualizerTruncated: 'Trace stopped after too many steps (likely an infinite loop). Showing what ran so far.',
    visualizerShowFullValue: 'Show the full value',
    visualizerValueLength: (length, kind) => kind === 'str' ? `${length} ${length === 1 ? 'character' : 'characters'}` : kind === 'dict' ? `${length} ${length === 1 ? 'entry' : 'entries'}` : `${length} ${length === 1 ? 'item' : 'items'}`,
    visualizerFullValueTitle: (name) => name ?? 'Value',
    visualizerFullValueCut: 'Only the beginning of this value is shown: it is too long.',
    visualizerGlobals: 'Global variables',
    visualizerCloseFullValue: 'Close',
    visualizerListTrees: 'Show lists as trees',
    showTree: 'Show tree',
    replShowTree: 'Tree',
    visualizerCollapsedCalls: (count, call) => `… ${count} more calls${call ? ` of ${call}` : ''} …`,
    replInputLabel: 'Python input',
    replDefinitionHint: 'Definitions belong in the file.',
    replVisualizeEntry: 'Visualize',
    replReplayNote: (reason) => reason === 'input'
      ? "Can't be visualized: the history up to here uses input()."
      : "Can't be visualized: replaying the history gave a different result, e.g. because of random numbers.",
    visualizerModeLabel: 'Display',
    visualizerModeBox: 'Box',
    visualizerModeSubstitution: 'Substitution',
    visualizerBoxHint: 'The box shows which return is executed.',
    visualizerTrees: 'Evaluate expressions as trees',
    visualizerObjectsOption: 'Show objects with arrows',
    visualizerObjects: 'Objects',
    visualizerObjectKinds: { list: 'List', dict: 'Dict', set: 'Set', cell: 'Cell' },
    visualizerObjectFunction: 'Function {name}',
    visualizerObjectKeeps: 'Remembers:',
    visualizerObjectClass: 'Class {name}',
    visualizerObjectDefault: 'Default',
    visualizerFromClass: (name) => `from class ${name}`,
    visualizerStepByStep: 'Step by step',
    visualizerEffect: 'Effect',
    visualizerPrinted: 'Printed:',
    visualizerRecursionTooDeep: 'Recursion too deep',
    visualizerFromEnclosing: (owner) => `from ${owner}`,
    visualizerFunctionPeek: 'Function {name}.',
    visualizerFunctionPeekInner: 'Function {name}, defined in {owner}.',
    visualizerFunctionPeekKeeps: 'Remembers: {cells}.',
    markdownViewLabel: 'Show the file',
    markdownPage: 'View',
    markdownText: 'Text',
    visualizerBoxReason: (reason) => ({
      locals: 'has local variables – the call is shown as a box.',
      branches: 'uses if to choose what runs – the call is shown as a box.',
      statements: 'has several statements – the call is shown as a box.',
      'no-return': "doesn't return an expression – the call is shown as a box.",
      expression: "returns an expression that can't be written out with its values – the call is shown as a box.",
    })[reason],
    copyChain: 'Copy → chain',
    copyChainDone: 'Copied',
    copyChainFailed: 'Could not copy',
    copyChainComments: 'Comments',
    stepImages: 'Steps as images …',
    stepImagesTitle: 'Steps as images',
    stepImagesFrom: 'From step',
    stepImagesTo: 'to step',
    stepImagesDownload: 'Download',
    stepImagesCancel: 'Cancel',
    stepImagesProgress: (done, total) => `${done} of ${total} …`,
    stepImagesFailed: 'The images could not be made',
    chainConditionComment: (condition, value) => `${condition} is ${value}`,
    chainLocalsComment: 'body with local variables',
    valueKindFunction: 'function',
    valueKindClass: 'class',
    valueKindModule: 'module',
    importedFrom: (origin) => `from ${origin}`,
    runTests: 'Tests',
    testsRunning: 'Running tests...',
    testsSummary: (passed, total) => `${passed} of ${total} examples passed`,
    testsNone: 'No examples found in docstrings.',
    testsLoadError: (message) => `The file could not be loaded: ${message}`,
    visualizeExample: 'Visualize example',
    testsPrintHint: (source, output) => `Note: ${source} printed ${output}, but returned None.`,
    testsUncoveredHeading: 'Not run by any example:',
    testsUncoveredLines: (start, end) => start === end ? `Line ${start}:` : `Lines ${start}\u2013${end}:`,
    testsAllCovered: 'Every line of the functions was run by at least one example. This doesn\'t show whether the examples also check the edge cases.',
    exampleGotExpected: (got, want) => `Got: ${got} \u00b7 Expected: ${want}`,
    errorHint: englishErrorHint,
    hintLabel: 'Hint:',
    testsExamplesError: (message) => `The examples could not be read: ${message}`,
    closeFile: (path) => `Close ${path}`,
    output: 'Console',
    stop: 'Stop',
    stoppedNote: 'Stopped. Python was restarted.',
    consoleSize: 'Console size',
    readOnlyFile: 'Read-only: this file can be read but not changed.',
    editorPlaceholder: 'Type code here',
    pyodideRuntime: 'Pyodide runtime',
    runsFile: (mainFile) => `Runs ${mainFile}`,
    noOutput: '(No output)',
    turtleGraphics: 'Turtle graphics',
    gturtleWindow: 'gturtle window',
    collapseGraphics: 'Hide graphics',
    expandGraphics: 'Expand graphics window',
    graphicsEmptyBefore: 'The drawing appears here when a project that imports',
    graphicsEmptyAfter: 'runs.',
    graphicsCollapsedLabel: 'Graphics',
    inputDialogTitle: 'Program input',
    programInputLabel: 'Input for the program',
    inputDialogFallbackPrompt: 'This program is asking for input:',
    inputPlaceholder: 'Type your answer...',
    inputCancel: 'Cancel',
    inputSubmit: 'Submit',
  },
  de: {
    exitVisualizer: 'Visualisierung beenden',
    readyOutput: 'Noch keine Ausgabe – Code ausführen.',
    resetOutput: 'Zurücksetzen',
    visualize: 'Visualisieren',
    visualizing: 'Visualisierung läuft...',
    runProject: 'Ausführen',
    running: 'Wird ausgeführt...',
    runningOutput: (mainFile) => `${mainFile} und die Projektdateien werden ausgeführt...`,
    visualizerBeforeStart: 'Vor der Ausführung',
    visualizerStepOf: (current, total) => `Schritt ${current} von ${total}`,
    visualizerNoSteps: 'Keine Schritte aufgezeichnet. Zuerst ein Programm mit mindestens einer Anweisung ausführen.',
    visualizerRestart: 'Neu starten',
    visualizerPrevStep: 'Vorheriger Schritt',
    visualizerFirstStep: 'Erster Schritt',
    visualizerLastStep: 'Letzter Schritt',
    visualizerOptions: 'Optionen',
    visualizerNextStep: 'Nächster Schritt',
    visualizerAnimate: 'Schritte animieren',
    visualizerError: (message) => `Fehler in der Visualisierung: ${message}`,
    visualizerTruncated: 'Die Aufzeichnung wurde nach zu vielen Schritten gestoppt (wahrscheinlich eine Endlosschleife). Es wird gezeigt, was bisher ausgeführt wurde.',
    visualizerShowFullValue: 'Ganzen Wert zeigen',
    visualizerValueLength: (length, kind) => kind === 'str' ? `${length} Zeichen` : kind === 'dict' ? `${length} ${length === 1 ? 'Eintrag' : 'Einträge'}` : `${length} ${length === 1 ? 'Wert' : 'Werte'}`,
    visualizerFullValueTitle: (name) => name ?? 'Wert',
    visualizerFullValueCut: 'Nur der Anfang dieses Werts wird gezeigt: Er ist zu lang.',
    visualizerGlobals: 'Globale Variablen',
    visualizerCloseFullValue: 'Schliessen',
    visualizerListTrees: 'Listen als Baum zeigen',
    showTree: 'Baum zeigen',
    replShowTree: 'Baum',
    visualizerCollapsedCalls: (count, call) => `… ${count} weitere Aufrufe${call ? ` von ${call}` : ''} …`,
    replInputLabel: 'Python-Eingabe',
    replDefinitionHint: 'Definitionen gehören in die Datei.',
    replVisualizeEntry: 'Visualisieren',
    replReplayNote: (reason) => reason === 'input'
      ? 'Kann nicht visualisiert werden: Der Verlauf bis hier verwendet input().'
      : 'Kann nicht visualisiert werden: Beim Wiederholen des Verlaufs kam etwas anderes heraus, z. B. wegen Zufallszahlen.',
    visualizerModeLabel: 'Darstellung',
    visualizerModeBox: 'Kasten',
    visualizerModeSubstitution: 'Ersetzung',
    visualizerBoxHint: 'Der Kasten zeigt, welches return ausgeführt wird.',
    visualizerTrees: 'Ausdrücke als Bäume auswerten',
    visualizerObjectsOption: 'Objekte mit Pfeilen zeigen',
    visualizerObjects: 'Objekte',
    visualizerObjectKinds: { list: 'Liste', dict: 'Dict', set: 'Menge', cell: 'Zelle' },
    visualizerObjectFunction: 'Funktion {name}',
    visualizerObjectKeeps: 'Merkt sich:',
    visualizerObjectClass: 'Klasse {name}',
    visualizerObjectDefault: 'Standardwert',
    visualizerFromClass: (name) => `aus Klasse ${name}`,
    visualizerStepByStep: 'Schritt für Schritt',
    visualizerEffect: 'Wirkung',
    visualizerPrinted: 'Ausgegeben:',
    visualizerRecursionTooDeep: 'Rekursion zu tief',
    visualizerFromEnclosing: (owner) => `aus ${owner}`,
    visualizerFunctionPeek: 'Funktion {name}.',
    visualizerFunctionPeekInner: 'Funktion {name}, definiert in {owner}.',
    visualizerFunctionPeekKeeps: 'Merkt sich: {cells}.',
    markdownViewLabel: 'Datei zeigen',
    markdownPage: 'Ansicht',
    markdownText: 'Text',
    visualizerBoxReason: (reason) => ({
      locals: 'hat lokale Variablen – der Aufruf wird als Kasten gezeigt.',
      branches: 'wählt mit if, was ausgeführt wird – der Aufruf wird als Kasten gezeigt.',
      statements: 'hat mehrere Anweisungen – der Aufruf wird als Kasten gezeigt.',
      'no-return': 'gibt keinen Ausdruck mit return zurück – der Aufruf wird als Kasten gezeigt.',
      expression: 'gibt einen Ausdruck zurück, der sich nicht mit Werten ausschreiben lässt – der Aufruf wird als Kasten gezeigt.',
    })[reason],
    copyChain: '→-Kette kopieren',
    copyChainDone: 'Kopiert',
    copyChainFailed: 'Kopieren nicht möglich',
    copyChainComments: 'Kommentare',
    stepImages: 'Schritte als Bilder …',
    stepImagesTitle: 'Schritte als Bilder',
    stepImagesFrom: 'Von Schritt',
    stepImagesTo: 'bis Schritt',
    stepImagesDownload: 'Herunterladen',
    stepImagesCancel: 'Abbrechen',
    stepImagesProgress: (done, total) => `${done} von ${total} …`,
    stepImagesFailed: 'Die Bilder konnten nicht erstellt werden',
    chainConditionComment: (condition, value) => `${condition} ist ${value}`,
    chainLocalsComment: 'Rumpf mit lokalen Variablen',
    valueKindFunction: 'Funktion',
    valueKindClass: 'Klasse',
    valueKindModule: 'Modul',
    importedFrom: (origin) => `aus ${origin}`,
    runTests: 'Tests',
    testsRunning: 'Tests laufen...',
    testsSummary: (passed, total) => `${passed} von ${total} Beispielen bestanden`,
    testsNone: 'Keine Beispiele in Docstrings gefunden.',
    testsLoadError: (message) => `Die Datei konnte nicht geladen werden: ${message}`,
    visualizeExample: 'Beispiel visualisieren',
    testsPrintHint: (source, output) => `Hinweis: ${source} hat ${output} ausgegeben, aber None zurückgegeben.`,
    testsUncoveredHeading: 'Von keinem Beispiel ausgeführt:',
    testsUncoveredLines: (start, end) => start === end ? `Zeile ${start}:` : `Zeilen ${start}\u2013${end}:`,
    testsAllCovered: 'Jede Zeile der Funktionen wurde von mindestens einem Beispiel ausgeführt. Ob die Beispiele auch die Grenzfälle prüfen, zeigt das nicht.',
    exampleGotExpected: (got, want) => `Erhalten: ${got} \u00b7 Erwartet: ${want}`,
    errorHint: germanErrorHint,
    hintLabel: 'Hinweis:',
    testsExamplesError: (message) => `Die Beispiele konnten nicht gelesen werden: ${message}`,
    closeFile: (path) => `${path} schliessen`,
    output: 'Konsole',
    stop: 'Stoppen',
    stoppedNote: 'Gestoppt. Python wurde neu gestartet.',
    consoleSize: 'Grösse der Konsole',
    readOnlyFile: 'Schreibgeschützt: Diese Datei kann gelesen, aber nicht geändert werden.',
    editorPlaceholder: 'Code hier eingeben',
    pyodideRuntime: 'Pyodide-Laufzeit',
    runsFile: (mainFile) => `Führt ${mainFile} aus`,
    noOutput: '(Keine Ausgabe)',
    turtleGraphics: 'Turtle-Grafik',
    gturtleWindow: 'gturtle-Fenster',
    collapseGraphics: 'Grafik ausblenden',
    expandGraphics: 'Grafikfenster ausklappen',
    graphicsEmptyBefore: 'Die Zeichnung erscheint hier, wenn ein Projekt läuft, das',
    graphicsEmptyAfter: 'importiert.',
    graphicsCollapsedLabel: 'Grafik',
    inputDialogTitle: 'Programmeingabe',
    programInputLabel: 'Eingabe für das Programm',
    inputDialogFallbackPrompt: 'Dieses Programm bittet um eine Eingabe:',
    inputPlaceholder: 'Antwort eingeben...',
    inputCancel: 'Abbrechen',
    inputSubmit: 'Bestätigen',
  },
}

// "`a`", "`a` and `b`", "`a`, `b` and `c`" - names as code, joined with the
// language's "and".
function codeList(names: string[], and: string): string {
  const codes = names.map((name) => `\`${name}\``)
  return codes.length < 2 ? codes.join('') : `${codes.slice(0, -1).join(', ')} ${and} ${codes[codes.length - 1]}`
}

// The hints below errors (see src/runtime/hints.py). German in Swiss spelling,
// neutral: statements and questions, never "du" or "Sie".
function germanErrorHint(hint: ErrorHint, context: ErrorHintContext): string | null {
  switch (hint.kind) {
    case 'name-not-defined':
      return `\`${hint.name}\` ist hier nicht definiert. Tippfehler oder Gross-/Kleinschreibung? Fehlt die Definition?${context === 'repl' ? ' Wurde die Datei schon ausgeführt?' : ''}`
    case 'missing-arguments':
      return hint.names.length === 1
        ? `\`${hint.function}\` erwartet mehr Argumente: Es fehlt ein Wert für ${codeList(hint.names, 'und')}.`
        : `\`${hint.function}\` erwartet mehr Argumente: Es fehlen Werte für ${codeList(hint.names, 'und')}.`
    case 'too-many-arguments':
      return `\`${hint.function}\` erwartet ${hint.expected === 0 ? 'keine Argumente' : hint.expected === 1 ? '1 Argument' : `${hint.expected} Argumente`}, erhalten hat es ${hint.given}.`
    case 'none-operand':
      return 'Ein Wert ist `None`. Fehlt in einer Funktion das `return`?'
    case 'text-plus-number':
      return 'Text und Zahl lassen sich nicht mit `+` verbinden.'
    case 'zero-division':
      return 'Ein Nenner ist 0 geworden. Wie lautet der Nenner, Schritt für Schritt ausgewertet?'
    case 'recursion':
      return 'Die Funktion ruft sich immer wieder selbst auf. Gibt es einen Fall, in dem sie ohne weiteren Aufruf ein Ergebnis zurückgibt?'
    case 'list-index':
      return 'Die Liste hat weniger Elemente, als der Index verlangt. Die Zählung beginnt bei 0.'
    case 'doctest-blank':
      return `Nach \`>>>\` fehlt ein Leerzeichen (Zeile ${hint.line}).`
    case 'input-unavailable':
      return '`input()` funktioniert hier nicht: Diese Seite kann nicht auf eine Eingabe warten. In der IDE fragt die Konsole danach.'
    default:
      return null
  }
}

function englishErrorHint(hint: ErrorHint, context: ErrorHintContext): string | null {
  switch (hint.kind) {
    case 'name-not-defined':
      return `\`${hint.name}\` isn't defined here. A typo or upper/lower case? Is the definition missing?${context === 'repl' ? ' Has the file been run yet?' : ''}`
    case 'missing-arguments':
      return hint.names.length === 1
        ? `\`${hint.function}\` expects more arguments: a value for ${codeList(hint.names, 'and')} is missing.`
        : `\`${hint.function}\` expects more arguments: values for ${codeList(hint.names, 'and')} are missing.`
    case 'too-many-arguments':
      return `\`${hint.function}\` expects ${hint.expected === 0 ? 'no arguments' : hint.expected === 1 ? '1 argument' : `${hint.expected} arguments`} but got ${hint.given}.`
    case 'none-operand':
      return 'A value is `None`. Is a function missing its `return`?'
    case 'text-plus-number':
      return "Text and a number can't be joined with `+`."
    case 'zero-division':
      return 'A denominator has become 0. What is the denominator, evaluated step by step?'
    case 'recursion':
      return 'The function keeps calling itself. Is there a case in which it returns a result without calling itself again?'
    case 'list-index':
      return 'The list has fewer elements than the index asks for. Counting starts at 0.'
    case 'doctest-blank':
      return `A space is missing after \`>>>\` (line ${hint.line}).`
    case 'input-unavailable':
      return "`input()` doesn't work here: this page can't wait for an answer. In the IDE, the console asks for it."
    default:
      return null
  }
}

// The first candidate language that is supported, by its primary subtag
// ("de-CH" -> "de"), or English. Hosts pass their candidates in order of
// precedence, e.g. the embed: the course's language, then the browser's;
// the IDE: the learner's explicit choice, then the browser's. Unsupported
// languages (e.g. "fr") just fall through to the next candidate.
export function resolveUiLocale(...candidates: Array<string | null | undefined>): UiLocale {
  for (const candidate of candidates) {
    const primary = candidate?.toLowerCase().split('-')[0]
    const locale = uiLocales.find((supported) => supported === primary)
    if (locale) return locale
  }
  return 'en'
}
