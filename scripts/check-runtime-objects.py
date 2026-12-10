"""Regression test (P83): objects with arrows. Display only: traced with
objects (`_glpython_set_pointers`), a program has the same steps, values and
output as without them, and without them no step carries anything of it.
With them:
- two names for one list point to one object, which shows the change;
- `[[0] * 3] * 3`: one outer list, its three elements the same inner one;
- a closure is an object with its cells; two counters, two cells;
- an object is shown while a binder reaches it (P86): a variable, a
  parameter, a cell, a default value, a class attribute; never for a value
  only the current expression has;
- a list changed in place changes the rows that show it in that step, with
  the option off too (P85);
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


POINTER_FIELDS = ("objects", "valueObject", "annotateObject", "writes", "writeNodeId")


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
    "append": "xs = [0]\nxs.append([1])\n",
    "returned": "def neu():\n    zahlen = [1, 2]\n    return zahlen\n\nprint(neu())\n",
    "class": "class K:\n    items = []\n\nk1 = K()\nk2 = K()\nk1.items.append(1)\nprint(k2.items)\n",
    "tuple": "t = ([1], 2)\n",
    "match": "match [\"gehe\", [3, 4]]:\n    case [\"gehe\", ziel]:\n        print(ziel)\n",
    "with": "class Ort:\n    def __enter__(self):\n        return self\n    def __exit__(self, *args):\n        return False\n\nwith Ort() as ort:\n    print(1)\n",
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

# One outer list, the same inner one three times; the inner one first. The
# lists only the statement has ("[0]", "[[0, 0, 0]]") never show (P86).
result = trace(PROGRAMS["grid"], True)
objects = objects_at(result, len(result["trace"]) - 1)
gitter = result["trace"][-1]["locals"]["gitter"] if result["trace"][-1]["locals"] else next(step["locals"]["gitter"] for step in reversed(result["trace"]) if step["locals"].get("gitter"))
inner = objects[gitter]["items"][0][1]
expect("grid: the lists", sorted(objects, key=lambda key: int(key[7:])), sorted([inner, gitter], key=lambda key: int(key[7:])))
bound = next(index for index, step in enumerate(result["trace"]) if step["locals"].get("gitter"))
expect("grid: nothing before gitter is bound", [len(objects_at(result, index)) for index in range(bound)], [0] * bound)
expect("grid: two lists from then on", [len(objects_at(result, index)) for index in range(bound, len(result["trace"]))], [2] * (len(result["trace"]) - bound))
expect("grid: the outer list", [value for _, value in objects[gitter]["items"]], [inner] * 3)
expect("grid: the inner list", [value for _, value in objects[inner]["items"]], ["1", "0", "0"])
expect("grid: the inner one before the outer one", int(inner[7:]) < int(gitter[7:]), True)

# A mutable default: one list, kept between the calls (P85); f(2)'s header
# points to it. The function is an object from its def with «Standardwert
# acc» (P86).
result = trace(PROGRAMS["defaults"], True)
objects = objects_at(result, 0)
function = next((description for description in objects.values() if description["kind"] == "function"), None)
expect("defaults: the function at its def", (function or {}).get("label"), "f")
expect("defaults: its default row", ((function or {}).get("items"), (function or {}).get("defaults")), ([["acc", "object#1"]], 1))
enters = [step for step in result["trace"] if step["kind"] == "call-enter"]
expect("defaults: one list for both calls", [step["paramAnnotations"][1][4] for step in enters], ["object#1", "object#1"])
expect("defaults: f(2)'s header", enters[1]["paramAnnotations"][1][1], "=[1]")
expect("defaults: kept between the calls", "object#1" in objects_at(result, enters[1]["step"] - 1), True)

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

# The loop (P86): one list at a time, the current xs; "[i]" and
# "xs + [i]" never; the old list goes in the step xs is rebound.
result = trace(PROGRAMS["gone"], True)
counts = [len(objects_at(result, index)) for index in range(len(result["trace"]))]
expect("loop: one list at a time", counts, [1] * len(result["trace"]))
for index, step in enumerate(result["trace"]):
    xs = step["locals"].get("xs")
    if xs:
        expect(f"loop: step {index} shows the current xs", list(objects_at(result, index)), [xs])
objects = objects_at(result, len(result["trace"]) - 1)
expect("loop: the last list", [[value for _, value in description["items"]] for description in objects.values()], [["0", "1", "2", "3"]])

# Appended into a bound list: shown in the append's step, inside xs.
result = trace(PROGRAMS["append"], True)
append = next(index for index, step in enumerate(result["trace"]) if step["line"] == 2)
objects = objects_at(result, append)
xs = result["trace"][0]["locals"]["xs"]
expect("append: the lists", len(objects), 2)
expect("append: inside xs", objects[xs]["items"][1][1] in objects, True)
expect("append: not before", len(objects_at(result, append - 1)), 1)

# A returned list that is only printed: shown while neu runs, gone after.
result = trace(PROGRAMS["returned"], True)
inside = [index for index, step in enumerate(result["trace"]) if step["frameId"] != 0 and step["locals"].get("zahlen")]
after = [index for index, step in enumerate(result["trace"]) if step["frameId"] == 0 and step["line"] == 5 and index > inside[0]]
expect("returned: shown in neu", len(objects_at(result, inside[0])), 1)
expect("returned: gone after the return", [len(objects_at(result, index)) for index in after], [0] * len(after))

# A class attribute: «Klasse K» with items, one list for both instances.
result = trace(PROGRAMS["class"], True)
expect("class: the output", result["output"], "[1]\n")
objects = objects_at(result, len(result["trace"]) - 1)
classes = [description for description in objects.values() if description["kind"] == "class"]
expect("class: K", [(description["label"], [name for name, _ in description["items"]]) for description in classes], [("K", ["items"])])
expect("class: the list", objects[classes[0]["items"][0][1]]["items"], [["0", "1"]])
expect("class: from its definition", any(description["kind"] == "class" for description in objects_at(result, 0).values()), True)

# A tuple's list.
result = trace(PROGRAMS["tuple"], True)
objects = objects_at(result, 0)
expect("tuple: the list", [description["items"] for description in objects.values()], [[["0", "1"]]])
expect("tuple: the row", result["trace"][0]["locals"]["t"], "(\x00" + next(iter(objects)) + "\x00, 2)")

# Bound by real Python: a match pattern's list, a with's object.
result = trace(PROGRAMS["match"], True)
bound = next(index for index, step in enumerate(result["trace"]) if step["locals"].get("ziel"))
expect("match: the list from its binding", [description["items"] for description in objects_at(result, bound).values()], [[["0", "3"], ["1", "4"]]])
expect("match: nothing before", [len(objects_at(result, index)) for index in range(bound)], [0] * bound)
result = trace(PROGRAMS["with"], True)
inside = next(index for index, step in enumerate(result["trace"]) if step["line"] == 8)
expect("with: the instance", [description.get("label") for description in objects_at(result, inside).values()], ["Ort"])

# A closure's object knows where its def is, for the box with it (P85).
result = trace(PROGRAMS["nonlocal"], True)
functions = [description for description in objects_at(result, len(result["trace"]) - 1).values() if description["kind"] == "function"]
expect("nonlocal: the definition", [description.get("definition", [None])[0] for description in functions], ["main.py", "main.py"])

# A change in place (P85), with the option off: the rows that show the
# list change in that step, the caller's too.
result = trace(PROGRAMS["shared"], False)
append = next(step for step in result["trace"] if step["line"] == 3)
expect("in place: a and b at the append", (append["locals"].get("a"), append["locals"].get("b")), ("[1, 2, 3]", "[1, 2, 3]"))
result = trace(PROGRAMS["argument"], False)
append = next(step for step in result["trace"] if step["line"] == 2 and step["frameId"] != 0)
expect("in place: xs at the append", append["locals"].get("xs"), "[4, 5, 0]")
expect("in place: the caller's zahlen at the append", (append.get("frameLocals") or {}).get("0", {}).get("zahlen"), "[4, 5, 0]")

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

# P87: an instance's class attributes, «aus Klasse K», as Python looks
# them up; shadowed by its own; from a base class.
result = trace(PROGRAMS["class"], True)
objects = objects_at(result, len(result["trace"]) - 1)
locals_ = {}
for step in result["trace"]:
    locals_.update(step["locals"] if step["frameId"] == 0 else {})
klass = next(description for description in objects.values() if description["kind"] == "class")
for name in ("k1", "k2"):
    expect(f"class rows: {name}", objects[locals_[name]]["items"], [["items", klass["items"][0][1], "K"]])
expect("class rows: the class's source", objects[locals_["k1"]].get("definition"), ["main.py", 2])
shadow = "class K:\n    items = []\n    zaehler = 0\n\nk1 = K()\nk2 = K()\nk1.items = []\nk1.zaehler += 1\n"
result = trace(shadow, True)
objects = objects_at(result, len(result["trace"]) - 1)
locals_ = {}
for step in result["trace"]:
    locals_.update(step["locals"])
k1, k2 = objects[locals_["k1"]]["items"], objects[locals_["k2"]]["items"]
expect("shadowing: k1's own", [(item[0], len(item)) for item in k1], [("items", 2), ("zaehler", 2)])
expect("shadowing: k1's zaehler", k1[1][1], "1")
expect("shadowing: k2 from K", [(item[0], item[1] if item[0] == "zaehler" else None, item[2]) for item in k2], [("items", None, "K"), ("zaehler", "0", "K")])
expect("shadowing: two lists", k1[0][1] != k2[0][1], True)
result = trace("class A:\n    items = []\n    def f(self):\n        return 1\n\nclass B(A):\n    pass\n\nb = B()\n", True)
objects = objects_at(result, len(result["trace"]) - 1)
b = objects[result["trace"][-1]["locals"]["b"]]
expect("inheritance: from A, no method", [(item[0], item[2]) for item in b["items"]], [("items", "A")])

# P87: write arrows: the objects a step changed in place, and where.
def writes_of(source):
    result = trace(source, True)
    return result, [(step["line"], step.get("writes"), step.get("writeNodeId")) for step in result["trace"] if step.get("writes")]
result, writes = writes_of("xs = [0, 0]\nd = {}\nclass P:\n    pass\nk = P()\nxs.append(1)\nxs[0] = 1\nxs += [1]\ndel xs[0]\nd['a'] = 1\nk.n = 1\nxs.count(0)\nlen(xs)\nprint(xs)\n")
expect("writes: the lines", [line for line, _, _ in writes], [6, 7, 8, 9, 10, 11])
expect("writes: one object each", [len(keys) for _, keys, _ in writes], [1] * 6)
expect("writes: the output", result["output"], "[0, 1, 1]\n")
result, writes = writes_of(PROGRAMS["grid"])
objects = objects_at(result, len(result["trace"]) - 1)
gitter = next(step["locals"]["gitter"] for step in result["trace"] if step["locals"].get("gitter"))
expect("writes: nested, the inner list only", [keys for _, keys, _ in writes], [[objects[gitter]["items"][0][1]]])
result, writes = writes_of("# Visualizer: in einem Schritt\ndef anhaengen(xs):\n    xs.append(0)\n\nzahlen = [4, 5]\nanhaengen(zahlen)\n")
call = next(step for step in result["trace"] if step["line"] == 6 and step.get("writes"))
expect("writes: from the one-step call", call["writeNodeId"], call["nodeId"])
result, writes = writes_of(PROGRAMS["defaults"])
expect("writes: the default's list in both calls", [(line, keys) for line, keys, _ in writes], [(2, ["object#1"]), (2, ["object#1"])])
result, writes = writes_of(PROGRAMS["gone"])
expect("writes: none for a new list", writes, [])
plain = trace(PROGRAMS["defaults"], False)
expect("writes: nothing without the option", [step for step in plain["trace"] if "writes" in step or "writeNodeId" in step], [])

if failures:
    print("\n".join(failures))
    sys.exit(1)
print("Object checks passed.")
