"""Regression test (P80): `global`, closures and `nonlocal` behave as in
Python. The visualizer must never give a different result from running the
program: each program's output (or error) under the visualizer is compared
with CPython's own. And what the boxes show:
- a global assigned in a function reaches the module's variables (the
  globals footer) at once, through the step's `frameLocals`;
- a call of an inner function lists the enclosing variables it uses after
  its own, with the function they belong to (the call-enter step's
  `enclosing`), their cells' current values in every step.

Runs the runtime with CPython (no Pyodide needed):
    python3 -B scripts/check-runtime-scopes.py
"""
import contextlib
import io
import json
import os
import re
import sys
import traceback

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RUNTIME = os.path.join(ROOT, "src", "runtime")
sys.path.insert(0, RUNTIME)  # for "import gturtle"

runtime = {"__name__": "glpython_runtime"}
for name in ("hints.py", "session.py", "visualizer.py"):
    with open(os.path.join(RUNTIME, name), encoding="utf-8") as handle:
        exec(compile(handle.read(), "<exec>", "exec"), runtime)

failures = []
MARK = "# Visualizer: in einem Schritt\n"


def expect(label, got, want):
    if got != want:
        failures.append(f"{label}: got {got!r}, want {want!r}")


def trace(source, choices=None):
    runtime["_glpython_set_step_choices"](json.dumps(choices or {}))
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            return json.loads(runtime["_glpython_trace_program"]("main.py", {"main.py": source}, None))
    finally:
        runtime["_glpython_set_step_choices"]("{}")


def python(source):
    """CPython's output, and its error's last line."""
    output = io.StringIO()
    error = None
    with contextlib.redirect_stdout(output):
        try:
            exec(compile(source, "main.py", "exec"), {"__name__": "__main__"})
        except BaseException as caught:
            error = traceback.format_exception_only(type(caught), caught)[-1].strip()
    return output.getvalue(), error


def same_as_python(label, source):
    result = trace(source)
    want_output, want_error = python(source)
    expect(f"{label}: output", result["output"], want_output)
    expect(f"{label}: error", result.get("errorMessage"), want_error)
    return result


def locals_up_to(steps, upto, frame_id):
    """What the UI shows for a frame (buildLocalsUpTo)."""
    shown = {}
    for step in steps:
        if step["step"] > upto:
            break
        if step["frameId"] == frame_id:
            if step["locals"]:
                shown = step["locals"]
        elif str(frame_id) in step.get("frameLocals", {}):
            shown = step["frameLocals"][str(frame_id)]
    return shown


COUNTER = """n = 0
def counter():
    global n
    n = n + 1
    print(n)

counter()
counter()
counter()
"""

CLOSURE = """def outer_function(x):
    # Outer function: takes 'x' and defines inner_function
    def inner_function(y):
        return x + y  # 'x' is remembered from outer_function
    return inner_function  # Returns inner function (closure)

# Create a closure with x = 10
closure = outer_function(10)

# Call the closure with different values of 'y'
print(closure(5))
print(closure(20))
"""

NONLOCAL = """def make_counter():
    count = 0
    def inc():
        nonlocal count
        count = count + 1
        return count
    return inc

a = make_counter()
b = make_counter()
print(a(), a(), a(), b())
"""

# Bug 1: the global is written back, and the footer sees it at once.
result = same_as_python("global counter", COUNTER)
steps = result["trace"]
prints = [step for step in steps if step["kind"] == "eval" and step["label"].startswith("print(")]
expect("global counter: three prints", len(prints), 3)
expect("global counter: n in the footer after each print", [locals_up_to(steps, step["step"], 0).get("n") for step in prints], ["1", "2", "3"])
assigns = [step for step in steps if step["kind"] == "exec" and step["label"].startswith("n = ") and step["frameId"] != 0]
expect("global counter: the assignment's step updates the module", [step.get("frameLocals", {}).get("0", {}).get("n") for step in assigns], ["1", "2", "3"])
expect("global counter: n not a local of counter", [step["locals"].get("n") for step in assigns], [None, None, None])

# Bug 2: closures.
result = same_as_python("closure", CLOSURE)
steps = result["trace"]
enters = [step for step in steps if step["kind"] == "call-enter" and step["func"] == "inner_function"]
expect("closure: two calls of inner_function", len(enters), 2)
expect("closure: x from outer_function", [step.get("enclosing") for step in enters], [{"x": "outer_function"}] * 2)
expect("closure: closure(5) shows y, then x", list(enters[0]["locals"].items()), [("y", "5"), ("x", "10")])
expect("closure: closure(20) shows y, then x", list(enters[1]["locals"].items()), [("y", "20"), ("x", "10")])
outer = next(step for step in steps if step["kind"] == "call-enter" and step["func"] == "outer_function")
expect("closure: outer_function has x as its own", outer.get("enclosing"), None)
expect("closure: outer_function's x", outer["locals"], {"x": "10"})

# nonlocal: each make_counter() makes its own cell, shared by the calls.
result = same_as_python("nonlocal counter", NONLOCAL)
steps = result["trace"]
incs = [step for step in steps if step["kind"] == "call-enter" and step["func"] == "inc"]
expect("nonlocal counter: count from make_counter", [step.get("enclosing") for step in incs], [{"count": "make_counter"}] * 4)
expect("nonlocal counter: count at each call's start", [step["locals"].get("count") for step in incs], ["0", "1", "2", "0"])
ends = []
for enter in incs:
    returned = next(step for step in steps if step["step"] > enter["step"] and step["frameId"] == enter["frameId"] and step["kind"] == "exec" and step["label"].startswith("count = "))
    ends.append(returned["locals"].get("count"))
expect("nonlocal counter: count after each assignment", ends, ["1", "2", "3", "1"])

# The same, with the functions evaluated in one step (P75).
for label, source in (("global counter", COUNTER), ("closure", CLOSURE), ("nonlocal counter", NONLOCAL)):
    marked = re.sub(r"^def (counter|outer_function|make_counter)\b", MARK + r"def \1", source, flags=re.M)
    marked = re.sub(r"^    def (inner_function|inc)\b", "    " + MARK + r"    def \1", marked, flags=re.M)
    expect(f"{label}, in one step: marked", marked.count(MARK), 1 if label == "global counter" else 2)
    same_as_python(f"{label}, in one step", marked)
result = trace(COUNTER.replace("def counter", MARK + "def counter"))
last_print = [step for step in result["trace"] if step["kind"] == "eval" and step["label"].startswith("print(")]
expect("global counter in one step: n in the footer", locals_up_to(result["trace"], result["trace"][-1]["step"], 0).get("n"), "3")

# Unchanged: a global only read; reading a local before assigning it.
same_as_python("a global only read", "faktor = 3\ndef mal(x):\n    return faktor * x\n\nprint(mal(4))\n")
same_as_python("UnboundLocalError", "n = 0\ndef f():\n    print(n)\n    n = 1\n\nf()\n")
result = trace("n = 0\ndef f():\n    print(n)\n    n = 1\n\nf()\n")
expect("UnboundLocalError: the message", result.get("errorMessage"), "UnboundLocalError: cannot access local variable 'n' where it is not associated with a value")

# More cases where the result must be Python's.
CASES = {
    "nested three deep": "def a(x):\n    def b(y):\n        def c(z):\n            return x + y + z\n        return c\n    return b\n\nprint(a(1)(2)(3))\n",
    "a parameter as a cell": "def f(x):\n    g = lambda: x * 2\n    x = x + 1\n    return g()\n\nprint(f(5))\n",
    "a lambda's closure": "def adder(n):\n    return lambda x: x + n\n\nplus3 = adder(3)\nprint(plus3(4), adder(10)(1))\n",
    "closures in a loop share the cell": "def make():\n    fs = []\n    for i in range(3):\n        def f():\n            return i\n        fs.append(f)\n    return [g() for g in fs]\n\nprint(make())\n",
    "global without assignment first": "def setze():\n    global wert\n    wert = 5\n\nsetze()\nprint(wert)\n",
    "global augmented": "summe = 0\ndef dazu(x):\n    global summe\n    summe += x\n\nfor k in range(4):\n    dazu(k)\nprint(summe)\n",
    "nonlocal augmented": "def zaehler():\n    n = 0\n    def plus():\n        nonlocal n\n        n += 1\n        return n\n    plus()\n    plus()\n    return n\n\nprint(zaehler())\n",
    "a free variable assigned after the def": "def f():\n    def g():\n        return v\n    v = 7\n    return g()\n\nprint(f())\n",
    "a free variable not yet assigned": "def f():\n    def g():\n        return v\n    r = g()\n    v = 7\n    return r\n\nf()\n",
    "a local shadows the global": "x = 1\ndef f():\n    x = 2\n    return x\n\nprint(f(), x)\n",
    "a global read inside an inner function": "basis = 10\ndef aussen():\n    def innen(k):\n        return basis + k\n    return innen(1)\n\nprint(aussen())\n",
    "recursion through a closure": "def mache():\n    def fak(n):\n        if n == 0:\n            return 1\n        return n * fak(n - 1)\n    return fak\n\nprint(mache()(5))\n",
    "del of a global": "x = 1\ndef weg():\n    global x\n    del x\n\nweg()\nprint('x' in globals())\n",
    "a comprehension using an enclosing variable": "def f(k):\n    def g(xs):\n        return [x * k for x in xs]\n    return g([1, 2])\n\nprint(f(3))\n",
}
for label, source in CASES.items():
    same_as_python(label, source)

# A REPL input after a Run: the session's closures keep their cells.
import tempfile
folder = tempfile.mkdtemp(prefix="glpython-scopes-")
sys.path.insert(0, folder)
for label, program, source, want_output, want_value in (
    ("closure", CLOSURE, "closure(5)", "", "15"),
    ("nonlocal counter", NONLOCAL, "a()", "", "4"),
):
    main_path = os.path.join(folder, "main.py")[1:]
    with open("/" + main_path, "w", encoding="utf-8") as handle:
        handle.write(program)
    sources = {main_path: program}
    runtime["_glpython_invalidate_modules"](json.dumps(["/" + main_path]))
    with contextlib.redirect_stdout(io.StringIO()):
        runtime["_glpython_run_project"]("/" + main_path)
        repl = json.loads(runtime["_glpython_run_visual_repl"](source, json.dumps(sources), main_path))
    expect(f"REPL {label}: no error", repl.get("errorMessage"), None)
    # (A traced input reports its value only in a replay: the call's step.)
    expect(f"REPL {label}: the value", [step["valueText"] for step in repl.get("trace", []) if step["kind"] == "eval" and step["label"].endswith("(...)")][-1:], [want_value])
    enter = next((step for step in repl.get("trace", []) if step["kind"] == "call-enter"), {})
    expect(f"REPL {label}: the enclosing variable", sorted(enter.get("enclosing", {}).items()), [("x", "outer_function")] if label == "closure" else [("count", "make_counter")])

if failures:
    print("\n".join(failures))
    sys.exit(1)
print("Scope checks passed.")
