"""Regression test (P81): the visualizer gives Python's result. Every
program's output (or error) under the visualizer is compared with CPython's,
as written and with every function evaluated in one step (P75):
- what real Python runs for the visualizer (a comprehension, a class body
  and so its methods, a generator expression, an import) sees the live
  variables: the module's, the call's, its cells - and writes back;
- a generator function runs by real Python, in one step;
- `match` and `with` step through their bodies, so return, break and
  continue in them work;
- `:=` assigns where the name lives;
- defaults are evaluated once, when the "def" runs; positional-only and
  keyword-only parameters are bound as Python binds them;
- decorators are applied;
- f-strings apply conversions and format specs;
- what Python's compiler refuses ("break" outside a loop) isn't run;
- a comprehension's variable isn't the function's (Python 3.12 lists it in
  the code object, PEP 709).
And how function values show (P81): by their name, each step saying which
function it is, with what the function keeps (its cells) following.

Runs the runtime with CPython (no Pyodide needed):
    python3 -B scripts/check-runtime-python.py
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
MARK = "# Visualizer: in einem Schritt"


def expect(label, got, want):
    if got != want:
        failures.append(f"{label}: got {got!r}, want {want!r}")


def trace(source, pointers=False):
    runtime["_glpython_set_pointers"](pointers)
    try:
        with contextlib.redirect_stdout(io.StringIO()):
            return json.loads(runtime["_glpython_trace_program"]("main.py", {"main.py": source}, None))
    finally:
        runtime["_glpython_set_pointers"](False)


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


# Every "def" marked to be evaluated in one step.
def in_one_step(source):
    return re.sub(r"^( *)def ", lambda match: f"{match.group(1)}{MARK}\n{match.group(1)}def ", source, flags=re.M)


addresses = lambda text: re.sub(r"0x[0-9a-f]+", "0x", text or "")

CASES = {
    # P88: methods stepped through with objects; Python's own calls in one step.
    'methods': 'class Konto:\n    def __init__(self, stand):\n        self.stand = stand\n    def einzahlen(self, betrag):\n        self.stand = self.stand + betrag\n        return self.stand\n    def doppelt(self):\n        return self.einzahlen(self.stand)\nk = Konto(10)\nprint(k.einzahlen(5), k.doppelt(), k.stand)\n',
    'super': 'class A:\n    def __init__(self, x):\n        self.x = x\n    def wer(self):\n        return "A"\nclass B(A):\n    def __init__(self, x):\n        super().__init__(x)\n        self.y = 2\n    def wer(self):\n        return "B" + super().wer()\nclass C(B):\n    pass\nc = C(1)\nprint(c.x, c.y, c.wer(), type(c).__name__)\n',
    'dunder calls': 'class P:\n    def __init__(self, x):\n        self.x = x\n    def __repr__(self):\n        return f"P({self.x})"\n    def __eq__(self, other):\n        return isinstance(other, P) and self.x == other.x\n    def __lt__(self, other):\n        return self.x < other.x\n    def __len__(self):\n        return self.x\nps = [P(3), P(1)]\nprint(sorted(ps), P(1) == P(1), len(P(4)), ps)\n',
    'decorated methods': 'class K:\n    n = 0\n    @classmethod\n    def neu(cls):\n        cls.n += 1\n        return cls()\n    @staticmethod\n    def summe(a, b):\n        return a + b\n    @property\n    def doppelt(self):\n        return 2 * K.n\nk = K.neu()\nprint(K.summe(1, 2), k.doppelt, K.n)\n',
    'mangled': 'class K:\n    def __init__(self):\n        self.__geheim = 1\n    def zeige(self):\n        return self.__geheim\nprint(K().zeige(), K()._K__geheim)\n',
    'own new': 'class K:\n    def __new__(cls, x):\n        obj = super().__new__(cls)\n        obj.erst = x\n        return obj\n    def __init__(self, x):\n        self.x = x\nk = K(3)\nprint(k.erst, k.x)\n',
    'init returns': 'class K:\n    def __init__(self):\n        return 1\nK()\n',
    'init missing': 'class K:\n    def __init__(self, wert):\n        self.wert = wert\nK()\n',
    'method error': 'class K:\n    def f(self, xs):\n        return xs[5]\nK().f([1])\n',
    'method default': 'class K:\n    def add(self, x, acc=[]):\n        acc.append(x)\n        return acc\nk = K()\nk.add(1)\nprint(k.add(2))\n',
    'recursive method': 'class Baum:\n    def __init__(self, wert, kinder=()):\n        self.wert = wert\n        self.kinder = list(kinder)\n    def summe(self):\n        return self.wert + sum(kind.summe() for kind in self.kinder)\n    def tiefe(self):\n        if not self.kinder:\n            return 1\n        return 1 + max([k.tiefe() for k in self.kinder])\nb = Baum(1, [Baum(2), Baum(3, [Baum(4)])])\nprint(b.summe(), b.tiefe())\n',
    'bound method value': 'class K:\n    def __init__(self, n):\n        self.n = n\n    def mal(self, x):\n        return self.n * x\nf = K(3).mal\nprint(f(2), list(map(K(2).mal, [1, 2])))\n',
    'nested class': 'def fabrik(start):\n    class Z:\n        def __init__(self):\n            self.n = start\n        def plus(self):\n            self.n += 1\n            return self.n\n    return Z()\nz = fabrik(5)\nprint(z.plus(), z.plus())\n',
    # P87: in place, as Python does it; "del" of an element, a slice, an attribute.
    'augmented in place': 'xs = [1]\nys = xs\nxs += [2]\nprint(ys, ys is xs)\nt = (1,)\nu = t\nt += (2,)\nprint(u, t)\n',
    'augmented message': 'x = 1\nx += "a"\n',
    'del element': 'xs = [1, 2, 3, 4]\ndel xs[0]\ndel xs[1:]\nd = {"a": 1, "b": 2}\ndel d["a"]\nprint(xs, d)\n',
    'del attribute': 'class P:\n    pass\np = P()\np.n = 1\ndel p.n\nprint(hasattr(p, "n"))\na, b = 1, 2\ndel a, b\nprint(1)\n',
    'del missing': 'xs = [1]\ndel xs[5]\n',
    'method reads global changed after class': 'faktor = 2\nclass K:\n    def f(self, x):\n        return faktor * x\nfaktor = 3\nprint(K().f(4))\n',
    'method calls later function': 'class K:\n    def f(self):\n        return hilfe()\ndef hilfe():\n    return 7\nprint(K().f())\n',
    'global in method': 'n = 0\nclass K:\n    def inc(self):\n        global n\n        n += 1\nk = K()\nk.inc(); k.inc()\nprint(n)\n',
    'comprehension reads global changed earlier in function': 'k = 1\ndef f():\n    global k\n    k = 5\n    return [x * k for x in range(3)]\nprint(f())\n',
    'genexp lazily reads local': 'def f():\n    k = 1\n    g = (x * k for x in range(3))\n    k = 10\n    return list(g)\nprint(f())\n',
    'class in function sees local': 'def f(a):\n    class K:\n        def g(self):\n            return a * 2\n    return K().g()\nprint(f(21))\n',
    'class repr in function': 'def f():\n    class K:\n        pass\n    return type(K()).__qualname__\nprint(f())\n',
    'comprehension unbound local': 'def f():\n    ys = [y for x in [1] ]\n    y = 2\nf()\n',
    'walrus in comprehension in function': 'def f():\n    ys = [last := x for x in range(4)]\n    return last, ys\nprint(f())\n',
    'lambda in comprehension module': 'fs = [lambda: i for i in range(3)]\nprint([f() for f in fs])\n',
    'real lambda shares cell': 'def f():\n    n = 1\n    g = [lambda: n for _ in range(1)][0]\n    n = 5\n    return g()\nprint(f())\n',
    'import in function': 'def f():\n    import math\n    return math.sqrt(16)\nprint(f())\n',
    'assert in function': "def f(x):\n    assert x > 0, 'neg'\n    return x\nprint(f(1))\nf(-1)\n",
    'module genexp global later': 'a = 1\ng = (a * x for x in range(2))\na = 5\nprint(list(g))\n',
    'dict comp closure': "def f(d):\n    m = 3\n    return {k: v * m for k, v in d.items()}\nprint(f({'a': 1}))\n",
    'generator': 'def zaehle(n):\n    i = 0\n    while i < n:\n        yield i\n        i += 1\nprint(list(zaehle(3)))\nfor x in zaehle(2):\n    print(x)\n',
    'generator closure': 'def f(k):\n    def g():\n        for i in range(3):\n            yield i * k\n    return list(g())\nprint(f(2))\n',
    'yield from': 'def g():\n    yield from [1, 2]\n    yield 3\nprint(list(g()))\n',
    'generator send': "def g():\n    x = yield 1\n    print('got', x)\n    yield 2\nit = g()\nprint(next(it))\nprint(it.send(5))\n",
    'match return in function': "def art(x):\n    match x:\n        case 0:\n            return 'null'\n        case [a, b]:\n            return f'paar {a} {b}'\n        case {'k': v}:\n            return v\n        case int(n) if n > 10:\n            return 'gross'\n        case _:\n            return 'anders'\nprint(art(0), art([1, 2]), art({'k': 9}), art(50), art(3))\n",
    'match class pattern': "class P:\n    __match_args__ = ('x', 'y')\n    def __init__(self, x, y):\n        self.x = x; self.y = y\ndef f(p):\n    match p:\n        case P(0, y):\n            return y\n        case P(x=x):\n            return -x\nprint(f(P(0, 4)), f(P(2, 3)))\n",
    'match in loop break': 'for x in [1, 2, 3]:\n    match x:\n        case 2:\n            break\n        case _:\n            print(x)\n',
    'match value pattern local': "def f(x):\n    class C:\n        A = 1\n    match x:\n        case C.A:\n            return 'eins'\n    return 'nicht'\nprint(f(1), f(2))\n",
    'match guard bind': 'def f(x):\n    match x:\n        case [a] if a > 1:\n            return a\n        case [a]:\n            return -a\nprint(f([5]), f([0]))\n',
    'match no case': 'def f(x):\n    match x:\n        case 1:\n            return 1\n    return None\nprint(f(2))\n',
    'with return': "class M:\n    def __enter__(self):\n        print('rein')\n        return 5\n    def __exit__(self, *a):\n        print('raus', a[0])\ndef f():\n    with M() as v:\n        return v * 2\nprint(f())\n",
    'with error suppressed': "class M:\n    def __enter__(self):\n        return self\n    def __exit__(self, t, v, tb):\n        print('exit', t.__name__)\n        return True\nwith M():\n    1 / 0\nprint('weiter')\n",
    'with break': "class M:\n    def __enter__(self): return self\n    def __exit__(self, *a): print('aus')\nfor i in range(3):\n    with M():\n        if i == 1:\n            break\n        print(i)\n",
    'with two items': "class M:\n    def __init__(self, n): self.n = n\n    def __enter__(self): print('in', self.n); return self.n\n    def __exit__(self, *a): print('out', self.n)\ndef f():\n    with M(1) as a, M(2) as b:\n        return a + b\nprint(f())\n",
    'with error propagates': "class M:\n    def __enter__(self): return self\n    def __exit__(self, *a): print('exit')\nwith M():\n    1 / 0\n",
    'walrus in function': 'def f(xs):\n    if (n := len(xs)) > 2:\n        return n\n    return -n\nprint(f([1, 2, 3]), f([]))\n',
    'walrus module': 'if (n := 5) > 2:\n    print(n)\n',
    'walrus while': 'def f():\n    data = [3, 2, 0, 5]\n    i = 0\n    s = 0\n    while (x := data[i]) != 0:\n        s += x\n        i += 1\n    return s\nprint(f())\n',
    'mutable default': 'def f(x, acc=[]):\n    acc.append(x)\n    return acc\nf(1)\nprint(f(2))\n',
    'memo fib': 'def fib(n, memo={}):\n    if n in memo:\n        return memo[n]\n    if n < 2:\n        return n\n    memo[n] = fib(n - 1) + fib(n - 2)\n    return memo[n]\nprint(fib(30))\n',
    'default evaluated once': 'z = 1\ndef f(a=z):\n    return a\nz = 2\nprint(f())\n',
    'kwonly default': 'def f(a, *, b=3):\n    return a + b\nprint(f(1), f(1, b=1))\n',
    'posonly': 'def f(a, b, /, c=2):\n    return a + b + c\nprint(f(1, 2), f(1, 2, c=0))\n',
    'posonly error': 'def f(a, /):\n    return a\nf(a=1)\n',
    'decorator': 'def doppelt(fn):\n    def wrapper(x):\n        return 2 * fn(x)\n    return wrapper\n@doppelt\ndef f(x):\n    return x\nprint(f(1))\n',
    'decorator lru': 'from functools import lru_cache\n@lru_cache\ndef fib(n):\n    return n if n < 2 else fib(n - 1) + fib(n - 2)\nprint(fib(25))\n',
    'decorator with args': 'def mal(k):\n    def deco(fn):\n        return lambda x: k * fn(x)\n    return deco\n@mal(3)\ndef f(x):\n    return x + 1\nprint(f(1))\n',
    'decorator wraps': "import functools\ndef log(fn):\n    @functools.wraps(fn)\n    def w(*a):\n        print('call', fn.__name__)\n        return fn(*a)\n    return w\n@log\ndef add(a, b):\n    return a + b\nprint(add(1, 2), add.__name__)\n",
    'fstring spec': "x = 3.14159\nn = 42\nprint(f'{x:.2f}|{n:>5}|{n:05d}|{x!r:>10}|{n:{3}}')\n",
    'fstring spec in function': "def f(w):\n    return f'{w:,}'\nprint(f(1234567))\n",
    'fstring conversion': "s = 'a'\nprint(f'{s!r} {s!s} {s!a}')\n",
    'break outside loop': 'print(1)\nbreak\n',
    'return outside function': 'print(1)\nreturn 5\n',
    'wildcard unreachable': "x = 1\nmatch x:\n    case _:\n        print('a')\n    case 1:\n        print('b')\n",
    'nonlocal at module': 'def f():\n    nonlocal q\nprint(1)\n',
    'match pattern error': 'class A: pass\ndef f(x):\n    match x:\n        case A(1):\n            return 1\nprint(f(A()))\n',
    'with not cm': 'with 5:\n    pass\n',
    'with as tuple': 'class M:\n    def __enter__(self): return (1, 2)\n    def __exit__(self, *a): pass\nwith M() as (a, b):\n    print(a + b)\n',
    'with open-like generator cm': "from contextlib import contextmanager\n@contextmanager\ndef cm():\n    print('a')\n    yield 7\n    print('b')\ndef f():\n    with cm() as v:\n        return v\nprint(f())\n",
    'with exit raising inside function error': "from contextlib import suppress\ndef f():\n    with suppress(ZeroDivisionError):\n        1/0\n    return 'ok'\nprint(f())\n",
    'walrus global': 'def f():\n    global g\n    (g := 4)\nf()\nprint(g)\n',
    'walrus nonlocal': 'def f():\n    n = 0\n    def g():\n        nonlocal n\n        (n := n + 1)\n    g(); g()\n    return n\nprint(f())\n',
    'class method closure later': 'def f():\n    class K:\n        def m(self):\n            return v\n    v = 3\n    return K().m()\nprint(f())\n',
    'nested genexp sum': 'def f(n):\n    return sum(i * n for i in range(4))\nprint(f(2))\n',
    'comprehension assigning cell': 'def f():\n    xs = [1, 2]\n    g = lambda: xs\n    xs = [x * 2 for x in xs]\n    return g()\nprint(f())\n',
    'del then comprehension': 'def f():\n    a = 1\n    del a\n    return [a for _ in [0]]\nf()\n',
    'decorator error': 'def deco(fn):\n    return 1 / 0\n@deco\ndef f():\n    pass\n',
    'default error': 'def f(x=undefined_name):\n    return x\n',
    'staticmethod at module': 'class K:\n    @staticmethod\n    def s(): return 4\nprint(K.s())\n',
    'recursion in generator': 'def walk(t):\n    if isinstance(t, list):\n        for x in t:\n            yield from walk(x)\n    else:\n        yield t\nprint(list(walk([1, [2, [3]]])))\n',
    'posonly kw error msg': 'def f(a, /, b):\n    return a\nf(1, 2, 3)\n',
    'kwargs': 'def f(*a, k=1, **kw):\n    return a, k, kw\nprint(f(1, 2, k=3, z=4))\n',
    'fstring debug': "x = 5\nprint(f'{x=}, {x + 1 = }')\n",
    'fstring nested': "w = 6\np = 2\nv = 3.14159\nprint(f'{v:{w}.{p}f}|')\n",
    'comprehension var shadows global after': 'x = 5\ndef f():\n    ys = [x for x in range(3)]\n    return x, ys\nprint(f())\n',
    'comprehension var shadows global before': 'x = 5\ndef f():\n    a = x\n    ys = [x * 2 for x in range(3)]\n    return a, ys\nprint(f())\n',
    'set/dict comp var': "k = 'g'\ndef f():\n    d = {k: 1 for k in 'ab'}\n    s = {k for k in 'cd'}\n    return k, d, s\nprint(f())\n",
    'genexp var global': 'i = 9\ndef f():\n    return sum(i for i in range(4)), i\nprint(f())\n',
    'lambda default capture loop': 'def f():\n    fs = [lambda k=k: k for k in range(3)]\n    return [g() for g in fs]\nprint(f())\n',
    'class body name lookup in function': 'def f():\n    y = 2\n    class K:\n        z = y * 3\n    return K.z\nprint(f())\n',
    'nested function defined in loop default': 'def f():\n    out = []\n    for i in range(3):\n        def g(i=i):\n            return i\n        out.append(g())\n    return out\nprint(f())\n',
    'with in generator real': 'def g():\n    from contextlib import nullcontext\n    with nullcontext(3) as v:\n        yield v\nprint(list(g()))\n',
    'try finally return in with': "class M:\n    def __enter__(self): return self\n    def __exit__(self, *a): print('exit'); return False\ndef f():\n    try:\n        with M():\n            return 1\n    finally:\n        print('fin')\nprint(f())\n",
    'match star and mapping rest': "def f(x):\n    match x:\n        case [first, *rest]:\n            return first, rest\n        case {'a': a, **others}:\n            return a, others\nprint(f([1, 2, 3]), f({'a': 1, 'b': 2}))\n",
    'match or as': "def f(x):\n    match x:\n        case (1 | 2) as n:\n            return n * 10\n        case str() as s:\n            return s.upper()\nprint(f(2), f('a'))\n",
    'match in recursion': 'def summe(xs):\n    match xs:\n        case []:\n            return 0\n        case [k, *rest]:\n            return k + summe(rest)\nprint(summe([1, 2, 3]))\n',
    'walrus comprehension module': 'ys = [y := v * 2 for v in range(3)]\nprint(y, ys)\n',
    'decorator on method in class': 'def deco(fn):\n    return fn\nclass K:\n    @deco\n    def m(self): return 1\nprint(K().m())\n',
    'default referencing earlier param name global': 'a = 3\ndef f(a, b=a):\n    return a, b\nprint(f(1))\n',
    'kwonly no default missing': 'def f(*, k):\n    return k\nf()\n',
}
for label, source in CASES.items():
    # P88: with objects too (methods stepped through, chains, targets).
    for variant, program, pointers in (("", source, False), (", in one step", in_one_step(source), False), (", with objects", source, True), (", with objects, in one step", in_one_step(source), True)):
        result = trace(program, pointers)
        want_output, want_error = python(program)
        expect(f"{label}{variant}: output", addresses(result["output"]), addresses(want_output))
        expect(f"{label}{variant}: error", result.get("errorMessage"), want_error)
        expect(f"{label}{variant}: not cut off", result.get("truncated"), False)

# :=, its own step: the value in its place, the variable assigned.
result = trace(CASES["walrus in function"])
walrus = [step for step in result["trace"] if step["label"].startswith("n := ")]
expect(":= steps", [(step["valueText"], step["locals"].get("n")) for step in walrus], [("3", "3"), ("0", "0")])

# match: a step at each case tried; the chosen body is stepped through.
result = trace(CASES["match return in function"])
cases = [(step["label"], step["valueText"]) for step in result["trace"] if step["kind"] == "branch" and step["label"].startswith("case ")]
expect("match: the cases tried for art(0)", cases[:1], [("case 0", "true")])
expect("match: the cases tried for art(3)", cases[-5:], [("case 0", "false"), ("case [a, b]", "false"), ("case {'k': v}", "false"), ("case int(n)", "false"), ("case _", "true")])  # (int(n) matches, its guard fails)
expect("match: return in a case body", [step["valueText"] for step in result["trace"] if step["kind"] == "exec" and step["label"] == "return"][:1], ["'null'"])

# with: its body is stepped through.
result = trace(CASES["with return"])
expect("with: the body's step", [step["label"] for step in result["trace"] if step["line"] == 9 and step["kind"] == "eval"][-1:], ["5 * 2"])

# Function values: their name, which function, what they keep.
CLOSURE = "def outer_function(x):\n    def inner_function(y):\n        return x + y\n    return inner_function\n\nclosure = outer_function(10)\nprint(closure(5))\nprint(closure(20))\n"
result = trace(CLOSURE)
for step in result["trace"]:
    shown = json.dumps([step["label"], step["valueText"], step["locals"], step.get("frameLocals")])
    if "<function" in shown:
        failures.append(f"function values: a repr at step {step['step']}: {shown}")
made = next(step for step in result["trace"] if step["kind"] == "eval" and step["label"] == "outer_function(...)")
expect("closure = outer_function(10): the name", made["valueText"], "inner_function")
function = result["functionValues"].get(made.get("valueFunction"), {})
expect("inner_function: defined in, keeps", (function.get("name"), function.get("definedIn"), [name for name, _ in function.get("cells", [])]), ("inner_function", "outer_function", ["x"]))
cell = function["cells"][0][1] if function.get("cells") else None
values = {}
for step in result["trace"]:
    if step["step"] > made["step"]:
        break
    values.update(step.get("cells", {}))
expect("inner_function keeps x = 10", values.get(cell), "10")
module = [step for step in result["trace"] if step["frameId"] == 0 and step["locals"].get("closure")]
expect("closure in the globals: the function's key", module[-1]["locals"]["closure"], made.get("valueFunction"))

NONLOCAL = "def make_counter():\n    count = 0\n    def inc():\n        nonlocal count\n        count = count + 1\n        return count\n    return inc\n\na = make_counter()\nb = make_counter()\nprint(a(), a(), a(), b())\n"
result = trace(NONLOCAL)
made = [step for step in result["trace"] if step["kind"] == "eval" and step["label"] == "make_counter(...)"]
keys = [step.get("valueFunction") for step in made]
expect("a and b: two functions", len(set(keys)), 2)
cells = [result["functionValues"][key]["cells"][0][1] for key in keys]
history = {cell: [] for cell in cells}
for step in result["trace"]:
    for cell, text in step.get("cells", {}).items():
        if cell in history:
            history[cell].append(text)
expect("count follows: a's, b's", [history[cells[0]], history[cells[1]]], [["0", "1", "2", "3"], ["0", "1"]])

# Functions in a list read as their names, each marked with its function
# (P82); a generator function isn't in «Schritt für Schritt».
result = trace("def f(x):\n    return x\n\ndef zaehle(n):\n    yield n\n\nfs = [f, len, max]\n")
row = next(step for step in result["trace"] if step["locals"].get("fs"))
expect("fs: the names", row["locals"]["fs"], "[f, len, max]")
expect("fs: which functions", row.get("functionTexts", {}).get("[f, len, max]"), [[1, 2, row["locals"]["f"]], [4, 7, "function@builtins#len"], [9, 12, "function@builtins#max"]])
expect("Schritt für Schritt: no generator function", [entry["name"] for entry in result["stepFunctions"]], ["f"])

# A REPL input after a Run: a generator function of the file stays real
# Python, as when the file is traced.
import tempfile
folder = tempfile.mkdtemp(prefix="glpython-python-")
sys.path.insert(0, folder)
program = "def zaehle(n):\n    i = 0\n    while i < n:\n        yield i\n        i += 1\n"
main_path = os.path.join(folder, "main.py")
with open(main_path, "w", encoding="utf-8") as handle:
    handle.write(program)
runtime["_glpython_invalidate_modules"](json.dumps([main_path]))
with contextlib.redirect_stdout(io.StringIO()):
    runtime["_glpython_run_project"](main_path)
    repl = json.loads(runtime["_glpython_run_visual_repl"]("print(list(zaehle(3)))", json.dumps({main_path[1:]: program}), main_path[1:]))
expect("REPL: a generator function", (repl.get("errorMessage"), repl.get("output")), (None, "[0, 1, 2]\n"))

if failures:
    print("\n".join(failures))
    sys.exit(f"{len(failures)} check(s) failed.")
print("Python fidelity checks passed.")
