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
