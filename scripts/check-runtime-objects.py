"""Regression test (P83): objects with arrows. Display only: traced with
objects (`_glpython_set_pointers`), a program has the same steps, values and
output as without them, and without them no step carries anything of it.
With them:
- two names for one list point to one object, which shows the change;
- `[[0] * 3] * 3`: one outer list, its three elements the same inner one;
- a closure is an object with its cells; two counters, two cells;
- an object nothing points to any more is gone in the next step;
- an error step keeps the objects of the boxes open at the error.

Runs the runtime with CPython (no Pyodide needed):
    python3 -B scripts/check-runtime-objects.py
"""
import contextlib
import io
import json
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RUNTIME = os.path.join(ROOT, "src", "runtime")
sys.path.insert(0, RUNTIME)  # for "import gturtle"

runtime = {"__name__": "glpython_runtime"}
for name in ("hints.py", "session.py", "visualizer.py"):
    with open(os.path.join(RUNTIME, name), encoding="utf-8") as handle:
        exec(compile(handle.read(), "<exec>", "exec"), runtime)

failures = []


def expect(label, got, want):
    if got != want:
        failures.append(f"{label}: got {got!r}, want {want!r}")


def trace(source, pointers):
    runtime["_glpython_set_pointers"](pointers)
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            return json.loads(runtime["_glpython_trace_program"]("main.py", {"main.py": source}, None))
    finally:
        runtime["_glpython_set_pointers"](False)


POINTER_FIELDS = ("objects", "valueObject", "annotateObject")


def objects_at(result, index):
    objects = {}
    for step in result["trace"][: index + 1]:
        for key, description in (step.get("objects") or {}).items():
            if description is None:
                objects.pop(key, None)
            else:
                objects[key] = description
    return objects


PROGRAMS = {
    "shared": "a = [1, 2]\nb = a\nb.append(3)\nprint(a)\n",
    "argument": "def null_anhaengen(xs):\n    xs.append(0)\n\nzahlen = [4, 5]\nnull_anhaengen(zahlen)\nprint(zahlen)\n",
    "grid": "gitter = [[0] * 3] * 3\ngitter[0][0] = 1\nprint(gitter)\n",
    "defaults": "def f(x, acc=[]):\n    acc.append(x)\n    return acc\n\nf(1)\nprint(f(2))\n",
    "nonlocal": "def make_counter():\n    count = 0\n    def inc():\n        nonlocal count\n        count += 1\n        return count\n    return inc\n\na = make_counter()\nb = make_counter()\nprint(a())\nprint(a())\nprint(b())\n",
    "closure": "def outer_function(x):\n    def inner_function(y):\n        return x + y\n    return inner_function\n\nclosure = outer_function(10)\nprint(closure(5))\n",
    "gone": "xs = []\nfor i in range(4):\n    xs = xs + [i]\n",
    "instance": "class Punkt:\n    def __init__(self, x):\n        self.x = x\n\np = Punkt([1])\nd = {'p': p}\nt = (1, p.x)\ns = {1}\n",
    "error": "def f(xs):\n    xs.append(1)\n    return xs[5]\n\nf([0])\n",
    "one step": "# Visualizer: in einem Schritt\ndef g(xs):\n    return xs[9]\n\ndef f(ys):\n    return g(ys)\n\nprint(f([1]))\n",
}

# Display only: the same steps, values and output; nothing without them.
for name, source in PROGRAMS.items():
    plain = trace(source, False)
    with_objects = trace(source, True)
    expect(f"{name}: no pointer fields without the option", [field for step in plain["trace"] for field in POINTER_FIELDS if field in step], [])
    expect(f"{name}: pointers flag", (plain["pointers"], with_objects["pointers"]), (False, True))
    expect(f"{name}: output", with_objects["output"], plain["output"])
    expect(f"{name}: error", with_objects["error"], plain["error"])
    strip = lambda step: {key: value for key, value in step.items() if key not in POINTER_FIELDS + ("locals", "frameLocals", "paramAnnotations", "shortForm", "fullValues", "trees", "functionTexts", "oneStep", "cells")}
    comparable = lambda result: re.sub(r"( at 0x|\\u2026)[0-9a-f]+>", r"\1…>", json.dumps([strip(step) for step in result["trace"]]))
    expect(f"{name}: the same steps", comparable(with_objects), comparable(plain))

# Two names, one list; it shows the append.
result = trace(PROGRAMS["shared"], True)
end = result["trace"][-1]
objects = objects_at(result, len(result["trace"]) - 1)
locals_ = {}
for step in result["trace"]:
    if step["frameId"] == 0:
        locals_.update(step["locals"])
expect("shared: a and b", (locals_["a"], locals_["b"]), ("object#1", "object#1"))
expect("shared: the list", objects["object#1"]["items"], [["0", "1"], ["1", "2"], ["2", "3"]])

# One outer list, the same inner one three times; the inner one first.
result = trace(PROGRAMS["grid"], True)
objects = objects_at(result, len(result["trace"]) - 1)
expect("grid: the lists", sorted(objects), ["object#1", "object#2"])
expect("grid: the outer list", [value for _, value in objects["object#2"]["items"]], ["object#1"] * 3)
expect("grid: the inner list", [value for _, value in objects["object#1"]["items"]], ["1", "0", "0"])

# Two counters: two functions, each with its own cell.
result = trace(PROGRAMS["nonlocal"], True)
objects = objects_at(result, len(result["trace"]) - 1)
expect("nonlocal: the objects", [(objects[key]["kind"], objects[key].get("label")) for key in sorted(objects, key=lambda key: int(key[7:]))], [("cell", None), ("function", "inc"), ("cell", None), ("function", "inc")])
cells = [objects[objects[key]["items"][0][1]]["items"][0][1] for key in sorted(objects, key=lambda key: int(key[7:])) if objects[key]["kind"] == "function"]
expect("nonlocal: the cells' values", cells, ["2", "1"])

# The closure's call: x is the cell its function keeps.
result = trace(PROGRAMS["closure"], True)
enter = next(step for step in result["trace"] if step["kind"] == "call-enter" and step["func"] == "inner_function")
objects = objects_at(result, enter["step"])
function = next(description for description in objects.values() if description["kind"] == "function")
expect("closure: x in the call", enter["locals"]["x"], function["items"][0][1])
expect("closure: the cell", objects[enter["locals"]["x"]], {"kind": "cell", "items": [[None, "10"]]})

# Gone in the next step: at most the current list and the new one.
result = trace(PROGRAMS["gone"], True)
counts = [len(objects_at(result, index)) for index in range(len(result["trace"]))]
expect("gone: at most two lists", max(counts), 2)
expect("gone: one at the end", counts[-1], 1)

# An instance, a dict holding it, a tuple with a list in it, a set.
result = trace(PROGRAMS["instance"], True)
objects = objects_at(result, len(result["trace"]) - 1)
locals_ = result["trace"][-1]["locals"]
expect("instance: the row of the tuple", locals_["t"], "(1, \x00" + objects[locals_["p"]]["items"][0][1] + "\x00)")
expect("instance: its kind and label", (objects[locals_["p"]]["kind"], objects[locals_["p"]]["label"]), ("instance", "Punkt"))
expect("instance: the dict", objects[locals_["d"]]["items"], [["'p'", locals_["p"]]])
expect("instance: the set", objects[locals_["s"]]["items"], [[None, "1"]])

# The error step keeps the box's list; a failed one-step call's too.
result = trace(PROGRAMS["error"], True)
expect("error: the list at the error", [description["items"] for description in objects_at(result, len(result["trace"]) - 1).values()], [[["0", "0"], ["1", "1"]]])
result = trace(PROGRAMS["one step"], True)
end = result["trace"][-1]
expect("one step: the frames' list", [description["items"] for description in objects_at(result, len(result["trace"]) - 1).values()], [[["0", "1"]]])
expect("one step: a frame's row", end["oneStep"]["frames"][0]["locals"]["xs"].startswith("object#"), True)

if failures:
    print("\n".join(failures))
    sys.exit(1)
print("Object checks passed.")
