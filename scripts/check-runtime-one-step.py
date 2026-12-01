"""Regression test (P75): a function of the traced program can be evaluated
in one step, like a library function. A comment line directly above its
"def" (exactly "# Visualizer: in einem Schritt") marks it, the menu's
choices ({qualified name: stepped through}) override the marks. Its call
then gets no pending step, no box and no steps of its body or of the
functions it calls, only its value at the call site; an error in it is the
call's. The trace says which functions the program defines
("stepFunctions"), in the order of their "def"s.

Runs the runtime with CPython (no Pyodide needed):
    python3 -B scripts/check-runtime-one-step.py
"""
import contextlib
import io
import json
import os
import sys
import tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RUNTIME = os.path.join(ROOT, "src", "runtime")
sys.path.insert(0, RUNTIME)  # for "import gturtle"

runtime = {"__name__": "glpython_runtime"}
for name in ("hints.py", "session.py", "visualizer.py"):
    with open(os.path.join(RUNTIME, name), encoding="utf-8") as handle:
        exec(compile(handle.read(), "<exec>", "exec"), runtime)

folder = tempfile.mkdtemp(prefix="glpython-one-step-")
sys.path.insert(0, folder)
failures = []

MARK = "# Visualizer: in einem Schritt\n"
LIBRARY = "def ist_liste(x):\n    return isinstance(x, list)\n"
with open(os.path.join(folder, "parser.py"), "w", encoding="utf-8") as handle:
    handle.write(LIBRARY)

# Etappe 5, slide 5.
MAIN = '''from parser import ist_liste

def ist_ausgewertet(baum):
    if ist_liste(baum):
        return False
    else:
        return True

def operator_anwenden(op, x, y):
    if op == "+":
        return x + y
    if op == "*":
        return x * y

def auswerten(baum):
    if ist_ausgewertet(baum):
        return baum
    return operator_anwenden(baum[0], auswerten(baum[1]), auswerten(baum[2]))

auswerten(['+', 2, ['*', 3, 4]])
'''
MARKED = MAIN.replace("def ist_ausgewertet", MARK + "def ist_ausgewertet").replace("def operator_anwenden", MARK + "def operator_anwenden")


def expect(label, got, want):
    if got != want:
        failures.append(f"{label}: got {got!r}, want {want!r}")


def captured(function, *args, **kwargs):
    with contextlib.redirect_stdout(io.StringIO()):
        return function(*args, **kwargs)


def trace(source, choices=None, library=LIBRARY):
    runtime["_glpython_set_step_choices"](json.dumps(choices or {}))
    try:
        return json.loads(captured(runtime["_glpython_trace_program"], "main.py", {"main.py": source, "parser.py": library}, None))
    finally:
        runtime["_glpython_set_step_choices"]("{}")


def frames_of(result):
    return {step["frameId"]: step["func"] for step in result["trace"] if step["kind"] == "call-enter"}


def own_steps(result, functions):
    """The steps in the module and in boxes of `functions`, without the calls
    of other functions: what each such step shows."""
    frames = frames_of(result)
    shown = []
    for step in result["trace"]:
        if step["frameId"] != 0 and frames.get(step["frameId"]) not in functions:
            continue
        if step["kind"] == "call-pending" and step["label"] != "call auswerten(...)":
            continue
        shown.append((step["kind"], step["line"], step["col"], step["endLine"], step["endCol"], step["label"], step["valueText"], step["locals"]))
    return shown


plain = trace(MAIN)
marked = trace(MARKED)
expect("slide 5: the functions in the order of their defs", plain["stepFunctions"], [
    {"name": "ist_ausgewertet", "marked": False}, {"name": "operator_anwenden", "marked": False}, {"name": "auswerten", "marked": False}])
expect("slide 5, marked: the functions", marked["stepFunctions"], [
    {"name": "ist_ausgewertet", "marked": True}, {"name": "operator_anwenden", "marked": True}, {"name": "auswerten", "marked": False}])
expect("slide 5: steps without marks", len(plain["trace"]), 94)
expect("slide 5: steps with the helpers marked", len(marked["trace"]), 45)
expect("slide 5, marked: only auswerten's boxes", sorted(set(frames_of(marked).values())), ["auswerten"])
# The same file with the helpers ticked in the menu, so the lines agree.
ticked = trace(MARKED, {"ist_ausgewertet": True, "operator_anwenden": True})
expect("slide 5, marked: the steps of auswerten unchanged", own_steps(marked, {"auswerten"}), own_steps(ticked, {"auswerten"}))
helper_calls = [(step["label"], step["valueText"], step["closesFrameId"]) for step in marked["trace"] if step["label"] in ("ist_ausgewertet(...)", "operator_anwenden(...)")]
expect("slide 5, marked: each helper call one step to its value", helper_calls, [
    ("ist_ausgewertet(...)", "False", None), ("ist_ausgewertet(...)", "True", None), ("ist_ausgewertet(...)", "False", None),
    ("ist_ausgewertet(...)", "True", None), ("ist_ausgewertet(...)", "True", None), ("operator_anwenden(...)", "12", None), ("operator_anwenden(...)", "14", None)])
expect("slide 5, marked: no pending step for a helper", [step["label"] for step in marked["trace"] if step["kind"] == "call-pending"], ["call auswerten(...)"] * 5)

# The menu's choices: ticking a marked function brings its steps back,
# unticking an unmarked one takes them away.
# P76.1: ticking one helper brings its calls' steps back - five calls of
# ist_ausgewertet with 6 steps each, two of operator_anwenden with 19 between them.
expect("slide 5, marked, ist_ausgewertet ticked", len(trace(MARKED, {"ist_ausgewertet": True})["trace"]), 75)
expect("slide 5, marked, operator_anwenden ticked", len(trace(MARKED, {"operator_anwenden": True})["trace"]), 64)
expect("marked, ticked in the menu: as without marks", [(step["kind"], step["label"], step["valueText"], step["frameId"]) for step in ticked["trace"]],
       [(step["kind"], step["label"], step["valueText"], step["frameId"]) for step in plain["trace"]])
expect("unmarked, unticked in the menu: as marked", len(trace(MAIN, {"ist_ausgewertet": False, "operator_anwenden": False})["trace"]), 45)
expect("unticked: the marks stay what the source says", trace(MAIN, {"ist_ausgewertet": False})["stepFunctions"][0], {"name": "ist_ausgewertet", "marked": False})
expect("a choice for a name the program doesn't define changes nothing", trace(MAIN, {"gibt_es_nicht": False})["trace"], plain["trace"])

# A recursive function in one step: the whole call is one step.
recursive = trace(MAIN, {"auswerten": False})
expect("auswerten in one step: no box", frames_of(recursive), {})
expect("auswerten in one step: one step to its value", [(step["kind"], step["label"], step["valueText"]) for step in recursive["trace"][4:]], [("eval", "auswerten(...)", "14")])

# An error in a function evaluated in one step: at its call.
FAILING = MARK + "def kehrwert(x):\n    return hilfe(x)\n\ndef hilfe(x):\n    return 1 / x\n\nprint(kehrwert(0))\n"
failing = trace(FAILING)
last = failing["trace"][-1]
expect("an error in one step: the error step", (last["kind"], last["line"], last["frameId"], last["label"]), ("error", 8, 0, "ZeroDivisionError: division by zero"))
expect("an error in one step: at the call", (last["col"], last["endCol"]), (6, 17))
expect("an error in one step: the message", failing["errorMessage"], "ZeroDivisionError: division by zero")
expect("an error in one step: no box", frames_of(failing), {})
expect("an error in one step: the traceback", failing["error"], 'Traceback (most recent call last):\n  File "main.py", line 8, in <module>\n    print(kehrwert(0))\nZeroDivisionError: division by zero\n')
# The same function stepped through still fails in its own box.
stepped = trace(FAILING, {"kehrwert": True})
expect("stepped through: the error in hilfe's box", (stepped["trace"][-1]["line"], frames_of(stepped).get(stepped["trace"][-1]["frameId"])), (6, "hilfe"))

# P76: the frames of the error, from the call evaluated in one step down to
# where it failed, outermost first, as a box shows each at that moment.
def frames(result):
    return [(frame["func"], frame["locals"], frame["line"], frame["col"], frame["endCol"], [text for _, text, *_ in frame["paramAnnotations"]]) for frame in result["trace"][-1]["oneStep"]["frames"]]
SUMME = MARK + "def kehrwert(x):\n    return 1 / x\n\ndef summe_kehrwerte(a, b):\n    return kehrwert(a) + kehrwert(b)\n\nprint(summe_kehrwerte(2, 0))\n"
summe = trace(SUMME)
expect("an error in one step: its frame", frames(summe), [("kehrwert", {"x": "0"}, 3, 11, 16, ["=0"])])
expect("an error in one step: at the call", (summe["trace"][-1]["line"], summe["trace"][-1]["col"]), (6, 25))
expect("an error in one step: nothing printed", "output" in summe["trace"][-1]["oneStep"], False)
expect("an error in one step: in the frame below too", frames(failing), [("kehrwert", {"x": "0"}, 3, 11, 19, ["=0"]), ("hilfe", {"x": "0"}, 6, 11, 16, ["=0"])])
countdown = trace(MARK + "def countdown(n):\n    print(n)\n    return 10 / n + countdown(n - 1)\n\ncountdown(3)\n")
expect("a recursive function in one step failing at depth 4", frames(countdown), [
    ("countdown", {"n": "3"}, 4, 20, 36, ["=3"]), ("countdown", {"n": "2"}, 4, 20, 36, ["=2"]),
    ("countdown", {"n": "1"}, 4, 20, 36, ["=1"]), ("countdown", {"n": "0"}, 4, 11, 17, ["=0"])])
expect("a recursive function in one step: what it printed", countdown["trace"][-1]["oneStep"]["output"], [0, 8])
nested = trace(MARK + "def aussen(x):\n    y = x * 2\n    return innen(y) + 1\n\n" + MARK + "def innen(x):\n    return 1 / x\n\naussen(0)\n")
expect("a marked function failing in another marked one: both frames", frames(nested), [("aussen", {"x": "0", "y": "0"}, 4, 11, 19, ["=0"]), ("innen", {"x": "0"}, 8, 11, 16, ["=0"])])
# P77: what each frame shows in place at the error, as the visualizer's own
# steps would have put it there (node ids into the frame's source).
def shown(result):
    return [sorted(text for _, text in frame["substitutions"]) for frame in result["trace"][-1]["oneStep"]["frames"]]
fakultaet = trace(MARK + "def fakultaet(n):\n    if n == 0:\n        return 1\n    return n / (n - 2) * fakultaet(n - 1)\n\nfakultaet(5)\n")
expect("block 5: four frames, the last with n = 2", [frame["locals"] for frame in fakultaet["trace"][-1]["oneStep"]["frames"]], [{"n": "5"}, {"n": "4"}, {"n": "3"}, {"n": "2"}])
expect("block 5: the values in place", shown(fakultaet), [
    ["1.6666666666666667", "3", "4", "5", "5", "5", "5", "False"],
    ["2", "2.0", "3", "4", "4", "4", "4", "False"],
    ["1", "2", "3", "3", "3", "3", "3.0", "False"],
    ["0", "2", "2", "2", "False"]])
expect("block 4: x in place", shown(summe), [["0"]])
loop = trace(MARK + "def f(xs):\n    for x in xs:\n        y = 1 / x\n    return y\n\nf([2, 1, 0])\n")
expect("a loop in one step: its variable's annotation", [frame["annotations"] for frame in loop["trace"][-1]["oneStep"]["frames"]][0][0][1], "=0")
expect("a loop in one step: only this round's values", sorted(text for _, text in loop["trace"][-1]["oneStep"]["frames"][0]["substitutions"]), ["0"])
deep = trace(MARK + "def countdown(n):\n    return countdown(n - 1)\n\ncountdown(5)\n")
expect("block 7: a RecursionError, every frame", (deep["errorMessage"].split(":")[0], len(deep["trace"][-1]["oneStep"]["frames"]) > 100), ("RecursionError", True))
expect("stepped through: no frames of one step", "oneStep" in stepped["trace"][-1], False)
caught = trace(MARK + "def f(x):\n    return 1 / x\n\ntry:\n    f(0)\nexcept ZeroDivisionError:\n    pass\nprint(1 / 0)\n")
expect("an error caught after a call in one step: not the later error's", "oneStep" in caught["trace"][-1], False)
# P76.4: what a call in one step printed, on its step; nothing without.
printing2 = trace(MARK + "def gruss(name):\n    print('Hallo', name)\n    print('Tschüss')\n\n" + MARK + "def doppelt(x):\n    return 2 * x\n\ngruss('Ada')\ny = doppelt(4)\n")
expect("printing in one step: its step shows None and what it printed", [(step["label"], step["valueText"], step.get("oneStep")) for step in printing2["trace"] if step["label"] in ("gruss(...)", "doppelt(...)")],
       [("gruss(...)", "None", {"output": [0, 18]}), ("doppelt(...)", "8", None)])
expect("printing in one step: the range", printing2["output"][0:18], "Hallo Ada\nTschüss\n")
expect("a stepped call: nothing of one step", [step for step in plain["trace"] if "oneStep" in step], [])

# Only that exact line directly above the def marks a function.
for label, source in [
    ("a blank line between", "# Visualizer: in einem Schritt\n\ndef f():\n    return 1\nf()\n"),
    ("other wording", "# visualizer: in einem schritt\ndef f():\n    return 1\nf()\n"),
    ("in the docstring", 'def f():\n    """# Visualizer: in einem Schritt"""\n    return 1\nf()\n'),
    ("a comment after code", "x = 1  # Visualizer: in einem Schritt\ndef f():\n    return 1\nf()\n"),
]:
    expect(f"not marked: {label}", trace(source)["stepFunctions"], [{"name": "f", "marked": False}])
expect("marked: indented, above a method", trace("class Baum:\n    # Visualizer: in einem Schritt\n    def tiefe(self):\n        return 1\nBaum().tiefe()\n")["stepFunctions"], [{"name": "Baum.tiefe", "marked": True}])
expect("marked: above the decorator", trace("import functools\n# Visualizer: in einem Schritt\n@functools.cache\ndef f():\n    return 1\nf()\n")["stepFunctions"], [{"name": "f", "marked": True}])
expect("nested functions: named with the one around", trace("def aussen():\n    def innen():\n        return 1\n    return innen()\naussen()\n")["stepFunctions"], [{"name": "aussen", "marked": False}, {"name": "aussen.innen", "marked": False}])
inner_off = trace("def aussen():\n    def innen():\n        return 1\n    return innen() + 1\nprint(aussen())\n", {"aussen.innen": False})
expect("a nested function in one step", (sorted(set(frames_of(inner_off).values())), inner_off["output"]), (["aussen"], "2\n"))
# The imported function isn't listed, also when it's the library's.
expect("library functions aren't listed", [entry["name"] for entry in plain["stepFunctions"]], ["ist_ausgewertet", "operator_anwenden", "auswerten"])

# An endless loop in one step ends at the limit, as a trace does.
endless = trace(MARK + "def f():\n    while True:\n        pass\nf()\n")
expect("an endless loop in one step: cut off", endless["truncated"], True)

# What the function prints and draws still happens, in its step.
printing = trace(MARK + "def f(x):\n    print('in f', x)\n    return x\nprint(f(1) + f(2))\n")
expect("printing in one step: the output", printing["output"], "in f 1\nin f 2\n3\n")
expect("printing in one step: each call its own", [step.get("oneStep") for step in printing["trace"] if step["label"] == "f(...)"], [{"output": [0, 7]}, {"output": [7, 14]}])
values = [(step["label"], step["stdoutLen"]) for step in printing["trace"] if step["label"] == "f(...)"]
expect("printing in one step: the output with its call", values, [("f(...)", 7), ("f(...)", 14)])

# A REPL input: the session's file says what is marked.
main_path = os.path.join(folder, "main.py")[1:]
with open("/" + main_path, "w", encoding="utf-8") as handle:
    handle.write(MARKED)
sources = {main_path: MARKED, os.path.join(folder, "parser.py")[1:]: LIBRARY}
runtime["_glpython_invalidate_modules"](json.dumps(["/" + path for path in sources]))
captured(runtime["_glpython_run_project"], "/" + main_path)
repl = json.loads(captured(runtime["_glpython_run_visual_repl"], "auswerten(['+', 1, 2])", json.dumps(sources), main_path))
expect("a REPL input: the file's functions", [entry["name"] for entry in repl["stepFunctions"]], ["ist_ausgewertet", "operator_anwenden", "auswerten"])
expect("a REPL input: the marked ones in one step", sorted(set(frames_of(repl).values())), ["auswerten"])
runtime["_glpython_set_step_choices"](json.dumps({"operator_anwenden": True}))
repl = json.loads(captured(runtime["_glpython_run_visual_repl"], "auswerten(['+', 1, 2])", json.dumps(sources), main_path))
runtime["_glpython_set_step_choices"]("{}")
expect("a REPL input: a marked one ticked", sorted(set(frames_of(repl).values())), ["auswerten", "operator_anwenden"])

if failures:
    print("\n".join(failures))
    sys.exit(f"{len(failures)} one-step check(s) failed.")
print("Runtime one-step checks passed.")
