import ast, sys, json, math, re, traceback
import types as _glpython_types

_GLPYTHON_MAX_STEPS = 6000

class _GlpythonTraceLimit(BaseException):
  pass

class _GlpythonBreak(Exception):
  pass

class _GlpythonContinue(Exception):
  pass

class _GlpythonReturn(Exception):
  def __init__(self, value, info=None):
    self.value = value
    # Which return statement ran, for the closing step of its call (see
    # _exec_return).
    self.info = info

# The interpreter's own non-error control flow - never tagged with an error
# site (see _glpython_eval / _glpython_exec_stmt).
_GLPYTHON_CONTROL_FLOW = (_GlpythonTraceLimit, _GlpythonBreak, _GlpythonContinue, _GlpythonReturn)

_GLPYTHON_OP_SYMBOLS = {
  ast.Add: "+", ast.Sub: "-", ast.Mult: "*", ast.Div: "/", ast.FloorDiv: "//", ast.Mod: "%", ast.Pow: "**",
  ast.LShift: "<<", ast.RShift: ">>", ast.BitOr: "|", ast.BitXor: "^", ast.BitAnd: "&", ast.MatMult: "@",
  ast.Eq: "==", ast.NotEq: "!=", ast.Lt: "<", ast.LtE: "<=", ast.Gt: ">", ast.GtE: ">=",
  ast.Is: "is", ast.IsNot: "is not", ast.In: "in", ast.NotIn: "not in",
  ast.And: "and", ast.Or: "or", ast.Not: "not", ast.UAdd: "+", ast.USub: "-", ast.Invert: "~",
}

import operator as _op
_GLPYTHON_BINOPS = {
  ast.Add: _op.add, ast.Sub: _op.sub, ast.Mult: _op.mul, ast.Div: _op.truediv, ast.FloorDiv: _op.floordiv,
  ast.Mod: _op.mod, ast.Pow: _op.pow, ast.LShift: _op.lshift, ast.RShift: _op.rshift,
  ast.BitOr: _op.or_, ast.BitXor: _op.xor, ast.BitAnd: _op.and_, ast.MatMult: _op.matmul,
}
# An augmented assignment as Python does it (P87): in place where the
# value can ("xs += [1]" changes the list), with Python's own messages
# ("for +=").
_GLPYTHON_INPLACE_OPS = {
  ast.Add: _op.iadd, ast.Sub: _op.isub, ast.Mult: _op.imul, ast.Div: _op.itruediv, ast.FloorDiv: _op.ifloordiv,
  ast.Mod: _op.imod, ast.Pow: _op.ipow, ast.LShift: _op.ilshift, ast.RShift: _op.irshift,
  ast.BitOr: _op.ior, ast.BitXor: _op.ixor, ast.BitAnd: _op.iand, ast.MatMult: _op.imatmul,
}
_GLPYTHON_COMPARE_OPS = {
  ast.Eq: _op.eq, ast.NotEq: _op.ne, ast.Lt: _op.lt, ast.LtE: _op.le, ast.Gt: _op.gt, ast.GtE: _op.ge,
  ast.Is: _op.is_, ast.IsNot: _op.is_not,
  ast.In: (lambda a, b: a in b), ast.NotIn: (lambda a, b: a not in b),
}
_GLPYTHON_UNARY_OPS = {
  ast.UAdd: _op.pos, ast.USub: _op.neg, ast.Not: _op.not_, ast.Invert: _op.invert,
}

def _glpython_is_uninteresting_for_substitution(value):
  # Callables/modules evaluate to themselves via a bare Name lookup (e.g. the
  # "add" in "add(x, 4)"). Their repr ("<function add at 0x...>") is visual
  # noise inline in the source, so we skip substituting them and let the
  # enclosing Call node's own eval step show the real result instead.
  return callable(value) or isinstance(value, _glpython_types.ModuleType)

# A value as the visualizer shows it: Python's repr, except that a type reads
# the way learners write it ("int", "list", "NoneType" instead of
# "<class 'int'>"), so "type(a) != list" steps to "int != list". The program's
# own output (print, the REPL transcript) keeps Python's repr.
#
# A long value is abbreviated as reprlib does, but keeping the last element:
# "[1, 2, 3, 4, 5, …, 100]". A list, tuple, set or dict of up to 10 elements
# is shown completely (so are the course's expression trees); a longer one
# keeps its first 5 and its last. If that is still longer than `limit`, fewer
# elements and shortened strings, until it fits. A string is shortened in
# its middle: "'Es war einmal…Ende.'". The full value goes to the
# trace's "values" (see _glpython_note_abbreviation), for the UI to show on
# request.
_GLPYTHON_ABBREVIATION_LEVELS = (
  # (most elements shown completely, elements kept before "…", longest
  # nested string or other value before it's shortened too)
  (10, 5, None),
  (10, 5, 40),
  (4, 3, 16),
  (2, 1, 8),
)
_GLPYTHON_ABBREVIATION_DEPTH = 6
# A string is shortened from this length on.
_GLPYTHON_TEXT_LIMIT = 80
_GLPYTHON_FULL_VALUE_LIMIT = 50000
_GLPYTHON_ELISION = object()

def _glpython_shorten_text(text, limit):
  if limit is None or len(text) <= limit:
    return text
  tail = max(1, limit // 4)
  return text[: limit - tail - 1] + "…" + text[-tail:]

def _glpython_abbreviated_repr(value, level, depth, active):
  most, head, leaf_limit = level
  kind = type(value)
  # P88: an object whose Python text says only where it is reads "(●: K)",
  # its "●" one of the step's valueMarks.
  if _glpython_pointers:
    label = _glpython_plain_label(value)
    if label is not None:
      _glpython_repr_objects.append(_glpython_object_key(value))
      return f"(\u25cf: {label})"
  # A function in a list reads as its name too (P82), marked for
  # _glpython_unmark with the function it is.
  if isinstance(value, _GLPYTHON_FUNCTION_TYPES + (_GlpythonFunction,)) and isinstance(getattr(value, "__name__", None), str):
    key = _glpython_function_key(value)
    if key is not None:
      _glpython_repr_keys.append(key)
      return f"\x00{len(_glpython_repr_keys) - 1}\x01{value.__name__}\x02"
  if kind not in (list, tuple, set, frozenset, dict):
    try:
      text = repr(value)
    except Exception:
      text = "<unrepresentable>"
    return _glpython_shorten_text(text, leaf_limit)
  if id(value) in active:
    return "{...}" if kind is dict else "[...]"
  if depth >= _GLPYTHON_ABBREVIATION_DEPTH:
    return {list: "[…]", tuple: "(…)", dict: "{…}"}.get(kind, "{…}")
  active.add(id(value))
  try:
    items = list(value.items()) if kind is dict else list(value)
    shown = items if len(items) <= most else items[:head] + [_GLPYTHON_ELISION] + items[-1:]
    parts = []
    for item in shown:
      if item is _GLPYTHON_ELISION:
        parts.append("…")
      elif kind is dict:
        parts.append(f"{_glpython_abbreviated_repr(item[0], level, depth + 1, active)}: {_glpython_abbreviated_repr(item[1], level, depth + 1, active)}")
      else:
        parts.append(_glpython_abbreviated_repr(item, level, depth + 1, active))
  finally:
    active.discard(id(value))
  inner = ", ".join(parts)
  if kind is list:
    return f"[{inner}]"
  if kind is tuple:
    return f"({inner},)" if len(items) == 1 else f"({inner})"
  if kind is dict:
    return f"{{{inner}}}"
  if not items:
    return f"{kind.__name__}()"
  return f"{{{inner}}}" if kind is set else f"frozenset({{{inner}}})"

def _glpython_safe_repr(value, limit=160):
  # P88: an instance (or a function kept as an object) whose Python text
  # says only where it is reads "(●: K)" ("\x04": «Funktion», in the UI's
  # language).
  if _glpython_pointers:
    label = _glpython_plain_label(value)
    if label is not None:
      text = f"(\u25cf: {label})"
      _glpython_pending_values[text] = value
      return text
  # A function reads as its name (P81), its step says which one it is
  # (valueFunction, for the box that explains it).
  key = _glpython_function_key(value)
  if key is not None:
    name = getattr(value, "__name__", None)
    if isinstance(name, str):
      _glpython_pending_functions[name] = key
      if _glpython_pointers:
        _glpython_pending_values[name] = value
      return name
  try:
    text = value.__name__ if isinstance(value, type) else repr(value)
  except Exception:
    text = "<unrepresentable>"
    # P88: an instance whose own __repr__ fails (in its __init__, before
    # the attributes it reads are set) has no readable text either.
    if _glpython_pointers and _glpython_object_kind(value) == "instance":
      text = f"(\u25cf: {type(value).__name__})"
      _glpython_pending_values[text] = value
      return text
  if type(value) not in (list, tuple, set, frozenset, dict):
    shown = _glpython_shorten_text(text, min(limit, _GLPYTHON_TEXT_LIMIT) if isinstance(value, str) else limit)
  else:
    shown = None
    ranges = []
    marks = []
    if _glpython_pointers:
      # No addresses: the full text written as the shown one is.
      _glpython_repr_keys.clear()
      _glpython_repr_objects.clear()
      text = _glpython_unmark(_glpython_abbreviated_repr(value, (10 ** 9, 10 ** 9, None), 0, set()))[0]
    for level in _GLPYTHON_ABBREVIATION_LEVELS:
      _glpython_repr_keys.clear()
      _glpython_repr_objects.clear()
      candidate, ranges = _glpython_unmark(_glpython_abbreviated_repr(value, level, 0, set()))
      if len(candidate) <= limit:
        shown = candidate
        marks = list(_glpython_repr_objects)
        break
    if shown is None:
      shown, ranges = text[: limit - 1] + "…", []
    if marks:
      _glpython_pending_marks[shown] = marks
    if ranges:
      # Its functions by name in the full text as well.
      _glpython_repr_keys.clear()
      text = _glpython_unmark(_glpython_abbreviated_repr(value, (10 ** 9, 10 ** 9, None), 0, set()))[0]
      _glpython_pending_function_texts[shown] = ranges
  if shown != text:
    _glpython_note_abbreviation(shown, text, value)
  if _glpython_pointers:
    _glpython_pending_values[shown] = value
  return shown

# The full values of the texts abbreviated since the last recorded step;
# _glpython_record hands them to that step as "fullValues" ({shown text:
# index into the trace's "values"}), each full text stored once per trace.
_glpython_pending_abbreviations = {}
_glpython_full_values = []
_glpython_full_value_index = {}

def _glpython_note_abbreviation(shown, text, value):
  if _glpython_muted:
    return
  index = _glpython_full_value_index.get(text)
  if index is None:
    try:
      length = len(value) if isinstance(value, (str, list, tuple, set, frozenset, dict)) else None
    except Exception:
      length = None
    kind = type(value).__name__ if isinstance(value, (str, list, tuple, set, frozenset, dict)) else None
    index = len(_glpython_full_values)
    _glpython_full_values.append({
      "text": text[:_GLPYTHON_FULL_VALUE_LIMIT],
      "cut": len(text) > _GLPYTHON_FULL_VALUE_LIMIT,
      "length": length,
      "kind": kind,
    })
    _glpython_full_value_index[text] = index
  _glpython_pending_abbreviations[shown] = index

def _glpython_describe_for_locals_panel(value):
  # Callables/modules/classes have a noisy, memory-address-bearing repr
  # (e.g. "<function fact at 0x7f3a2c0a1b80>") that's irrelevant to a
  # learner - the vars panel only needs to communicate *what kind of thing*
  # the name refers to, not its identity/address.
  key = _glpython_function_key(value)
  if key is not None:
    return key
  if isinstance(value, (_glpython_types.FunctionType, _glpython_types.BuiltinFunctionType, _glpython_types.MethodType, _GlpythonFunction)):
    return "function"
  if isinstance(value, type):
    return "class"
  if isinstance(value, _glpython_types.ModuleType):
    return "module"
  shown = _glpython_safe_repr(value)
  _glpython_note_tree(shown, value)
  return shown

# A function the traced file didn't define itself - imported from a library
# (parser.py), another file of the project or the standard library (P62):
# the panels show it as "function@<origin>#<name>", and the trace's
# "functions" says what it does, not how: its signature, its docstring
# without the doctest examples, and where it comes from. Its body stays
# hidden; a course hides how a library works. None for the file's own
# functions (also those its fallback compiled, "<glpython>", and a REPL
# input's, "<repl>").
_glpython_functions = {}
_glpython_defining_file = None

def _glpython_imported_function(value):
  import doctest
  import inspect
  func = getattr(value, "__func__", value)
  code = getattr(func, "__code__", None)
  if code is not None and code.co_filename in ("<glpython>", _GLPYTHON_REPL_PATH, _glpython_defining_file):
    return None
  if code is not None and code.co_filename in _glpython_own_files:
    origin = code.co_filename[1:]
  else:
    owner = getattr(value, "__self__", None)
    origin = getattr(value, "__module__", None) or (owner.__name__ if isinstance(owner, _glpython_types.ModuleType) else None)
  name = getattr(value, "__name__", None)
  if not origin or not name:
    return None
  key = f"function@{origin}#{getattr(value, '__qualname__', name)}"
  if key not in _glpython_functions:
    try:
      signature = name + str(inspect.signature(value))
    except (TypeError, ValueError):
      signature = None
    doc = inspect.getdoc(value)
    if doc:
      try:
        parts = doctest.DocTestParser().parse(doc)
        doc = "".join(part for part in parts if isinstance(part, str))
      except ValueError:
        pass
      lines = [line.rstrip() for line in doc.strip().splitlines()]
      doc = "\n".join(line for index, line in enumerate(lines) if line or (index > 0 and lines[index - 1])).strip() or None
    _glpython_functions[key] = {"name": name, "signature": signature, "doc": doc or None, "origin": origin}
  return key

# The functions the visualizer shows (P81): by their name, and a box on
# hover tells which one - "function#<n>" for one of the program's own, with
# where it was defined and the variables it keeps (its cells), or the
# imported one's key (_glpython_imported_function). The trace's
# "functionValues" says {key: {name, definedIn, cells: [[name, cell key]]}};
# each step carries the kept variables' values that changed ("cells": {cell
# key: value text}), so the box follows them.
_GLPYTHON_FUNCTION_TYPES = (_glpython_types.FunctionType, _glpython_types.BuiltinFunctionType, _glpython_types.MethodType)
_glpython_function_values = {}
_glpython_function_ids = {}
_glpython_cell_ids = {}
_glpython_cells_shown = {}
_glpython_pending_functions = {}
# The functions inside a list's text (P82): {shown text: [[start, end,
# function key], ...]}, for the next recorded step's "functionTexts".
_glpython_pending_function_texts = {}
_glpython_repr_keys = []
# P88: the objects written "(●: K)" in a text, in order, as it is made; and
# by shown text since the last recorded step, for its "valueMarks".
_glpython_repr_objects = []
_glpython_pending_marks = {}

# A text with its functions' marks taken out, and where they were.
def _glpython_unmark(text):
  if "\x00" not in text:
    return text, []
  plain = []
  ranges = []
  length = 0
  for part in re.split(r"(\x00\d+\x01[^\x02]*\x02)", text):
    match = re.fullmatch(r"\x00(\d+)\x01([^\x02]*)\x02", part)
    if match:
      name = match.group(2)
      ranges.append([length, length + len(name), _glpython_repr_keys[int(match.group(1))]])
      part = name
    plain.append(part)
    length += len(part)
  return "".join(plain), ranges

def _glpython_function_key(value):
  if isinstance(value, _GLPYTHON_FUNCTION_TYPES):
    imported = _glpython_imported_function(value)
    if imported is not None:
      return imported
  elif not isinstance(value, _GlpythonFunction):
    return None
  # The program's own, or a method of a built-in type ("xs.append").
  known = _glpython_function_ids.get(id(value))
  if known is not None:
    return known[0]
  key = f"function#{len(_glpython_function_ids) + 1}"
  # The function stays alive with its id, so the id isn't reused.
  _glpython_function_ids[id(value)] = (key, value)
  if isinstance(value, _GlpythonFunction):
    qualname = value._glpython_qualname
    cells = [(name, cell.real) for name, cell in value.cells.items()]
  else:
    func = getattr(value, "__func__", value)
    qualname = getattr(func, "__qualname__", "") or ""
    code = getattr(func, "__code__", None)
    cells = [(name, cell) for name, cell in zip(code.co_freevars, func.__closure__ or ()) if not name.startswith("__")] if code is not None else []
  defined_in = qualname.rsplit(".<locals>.", 1)[0].rsplit(".", 1)[-1] if ".<locals>." in qualname else None
  entry_cells = []
  for name, real in cells:
    cell_key = _glpython_cell_ids.get(id(real))
    if cell_key is None:
      cell_key = f"cell#{len(_glpython_cell_ids) + 1}"
      _glpython_cell_ids[id(real)] = cell_key
      _glpython_cells_shown[cell_key] = [real, None]
    entry_cells.append([name, cell_key])
  _glpython_function_values[key] = {"name": getattr(value, "__name__", qualname), "definedIn": defined_in, "cells": entry_cells}
  return key

# The kept variables' values that changed since the last recorded step.
def _glpython_changed_cells():
  changed = {}
  for cell_key, shown in _glpython_cells_shown.items():
    try:
      value = shown[0].cell_contents
    except ValueError:
      text = None
    else:
      text = _glpython_describe_for_locals_panel(value)
    if text != shown[1]:
      shown[1] = text
      changed[cell_key] = text
  return changed

# The trees of the panel's values that read as one (_glpython_tree_of), for
# "listtree": like the full values, the next recorded step gets them as
# "trees" ({shown text: index into the trace's "trees"}), each tree stored
# once per trace.
_glpython_pending_trees = {}
_glpython_trees = []
_glpython_tree_index = {}

def _glpython_note_tree(shown, value):
  if _glpython_muted:
    return
  tree = _glpython_tree_of(value)
  if tree is None:
    return
  key = json.dumps(tree)
  index = _glpython_tree_index.get(key)
  if index is None:
    index = len(_glpython_trees)
    _glpython_trees.append(tree)
    _glpython_tree_index[key] = index
  _glpython_pending_trees[shown] = index

# ---------------------------------------------------------------------------
# Objects with arrows (P83), only when the visualizer's option asks for them
# (_glpython_set_pointers): lists, dicts, sets, instances of the program's
# own classes, closures (functions that keep cells) and the cells themselves
# are objects, each with a key ("object#<n>", numbered as they are first
# seen, the parts of a value before the value: about the order they were
# made in). A row whose value is an object reads as its key; a tuple's text
# marks the objects in it as "\x00object#<n>\x00". Every recorded step
# carries "objects": {key: description or None} - what changed since the
# step before among the objects the step shows (P86: those reachable from
# a binder - a variable, a parameter, a cell, a default value, a class
# attribute -, shown from the first step they are reachable in to the last,
# _glpython_finish_objects). Display only: nothing here changes what the
# program does.
# ---------------------------------------------------------------------------
_glpython_pointers = False
_glpython_object_ids = {}
_glpython_objects_shown = {}
# The values whose texts the steps show, by text, since the last recorded
# step (to tell which object a substituted value is).
_glpython_pending_values = {}
_GLPYTHON_OBJECT_ITEMS = 40
_GLPYTHON_MAX_OBJECTS = 80
# How many objects a step's walk from the binders follows at most.
_GLPYTHON_REACH_LIMIT = 4 * _GLPYTHON_MAX_OBJECTS
_glpython_own_classes = {}
# Where the program's classes are defined (P87): {id: (class, [path, node
# id of its "class"])}, for the box an instance opens.
_glpython_class_defs = {}
# P88: the program's methods the visualizer steps through: {real method's
# code: (traced function, class it is defined in, real method)}; and the
# open stepped methods' (class, self), for a super() without arguments.
_glpython_method_functions = {}
_glpython_method_stack = []
# At the error step: the scopes open where the error happened, and those of
# the frames of a call in one step that failed ((scopes, extra)).
_glpython_error_roots = None

def _glpython_set_pointers(flag):
  global _glpython_pointers
  _glpython_pointers = bool(flag)

def _glpython_is_own_class(cls):
  known = _glpython_own_classes.get(id(cls))
  if known is not None and known[1] is cls:
    return known[0]
  module = getattr(cls, "__module__", None)
  if cls.__name__.startswith("_Glpython"):
    own = False
  elif module == "__main__":
    own = True
  else:
    file = getattr(sys.modules.get(module), "__file__", None) if isinstance(module, str) else None
    own = file in _glpython_own_files
  _glpython_own_classes[id(cls)] = (own, cls)
  return own

# The cells a function keeps: [(name, real cell)].
def _glpython_closure_cells(value):
  if isinstance(value, _GlpythonFunction):
    return [(name, cell.real) for name, cell in value.cells.items()]
  if isinstance(value, _glpython_types.FunctionType) and value.__closure__ and value.__code__.co_filename in _glpython_own_files:
    return [(name, cell) for name, cell in zip(value.__code__.co_freevars, value.__closure__) if not name.startswith("__")]
  return []

# What a default value or a class attribute must be for its function or
# class to become an object (P86): a list, dict, set or instance.
def _glpython_is_held(value):
  if isinstance(value, (type, _glpython_types.CellType)):
    return False
  return _glpython_is_own_class(type(value)) or isinstance(value, (list, dict, set))

# A function's default values that are objects, in parameter order:
# [(parameter, value)] (P86).
def _glpython_function_defaults(value):
  if isinstance(value, _GlpythonFunction):
    positional, keyword = value.defaults or ((), {})
    arguments = value.node.args
    params = [arg.arg for arg in [*arguments.posonlyargs, *arguments.args]]
  elif isinstance(value, _glpython_types.FunctionType) and value.__code__.co_filename in _glpython_own_files:
    positional = value.__defaults__ or ()
    keyword = value.__kwdefaults__ or {}
    params = list(value.__code__.co_varnames[:value.__code__.co_argcount])
  else:
    return []
  named = list(zip(params[len(params) - len(positional):], positional)) + list(keyword.items())
  return [(name, item) for name, item in named if _glpython_is_held(item)]

# A class's attributes that are objects (P86), as Python has them in its
# __dict__; methods and the others aren't listed.
def _glpython_class_attributes(cls):
  if not _glpython_is_own_class(cls):
    return []
  try:
    attributes = list(vars(cls).items())
  except TypeError:
    return []
  return [(name, item) for name, item in attributes if isinstance(name, str) and _glpython_visible_name(name) and _glpython_is_held(item)]

# The class attributes an instance reaches through its class and doesn't
# shadow (P87), as Python looks them up: [(name, value, the class it is
# found in)], in the order of the classes' __dict__s along the MRO; not
# functions, methods or names starting with "__".
_GLPYTHON_METHOD_TYPES = (_glpython_types.FunctionType, _glpython_types.BuiltinFunctionType, staticmethod, classmethod, property)

def _glpython_class_rows(value):
  own = getattr(value, "__dict__", None)
  seen = set(own) if isinstance(own, dict) else set()
  rows = []
  for klass in type(value).__mro__:
    if klass is object or not _glpython_is_own_class(klass):
      continue
    try:
      attributes = list(vars(klass).items())
    except TypeError:
      continue
    for name, item in attributes:
      if not isinstance(name, str) or name.startswith("__") or name in seen:
        continue
      seen.add(name)
      if isinstance(item, _GLPYTHON_METHOD_TYPES) or isinstance(item, _GlpythonFunction):
        continue
      rows.append((name, item, klass.__name__))
      if len(rows) >= _GLPYTHON_OBJECT_ITEMS:
        return rows
  return rows

def _glpython_object_kind(value):
  if isinstance(value, _glpython_types.CellType):
    return "cell"
  if isinstance(value, type):
    return "class" if _glpython_class_attributes(value) else None
  if _glpython_is_own_class(type(value)):
    return "instance"
  if isinstance(value, list):
    return "list"
  if isinstance(value, dict):
    return "dict"
  if isinstance(value, set):
    return "set"
  if isinstance(value, (_GlpythonFunction, _glpython_types.FunctionType)) and (_glpython_closure_cells(value) or _glpython_function_defaults(value)):
    return "function"
  return None

# P88: what "(●: K)" names for a value whose Python text is only its
# address ("<__main__.K object at 0x…>"): an instance of the program's
# class without a __repr__ of its own (its class's name), a function kept as
# an object ("\x04" and its name); None for every other value.
def _glpython_plain_label(value):
  kind = _glpython_object_kind(value)
  if kind == "instance":
    return type(value).__name__ if type(value).__repr__ is object.__repr__ else None
  if kind == "function":
    name = getattr(value, "__name__", None)
    return "\x04" + (name if isinstance(name, str) else "?")
  return None

# P88: where a change in place or a read lands in an object - "index:<i>",
# "key:<the key's text>", "attr:<name>", "end" (a new element, entry or row)
# - noted while the step runs, by the object ({id: (object, part)}).
_glpython_pending_write_parts = {}
_glpython_pending_write_reads = []

def _glpython_note_write_part(obj, part):
  if _glpython_pointers and not _glpython_muted and _glpython_object_kind(obj) is not None:
    _glpython_pending_write_parts.setdefault(id(obj), (obj, part))

def _glpython_part_of(obj, index=None, attr=None, adding=False):
  if attr is not None:
    if isinstance(obj, type):
      return f"attr:{attr}"
    own = getattr(obj, "__dict__", None)
    if adding and not (isinstance(own, dict) and attr in own):
      return "end"
    return f"attr:{attr}"
  if isinstance(obj, list) and type(index) is int:
    position = index + len(obj) if index < 0 else index
    return f"index:{position}" if 0 <= position < len(obj) else None
  if isinstance(obj, dict):
    try:
      present = index in obj
    except TypeError:
      return None
    if adding and not present:
      return "end"
    return f"key:{_glpython_pointer_text(index, 30)}" if present else None
  return None

def _glpython_object_children(value, kind):
  import itertools
  if kind == "list" or kind is None:
    return list(value[:_GLPYTHON_OBJECT_ITEMS])
  if kind == "dict":
    return [part for pair in itertools.islice(value.items(), _GLPYTHON_OBJECT_ITEMS) for part in pair]
  if kind == "set":
    return list(itertools.islice(value, _GLPYTHON_OBJECT_ITEMS))
  if kind == "instance":
    attributes = getattr(value, "__dict__", None)
    own = list(itertools.islice(attributes.values(), _GLPYTHON_OBJECT_ITEMS)) if isinstance(attributes, dict) else []
    return own + [item for _, item, _ in _glpython_class_rows(value)]
  if kind == "function":
    return [item for _, item in _glpython_function_defaults(value)] + [cell for _, cell in _glpython_closure_cells(value)]
  if kind == "class":
    return [item for _, item in _glpython_class_attributes(value)]
  if kind == "cell":
    try:
      return [value.cell_contents]
    except ValueError:
      return []
  return []

# Gives `value` and the objects in it their keys, the parts first.
def _glpython_register_objects(value):
  stack = [(value, False)]
  seen = set()
  while stack:
    item, expanded = stack.pop()
    known = _glpython_object_ids.get(id(item))
    if known is not None and known[1] is item:
      continue
    kind = _glpython_object_kind(item)
    if kind is None and type(item) is not tuple:
      continue
    if expanded:
      if kind is not None:
        _glpython_object_ids[id(item)] = (f"object#{len(_glpython_object_ids) + 1}", item)
      continue
    if id(item) in seen:
      continue
    seen.add(id(item))
    stack.append((item, True))
    for child in reversed(_glpython_object_children(item, kind)):
      stack.append((child, False))

def _glpython_object_key(value):
  known = _glpython_object_ids.get(id(value))
  if known is not None and known[1] is value:
    return known[0]
  if _glpython_object_kind(value) is None:
    return None
  _glpython_register_objects(value)
  return _glpython_object_ids[id(value)][0]

def _glpython_has_object(value, depth=0):
  if _glpython_object_kind(value) is not None:
    return True
  return type(value) is tuple and depth < 6 and any(_glpython_has_object(item, depth + 1) for item in value[:_GLPYTHON_OBJECT_ITEMS])

# A value as a row or an object's part shows it: an object's key, a tuple
# with its objects marked, a function's key, else its text.
def _glpython_pointer_text(value, limit=60, marked=False):
  key = _glpython_object_key(value)
  if key is not None:
    return f"\x00{key}\x00" if marked else key
  if type(value) is tuple and _glpython_has_object(value):
    parts = [_glpython_pointer_text(item, 30, True) for item in value[:_GLPYTHON_OBJECT_ITEMS]]
    if len(value) > _GLPYTHON_OBJECT_ITEMS:
      parts.append("…")
    return "(" + ", ".join(parts) + ("," if len(parts) == 1 else "") + ")"
  if not marked:
    function = _glpython_function_key(value)
    if function is not None:
      return function
  return _glpython_safe_repr(value, limit)

def _glpython_object_description(value, kind):
  import itertools
  items = []
  size = None
  inherited = []
  if kind == "list":
    items = [[str(index), _glpython_pointer_text(item)] for index, item in enumerate(value[:_GLPYTHON_OBJECT_ITEMS])]
    size = len(value)
  elif kind == "dict":
    items = [[_glpython_pointer_text(key, 30), _glpython_pointer_text(item)] for key, item in itertools.islice(value.items(), _GLPYTHON_OBJECT_ITEMS)]
    size = len(value)
  elif kind == "set":
    items = [[None, _glpython_pointer_text(item)] for item in itertools.islice(value, _GLPYTHON_OBJECT_ITEMS)]
    size = len(value)
  elif kind == "instance":
    attributes = getattr(value, "__dict__", None)
    if isinstance(attributes, dict):
      items = [[str(name), _glpython_pointer_text(item)] for name, item in itertools.islice(attributes.items(), _GLPYTHON_OBJECT_ITEMS)]
      size = len(attributes)
    # Its class attributes after its own (P87), «aus Klasse K».
    inherited = [[name, _glpython_pointer_text(item), origin] for name, item, origin in _glpython_class_rows(value)]
  elif kind == "function":
    # «Standardwert acc ●» before «Merkt sich» (P86).
    defaults = [[name, _glpython_object_key(item)] for name, item in _glpython_function_defaults(value)]
    items = defaults + [[name, _glpython_object_key(cell)] for name, cell in _glpython_closure_cells(value)]
  elif kind == "class":
    items = [[name, _glpython_pointer_text(item)] for name, item in _glpython_class_attributes(value)]
  elif kind == "cell":
    try:
      items = [[None, _glpython_pointer_text(value.cell_contents)]]
    except ValueError:
      items = []
  description = {"kind": kind, "items": items}
  if kind == "instance":
    description["label"] = type(value).__name__
    known = _glpython_class_defs.get(id(type(value)))
    if known is not None and known[0] is type(value):
      description["definition"] = known[1]
  elif kind == "class":
    description["label"] = value.__name__
  elif kind == "function":
    description["label"] = getattr(value, "__name__", "?")
    # Where its `def` is, for the box with its definition (P85).
    node_id = getattr(getattr(value, "node", None), "_glpython_id", None) if isinstance(value, _GlpythonFunction) else None
    if node_id is not None and value.def_path is not None:
      description["definition"] = [value.def_path, node_id]
    if defaults:
      description["defaults"] = len(defaults)
  if size is not None and size > len(items):
    description["more"] = size - len(items)
  if kind == "instance" and inherited:
    description["items"] = items + inherited
  return description

# What an object holds itself, without the class attributes an instance
# only reaches (P87): a change of it is a change in place.
def _glpython_own_content(description):
  return json.dumps({**description, "items": [item for item in description["items"] if len(item) == 2]})

def _glpython_visible_name(name):
  return not (name.startswith("_glpython") or (name.startswith("__") and name.endswith("__")))

# The binders (P86): the globals, the open calls' variables (a cell as
# itself) and `extra` (the frames of a call in one step that failed). The
# cells, default values and class attributes are reached through their
# functions and classes; the current expression is no binder.
def _glpython_object_roots(scopes, extra):
  roots = []
  if _glpython_module_scope is not None:
    roots.extend(value for name, value in _glpython_module_scope.vars.items() if _glpython_visible_name(name))
  for scope in list(scopes) + list(extra):
    for name, value in itertools_chain(scope.vars.items(), scope.free.items()):
      if not _glpython_visible_name(name):
        continue
      if isinstance(value, _GlpythonCell):
        if value.value is _GLPYTHON_EMPTY:
          continue
        value = value.real
      roots.append(value)
  return roots

def itertools_chain(*parts):
  for part in parts:
    yield from part

# What an object's description is made of: its parts as the objects
# themselves (kept, so an address is never taken by a new value while we
# compare) and whether they alone decide its text. If they are the same
# ones as at the step before, the description can't have changed.
_GLPYTHON_STABLE_TYPES = (int, float, complex, str, bytes, bool, type(None))

def _glpython_object_parts(item, kind):
  import itertools
  if kind == "list":
    parts = (len(item), *item[:_GLPYTHON_OBJECT_ITEMS])
  elif kind == "dict":
    parts = (len(item), *(part for pair in itertools.islice(item.items(), _GLPYTHON_OBJECT_ITEMS) for part in pair))
  elif kind == "set":
    parts = (len(item), *itertools.islice(item, _GLPYTHON_OBJECT_ITEMS))
  elif kind == "instance":
    attributes = getattr(item, "__dict__", None)
    parts = (len(attributes), *(part for pair in itertools.islice(attributes.items(), _GLPYTHON_OBJECT_ITEMS) for part in pair)) if isinstance(attributes, dict) else ()
    parts = (*parts, *(part for row in _glpython_class_rows(item) for part in row))
  elif kind == "cell":
    try:
      parts = (item.cell_contents,)
    except ValueError:
      parts = (_GLPYTHON_EMPTY,)
  elif kind == "class":
    parts = tuple(part for pair in _glpython_class_attributes(item) for part in pair)
  else:
    parts = (*(part for pair in _glpython_function_defaults(item) for part in pair), *(cell for _, cell in _glpython_closure_cells(item)))
  stable = all(type(part) in _GLPYTHON_STABLE_TYPES or part is _GLPYTHON_EMPTY or _glpython_object_kind(part) is not None for part in parts)
  return parts, stable

def _glpython_same_parts(before, after):
  return len(before) == len(after) and all(one is other for one, other in zip(before, after))

# P86: the objects reachable from the binders at this step, in the order
# the walk meets them ("_reach"), and the descriptions among them that
# changed ("_objectsRaw"). _glpython_finish_objects turns them into each
# step's "objects" once the trace is recorded.
def _glpython_attach_objects(entry, scopes=None, extra=()):
  frame_scopes = _glpython_frame_scopes if scopes is None else scopes
  roots = _glpython_object_roots([frame_scopes[frame_id] for frame_id in sorted(frame_scopes)], extra)
  stack = list(reversed(roots))
  seen = set()
  reach = []
  while stack and len(reach) < _GLPYTHON_REACH_LIMIT and len(seen) < 20 * _GLPYTHON_REACH_LIMIT:
    item = stack.pop()
    if id(item) in seen:
      continue
    seen.add(id(item))
    kind = _glpython_object_kind(item)
    if kind is None and type(item) is not tuple:
      continue
    if kind is not None:
      reach.append((_glpython_object_key(item), item, kind))
    stack.extend(reversed(_glpython_object_children(item, kind)))
  changed = {}
  writes = []
  for key, item, kind in reach:
    parts, stable = _glpython_object_parts(item, kind)
    shown = _glpython_objects_shown.get(key)
    if shown is not None and stable and shown[2] and _glpython_same_parts(shown[0], parts):
      continue
    description = _glpython_object_description(item, kind)
    text = json.dumps(description)
    own = _glpython_own_content(description)
    if shown is None or shown[1] != text:
      changed[key] = description
    # Changed in place in this step (P87): what it holds itself differs.
    if shown is not None and shown[3] != own:
      writes.append(key)
    _glpython_objects_shown[key] = (parts, text, stable, own)
  entry["_reach"] = [key for key, _, _ in reach]
  if changed:
    entry["_objectsRaw"] = changed
  if writes:
    entry["_writes"] = writes

# P86: each object is shown from the first step it is reachable in to the
# last, in between too; by first appearance (then as made: the parts before
# the whole), at most _GLPYTHON_MAX_OBJECTS at a time. The shown ones are
# always the first of those reachable around the step, so one that comes
# later is always below them. Each step gets what changed: an object that
# comes (its description), one whose description changed, one that goes
# (None).
def _glpython_finish_objects(steps):
  first = {}
  last = {}
  for index, entry in enumerate(steps):
    for key in entry.get("_reach", ()):
      first.setdefault(key, index)
      last[key] = index
  order = sorted(first, key=lambda key: (first[key], int(key[7:])))
  rank = {key: position for position, key in enumerate(order)}
  starting = {}
  ending = {}
  for key in order:
    starting.setdefault(first[key], []).append(key)
    ending.setdefault(last[key], []).append(key)
  active = set()
  latest = {}
  shown = []
  shown_set = set()
  for index, entry in enumerate(steps):
    raw = entry.pop("_objectsRaw", None) or {}
    entry.pop("_reach", None)
    entry.pop("objects", None)
    raw_writes = entry.pop("_writes", ())
    write_node = entry.pop("_writeNode", None)
    write_parts = entry.pop("_writeParts", None) or {}
    write_reads = entry.pop("_writeReads", None) or []
    latest.update(raw)
    if index in starting or index - 1 in ending:
      active.update(starting.get(index, ()))
      active.difference_update(ending.get(index - 1, ()))
      now = sorted(active, key=rank.__getitem__)[:_GLPYTHON_MAX_OBJECTS]
    else:
      now = shown
    now_set = set(now)
    changed = {}
    for key in now:
      if key not in shown_set or key in raw:
        changed[key] = latest[key]
    for key in shown:
      if key not in now_set:
        changed[key] = None
    if changed:
      entry["objects"] = changed
    # The objects this step changed in place (P87), shown before and after,
    # and where in the step's statement the change is made.
    writes = [key for key in raw_writes if key in now_set and key in shown_set]
    if writes and write_node is not None:
      entry["writes"] = writes
      entry["writeNodeId"] = write_node
      # P88: where in each object, and the old value an augmented
      # assignment reads (drawn the step before, with the write arrows).
      parts = {key: write_parts[key] for key in writes if key in write_parts}
      if parts:
        entry["writeParts"] = parts
    reads = [read for read in write_reads if read[0] in shown_set]
    if reads:
      entry["writeReads"] = reads
    # A read of one element, entry or row (P88), of an object shown.
    if "reads" in entry:
      kept = [read for read in entry["reads"] if read[0] in now_set]
      if kept:
        entry["reads"] = kept
      else:
        del entry["reads"]
    shown, shown_set = now, now_set

# ---------------------------------------------------------------------------
# Scopes, as CPython has them (P80). The module's variables are a dict; a
# function call's are a dict too, except those an inner function uses: each
# of these lives in a cell (_GlpythonCell), made by the call, kept by every
# inner function defined in it (its closure) and shared by all their calls,
# after the call has returned too. A name is looked up in Python's order:
# the call's own variables, the cells of the enclosing calls, the module,
# the built-ins. `global` names go to the module, `nonlocal` ones to the
# cell. Which names are which comes from CPython's compiler
# (_glpython_scope_info).
# ---------------------------------------------------------------------------
_GLPYTHON_EMPTY = object()

class _GlpythonCell:
  # A variable of a call that an inner function uses: its value, the name,
  # the function it belongs to («aus outer_function») and that call's frame
  # and scope (whose box shows it while it is open). An object of its own,
  # so a later view can draw it. Its value lives in a real Python cell
  # (P81), which the code real Python runs for the visualizer shares (a
  # lambda in a comprehension, a generator, a class's methods), so both
  # always see the same variable.
  __slots__ = ("real", "name", "owner", "owner_frame_id", "owner_scope")

  def __init__(self, name, owner, value=_GLPYTHON_EMPTY, real=None):
    self.real = real if real is not None else _glpython_types.CellType()
    if value is not _GLPYTHON_EMPTY:
      self.real.cell_contents = value
    self.name = name
    self.owner = owner
    self.owner_frame_id = None
    self.owner_scope = None

  @property
  def value(self):
    try:
      return self.real.cell_contents
    except ValueError:
      return _GLPYTHON_EMPTY

  @value.setter
  def value(self, value):
    if value is _GLPYTHON_EMPTY:
      try:
        del self.real.cell_contents
      except ValueError:
        pass
    else:
      self.real.cell_contents = value

  def __repr__(self):
    return f"<cell {self.name} of {self.owner}>"

# Frames whose variables a step changed from another frame (a global
# assigned in a function, a cell assigned in an inner function): the next
# recorded step carries their new snapshots (frameLocals).
_glpython_dirty_frames = {}
# The scopes of the open boxes, by frame id.
_glpython_frame_scopes = {}

class _GlpythonScope:
  def __init__(self, vars_dict, parent=None, kind="module"):
    self.vars = vars_dict
    self.parent = parent
    self.kind = kind
    self.free = {}
    self.declared_globals = frozenset()
    self.local_names = frozenset()
    # A call's: its function's qualified name, for what real Python
    # defines in it ("f.<locals>.K").
    self.qualname = None

  def get(self, name):
    scope = self
    while scope is not None:
      if scope.kind == "function":
        if name not in scope.declared_globals:
          if name in scope.vars:
            value = scope.vars[name]
            if isinstance(value, _GlpythonCell):
              if value.value is _GLPYTHON_EMPTY:
                raise UnboundLocalError(f"cannot access local variable '{name}' where it is not associated with a value")
              return value.value
            return value
          if name in scope.free:
            value = scope.free[name].value
            if value is _GLPYTHON_EMPTY:
              raise NameError(f"cannot access free variable '{name}' where it is not associated with a value in enclosing scope")
            return value
          # A name the function assigns anywhere is local to it for the
          # whole body (Python decides this when compiling): read before its
          # assignment, it fails rather than falling back to a global.
          if name in scope.local_names:
            raise UnboundLocalError(f"cannot access local variable '{name}' where it is not associated with a value")
        scope = scope.module_scope
        continue
      if name in scope.vars:
        return scope.vars[name]
      scope = scope.parent
    import builtins
    if hasattr(builtins, name):
      return getattr(builtins, name)
    raise NameError(f"name '{name}' is not defined")

  def set(self, name, value):
    if self.kind == "function":
      if name in self.declared_globals:
        self.module_scope.vars[name] = value
        _glpython_dirty_frames[0] = self.module_scope
        return
      cell = self.vars.get(name)
      if not isinstance(cell, _GlpythonCell):
        cell = self.free.get(name)
      if cell is not None:
        cell.value = value
        if cell.owner_scope is not self and cell.owner_frame_id is not None and cell.owner_frame_id in _glpython_frame_scopes:
          _glpython_dirty_frames[cell.owner_frame_id] = cell.owner_scope
        return
    self.vars[name] = value

  def delete(self, name):
    if self.kind == "function":
      if name in self.declared_globals:
        del self.module_scope.vars[name]
        _glpython_dirty_frames[0] = self.module_scope
        return
      cell = self.vars.get(name)
      if not isinstance(cell, _GlpythonCell):
        cell = self.free.get(name)
      if cell is not None:
        cell.value = _GLPYTHON_EMPTY
        return
    if name in self.vars:
      del self.vars[name]

  # The cell an inner function defined here keeps for `name`.
  def cell_for(self, name):
    value = self.vars.get(name)
    if isinstance(value, _GlpythonCell):
      return value
    if name in self.free:
      return self.free[name]
    return _GlpythonCell(name, "?", self.vars.get(name, _GLPYTHON_EMPTY))

  # This scope's own variables and its enclosing ones, with their values
  # (cells read, unassigned ones left out).
  def own_items(self):
    for name, value in self.vars.items():
      if isinstance(value, _GlpythonCell):
        if value.value is _GLPYTHON_EMPTY:
          continue
        value = value.value
      yield name, value

  def free_items(self):
    for name, cell in self.free.items():
      if cell.value is not _GLPYTHON_EMPTY:
        yield name, cell.value

_glpython_module_scope = None

# A call's scope: its parameters, a cell for each of its variables an inner
# function uses (a parameter's in its place), the cells of the function's
# closure.
def _glpython_make_function_scope(vars_dict, info=None, cells=None, owner="?", qualname=None):
  scope = _GlpythonScope(vars_dict, parent=None, kind="function")
  scope.module_scope = _glpython_module_scope
  scope.qualname = qualname or owner
  if info is not None:
    scope.local_names = info.local_names
    scope.declared_globals = info.declared_globals
    for name in info.cell_names:
      cell = _GlpythonCell(name, owner, vars_dict.get(name, _GLPYTHON_EMPTY))
      cell.owner_scope = scope
      vars_dict[name] = cell
  scope.free = dict(cells or {})
  return scope

class _GlpythonScopeInfo:
  # How Python's compiler sees a function: its local names, those of them
  # inner functions use (cells), the enclosing ones it uses (free) and the
  # ones it declares global.
  __slots__ = ("local_names", "cell_names", "free_names", "declared_globals")

  def __init__(self, local_names=frozenset(), cell_names=(), free_names=(), declared_globals=frozenset()):
    self.local_names = local_names
    self.cell_names = cell_names
    self.free_names = free_names
    self.declared_globals = declared_globals

_GLPYTHON_SCOPE_NODES = (ast.FunctionDef, ast.AsyncFunctionDef, ast.Lambda)

def _glpython_declared(node, kind):
  # The names of the function's own `global` (or `nonlocal`) statements,
  # not those of the functions inside it.
  names = set()
  stack = list(node.body) if isinstance(node.body, list) else [node.body]
  while stack:
    child = stack.pop()
    if isinstance(child, kind):
      names.update(child.names)
    if isinstance(child, _GLPYTHON_SCOPE_NODES + (ast.ClassDef,)):
      continue
    stack.extend(ast.iter_child_nodes(child))
  return frozenset(names)

# Its local names as the function's own scope has them: the code object
# also lists an inlined comprehension's variables (Python 3.12, PEP 709),
# which outside the comprehension are the module's (P81).
def _glpython_info_from_code(node, code):
  own = _glpython_local_names(node)
  if own is None:
    own = frozenset(code.co_varnames) | frozenset(code.co_cellvars)
  return _GlpythonScopeInfo(own, tuple(name for name in code.co_cellvars if name in own), tuple(code.co_freevars), _glpython_declared(node, ast.Global))

# Compiles a function defined in the module (or in a class) with
# everything defined inside it, and notes on each of their nodes what
# CPython's compiler decided (_glpython_scope). A function defined inside
# another one was noted when the outermost one was.
def _glpython_analyze_scopes(root):
  import copy as _copy
  module = ast.Module(body=[ast.Expr(value=root) if isinstance(root, ast.Lambda) else root], type_ignores=[])
  try:
    try:
      code = compile(module, "<glpython-scopes>", "exec")
    except (TypeError, ValueError):
      code = compile(ast.fix_missing_locations(_copy.deepcopy(module)), "<glpython-scopes>", "exec")
  except SyntaxError:
    root._glpython_scope = _GlpythonScopeInfo(_glpython_local_names(root) or frozenset(), (), (), _glpython_declared(root, ast.Global))
    return
  codes = {}
  def collect(code_object):
    for const in code_object.co_consts:
      if isinstance(const, _glpython_types.CodeType):
        codes.setdefault((const.co_name, const.co_firstlineno), []).append(const)
        collect(const)
  collect(code)
  nodes = sorted((child for child in ast.walk(root) if isinstance(child, _GLPYTHON_SCOPE_NODES)), key=lambda child: (child.lineno, child.col_offset))
  for child in nodes:
    if isinstance(child, ast.Lambda):
      key = ("<lambda>", child.lineno)
    else:
      key = (child.name, min([child.lineno] + [decorator.lineno for decorator in child.decorator_list]))
    found = codes.get(key)
    if found:
      child._glpython_scope = _glpython_info_from_code(child, found.pop(0))

def _glpython_scope_info(node):
  info = getattr(node, "_glpython_scope", None)
  if info is None:
    _glpython_analyze_scopes(node)
    info = getattr(node, "_glpython_scope", None) or _GlpythonScopeInfo(_glpython_local_names(node) or frozenset())
    node._glpython_scope = info
  return info

# The names local to a function's own scope, as Python's symbol table has
# them (parameters and every name the body binds, minus global/nonlocal
# ones; not a comprehension's variables), or None. The function is compiled
# on its own, its `nonlocal`s as `global`s (only its own locals matter).
class _GlpythonNonlocalAsGlobal(ast.NodeTransformer):
  def visit_Nonlocal(self, node):
    return ast.Global(names=node.names)

def _glpython_local_names(node):
  import copy
  import symtable
  body = [ast.Return(value=node.body)] if isinstance(node, ast.Lambda) else node.body
  definition = ast.FunctionDef(name="_glpython_function", args=node.args, body=body, decorator_list=[], returns=None, type_params=[])
  try:
    definition = _GlpythonNonlocalAsGlobal().visit(copy.deepcopy(definition))
    table = symtable.symtable(ast.unparse(ast.fix_missing_locations(ast.Module(body=[definition], type_ignores=[]))), "<glpython>", "exec")
    function = table.get_children()[0]
    return frozenset(name for name in function.get_identifiers() if function.lookup(name).is_local())
  except (SyntaxError, IndexError, RecursionError):
    return None

# ---------------------------------------------------------------------------
# Step recording. Every recorded step captures a source span (line/col) and,
# for expression steps, the substituted display text to show for that node
# once evaluated (e.g. "3 * 4" -> "12"), which is exactly what lets the UI
# show sub-expressions collapsing into their computed values one at a time.
# ---------------------------------------------------------------------------
_glpython_trace_log = []
_glpython_step_count = 0
_glpython_stdout_len = 0
_glpython_graphics_commands = None
_glpython_call_depth = 0
_GLPYTHON_MAX_CALL_DEPTH = 200
# Node ids whose "eval" step should never be shown as an inline substitution
# even though they're otherwise substitutable (e.g. a for-loop's iterable
# expression "range(3)" - the user should always see the call as written,
# not collapsed to its result "range(0, 3)", since it's the loop-iter step's
# own annotation that communicates the current value instead).
_glpython_suppress_substitution_ids = set()
# Inside a call of a function evaluated in one step (P75): how many such
# calls are running. Their bodies are interpreted as usual but record
# nothing, so the call reads as a library function's: no pending step, no
# box, only its value at the call site. `_glpython_muted_work` counts what
# they would have recorded, so an endless loop in one still ends at a limit.
_glpython_muted = 0
_glpython_muted_work = 0
_GLPYTHON_MAX_MUTED_WORK = 200 * _GLPYTHON_MAX_STEPS
# The traced program's functions evaluated in one step: the menu's choices
# ({qualified name: stepped through}) over the source's marks.
_GLPYTHON_ONE_STEP_MARK = "# Visualizer: in einem Schritt"
# Set by such a call right before it returns (P76): where the program's
# output stood when it started, so its step can show what it printed. Read
# once by _eval_call, like _glpython_last_call_frame_id.
_glpython_last_one_step = None
# For each call running muted, innermost last (P77): what its box would show
# in place by now - {node id: value text} as buildSubstitutionsUpTo keeps it
# (a loop's new round resets its body), and the loop variables' annotations.
# The frames of an error take it (_glpython_one_step_frame), so their lines
# read as at the moment of the error.
_glpython_muted_states = []
_glpython_step_choices = {}

def _glpython_set_step_choices(choices_json):
  global _glpython_step_choices
  _glpython_step_choices = json.loads(choices_json) if choices_json else {}

# Call-frame tracking, used to render a boxed "def foo(a=1):" frame at a
# user-defined function's call site (instead of jumping the highlight to its
# definition elsewhere in the file). Every frame gets a unique, ever-
# increasing id (module scope is frame 0); _glpython_frame_stack is the
# current call chain of frame ids, and every recorded step automatically
# tags itself with the frame it executed in (see _glpython_record), so the
# UI can later filter "just this frame's steps" to render its box content
# and figure out which frames are still open at any point in the trace.
_glpython_frame_id_counter = 0
_glpython_frame_stack = [0]
# Set by _eval_call immediately before invoking a callable, and consumed
# (read once, then cleared) by _GlpythonFunction.__call__ so it can anchor
# its call-enter step at the exact Call node - this only works because
# execution is single-threaded and synchronous, so no other call can be
# "in flight" between the two. Left as None for anything that isn't a
# _GlpythonFunction (builtins never read it), and cleared before it could
# ever be misattributed to some unrelated inner call the builtin makes.
_glpython_pending_call_node = None
# Set by _GlpythonFunction.__call__ right before it returns, so _eval_call
# can tag its own closing "eval" step with the frame id that just finished -
# this is what lets the UI know exactly which step collapses which box.
_glpython_last_call_frame_id = None
# Set alongside it: which return statement that call executed (see
# _exec_return), or None if it ended without one.
_glpython_last_call_return = None

class _GlpythonCallDepthExceeded(Exception):
  pass

# The UI indexes text in UTF-16 code units (JavaScript strings), but Python's
# ast reports columns in UTF-8 bytes and tokenize in characters - they only
# agree on plain ASCII lines, not with "ü" (2 bytes, 1 unit) or "🙂" (4 bytes,
# 1 character, 2 units). Every offset into a line goes through these two:
# _glpython_text_before for the text in front of it (to slice a Python
# string), _glpython_ui_column for a column sent to the UI. `unit` says what
# `offset` counts ("utf8" bytes or "chars").
def _glpython_text_before(line, offset, unit="utf8"):
  return line.encode("utf-8")[:offset].decode("utf-8", "replace") if unit == "utf8" else line[:offset]

def _glpython_ui_column(line, offset, unit="utf8"):
  return len(_glpython_text_before(line, offset, unit).encode("utf-16-le")) // 2

# A node's position for the UI: lines as Python counts them, columns in UTF-16
# code units (set by _glpython_preprocess; nodes it never saw keep Python's).
def _glpython_pos(node):
  return (
    getattr(node, "lineno", None),
    getattr(node, "end_lineno", None),
    getattr(node, "_glpython_col", getattr(node, "col_offset", None)),
    getattr(node, "_glpython_end_col", getattr(node, "end_col_offset", None)),
  )

def _glpython_append_step(entry):
  _glpython_attach_frame_locals(entry)
  _glpython_attach_changed_rows(entry)
  if entry.get("valueText") is not None and entry["valueText"] in _glpython_pending_functions:
    entry["valueFunction"] = _glpython_pending_functions[entry["valueText"]]
  _glpython_pending_functions.clear()
  if _glpython_pending_function_texts:
    entry["functionTexts"] = dict(_glpython_pending_function_texts)
    _glpython_pending_function_texts.clear()
  if _glpython_cells_shown:
    changed = _glpython_changed_cells()
    if changed:
      entry["cells"] = changed
  if _glpython_pending_abbreviations:
    entry["fullValues"] = dict(_glpython_pending_abbreviations)
    _glpython_pending_abbreviations.clear()
  if _glpython_pending_trees:
    entry["trees"] = dict(_glpython_pending_trees)
    _glpython_pending_trees.clear()
  if _glpython_pointers:
    global _glpython_error_roots
    _glpython_pending_values.clear()
    _glpython_pending_marks.clear()
    scopes, extra = _glpython_error_roots if _glpython_error_roots is not None else (None, ())
    _glpython_error_roots = None
    _glpython_attach_objects(entry, scopes, extra)
    # What describing the objects noted belongs to no step.
    for pending in (_glpython_pending_values, _glpython_pending_functions, _glpython_pending_function_texts, _glpython_pending_abbreviations, _glpython_pending_trees):
      pending.clear()
  _glpython_trace_log.append(entry)

def _glpython_count_muted_work():
  global _glpython_muted_work
  _glpython_muted_work += 1
  if _glpython_muted_work > _GLPYTHON_MAX_MUTED_WORK:
    raise _GlpythonTraceLimit()

def _glpython_record(node, kind, label, value_text=None, func_name="<module>", extra_locals=None, reset_node_ids=None, annotate_node_id=None, annotate_text=None, closes_frame_id=None, force=False, extra=None):
  global _glpython_step_count
  if _glpython_muted and not force:
    _glpython_count_muted_work()
    if _glpython_muted_states:
      node_id = getattr(node, "_glpython_id", None)
      if node_id is not None and node_id not in _glpython_suppress_substitution_ids:
        substitutions, annotations = _glpython_muted_states[-1]
        if reset_node_ids:
          for reset_id in reset_node_ids:
            substitutions.pop(reset_id, None)
        if kind == "eval" and value_text is not None:
          substitutions[node_id] = value_text
        if kind == "loop-iter" and annotate_node_id is not None and annotate_text is not None:
          annotations[annotate_node_id] = annotate_text
    return
  # `force` is only used for the final "error" step (see
  # _glpython_record_error), which must always be recorded - even for a
  # suppressed node or when the error struck right at the step limit.
  if not force and getattr(node, "_glpython_id", None) in _glpython_suppress_substitution_ids:
    # These are the sub-expressions of a for-loop's own iterable
    # ("range(3)" in "for i in range(3):") - their substitution is always
    # suppressed (see _exec_for) so the header never collapses to the
    # iterable's value, which means a step recorded here would show
    # literally nothing new: same line, same text, no annotation. Skip
    # recording it rather than giving the learner a no-op step to click
    # through; the loop-iter step right after is what actually changes.
    return
  if not force and _glpython_step_count >= _GLPYTHON_MAX_STEPS:
    raise _GlpythonTraceLimit()
  line, end_line, col, end_col = _glpython_pos(node)
  if line is None:
    return
  entry = {
    "step": _glpython_step_count,
    "path": _glpython_current_path,
    "func": func_name,
    "line": line,
    "endLine": end_line if end_line is not None else line,
    "col": col if col is not None else 0,
    "endCol": end_col if end_col is not None else 0,
    "kind": kind,
    "label": label,
    "nodeId": getattr(node, "_glpython_id", None),
    "valueText": value_text,
    "locals": extra_locals or {},
    "stdoutLen": _glpython_stdout_len,
    "graphicsLen": len(_glpython_graphics_commands) if _glpython_graphics_commands is not None else 0,
    "resetNodeIds": reset_node_ids or [],
    "annotateNodeId": annotate_node_id,
    "annotateText": annotate_text,
    # Which call frame this step executed in (0 = module scope) - see the
    # call-frame tracking globals above.
    "frameId": _glpython_frame_stack[-1],
    "parentFrameId": None,
    "funcDefNodeId": None,
    "funcDefPath": None,
    "paramAnnotations": [],
    "argSources": [],
    # Set only on the "eval" step of a Call node that just finished running
    # a user-defined function - tells the UI which frame's box just closed
    # and should collapse to this step's substituted return value.
    "closesFrameId": closes_frame_id,
    "lookupName": None,
    "lookupFrameId": None,
  }
  # Fields only some kinds of step carry (see their call sites).
  if extra:
    entry.update(extra)
  # Where a change in place starts (P87): the expression, or an
  # assignment's, augmented assignment's or del's target.
  if _glpython_pointers:
    target = node
    if isinstance(node, (ast.Assign, ast.Delete)) and node.targets:
      target = node.targets[0]
    elif isinstance(node, (ast.AugAssign, ast.AnnAssign)):
      target = node.target
    entry["_writeNode"] = getattr(target, "_glpython_id", None)
  if _glpython_pointers:
    if value_text is not None and value_text in _glpython_pending_marks:
      entry["valueMarks"] = _glpython_pending_marks[value_text]
    if _glpython_pending_write_parts:
      entry["_writeParts"] = {_glpython_object_key(obj): part for obj, part in _glpython_pending_write_parts.values() if part is not None}
      _glpython_pending_write_parts.clear()
    if _glpython_pending_write_reads:
      entry["_writeReads"] = [[_glpython_object_key(obj), part] for obj, part in _glpython_pending_write_reads if part is not None]
      _glpython_pending_write_reads.clear()
  # Which object a value shown is (P83), and what the statement still shows.
  if _glpython_pointers and kind != "error":
    value = _glpython_pending_values.get(value_text, _GLPYTHON_EMPTY) if value_text is not None and kind != "branch" else _GLPYTHON_EMPTY
    if value is not _GLPYTHON_EMPTY:
      key = _glpython_object_key(value)
      if key is not None:
        entry["valueObject"] = key
    if annotate_text is not None and annotate_text.startswith("="):
      annotated = _glpython_pending_values.get(annotate_text[1:], _GLPYTHON_EMPTY)
      key = None if annotated is _GLPYTHON_EMPTY else _glpython_object_key(annotated)
      if key is not None:
        entry["annotateObject"] = key
  _glpython_append_step(entry)
  _glpython_step_count += 1

# The rows each shown frame (the module, the open calls) shows, as the
# last step that carried them: {frame id: snapshot}.
_glpython_rows_shown = {}

# Whether a value's text can change while the variable keeps it: a list,
# dict, set or instance changed in place (a tuple holding one too).
def _glpython_may_change(value, depth=0):
  if type(value) in _GLPYTHON_STABLE_TYPES or isinstance(value, (_GlpythonFunction, _glpython_types.FunctionType, _glpython_types.BuiltinFunctionType, type, _glpython_types.ModuleType, range)):
    return False
  if type(value) in (tuple, frozenset):
    return depth < 6 and any(_glpython_may_change(item, depth + 1) for item in itertools_chain(value))
  return True

def _glpython_pending_notes():
  return (_glpython_pending_abbreviations, _glpython_pending_trees, _glpython_pending_functions, _glpython_pending_function_texts, _glpython_pending_values)

# A row's text of a value that can change, again only if its parts did: a
# list, dict or set of numbers, strings and the like whose elements are the
# same ones as when it was last described reads the same.
_glpython_row_texts = {}

def _glpython_row_text(value):
  kind = type(value)
  if kind in (list, dict, set):
    parts = tuple(value) if kind is not dict else tuple(part for pair in value.items() for part in pair)
    if all(type(part) in _GLPYTHON_STABLE_TYPES for part in parts):
      known = _glpython_row_texts.get(id(value))
      if known is not None and known[0] is value and _glpython_same_parts(known[1], parts):
        return known[2]
      text = _glpython_describe_for_locals_panel(value)
      _glpython_row_texts[id(value)] = (value, parts, text)
      return text
  return _glpython_describe_for_locals_panel(value)

# P85: a value changed in place (`b.append(3)`, `xs[0] = 1`, in a call
# too) changes the rows of every shown frame that holds it in the same
# step: the step carries those frames' new snapshots, its own frame's as
# `locals`, the others' as `frameLocals`. The rule of P80: never a
# different value from the running program. Each value that can change is
# described once per step and compared with the text its rows show (with
# objects, a row showing an object reads its key, which doesn't change).
def _glpython_attach_changed_rows(entry):
  frame_id = entry["frameId"]
  if entry["locals"]:
    _glpython_rows_shown[frame_id] = entry["locals"]
  for other, snapshot in (entry.get("frameLocals") or {}).items():
    _glpython_rows_shown[int(other)] = snapshot
  frames = [(0, _glpython_module_scope)] if _glpython_module_scope is not None else []
  frames.extend((other, _glpython_frame_scopes[other]) for other in sorted(_glpython_frame_scopes) if other != 0)
  texts = {}
  saved = None
  for other, scope in frames:
    shown = _glpython_rows_shown.get(other)
    if not shown:
      continue
    changed = False
    for name, text in shown.items():
      value = scope.vars.get(name, _GLPYTHON_EMPTY)
      if value is _GLPYTHON_EMPTY:
        value = scope.free.get(name, _GLPYTHON_EMPTY)
      if isinstance(value, _GlpythonCell):
        if _glpython_pointers:
          continue
        value = value.value
      if value is _GLPYTHON_EMPTY or not _glpython_may_change(value) or (_glpython_pointers and _glpython_has_object(value)):
        continue
      current = texts.get(id(value))
      if current is None:
        if saved is None:
          # Describing a value notes its full value and tree; they are
          # kept only for the rows that changed.
          saved = [dict(pending) for pending in _glpython_pending_notes()]
        current = texts[id(value)] = _glpython_row_text(value)
      if current != text:
        changed = True
        break
    if not changed:
      continue
    snapshot = _glpython_snapshot_locals(scope)
    _glpython_rows_shown[other] = snapshot
    if other == frame_id:
      entry["locals"] = snapshot
    else:
      entry.setdefault("frameLocals", {})[str(other)] = snapshot
    saved = None
  if saved is not None:
    for pending, before in zip(_glpython_pending_notes(), saved):
      pending.clear()
      pending.update(before)

# Another frame's variables this step changed (P80: a global assigned in a
# function, an enclosing call's variable in an inner function), for that
# frame's box or the globals footer.
def _glpython_attach_frame_locals(entry):
  if not _glpython_dirty_frames:
    return
  changed = {}
  for frame_id, scope in _glpython_dirty_frames.items():
    if frame_id == entry["frameId"]:
      # The frame of the step itself (a call in one step that assigned a
      # global): its own snapshot, if the step has none.
      if not entry["locals"]:
        entry["locals"] = _glpython_snapshot_locals(scope)
    elif frame_id == 0 or frame_id in _glpython_frame_scopes:
      changed[str(frame_id)] = _glpython_snapshot_locals(scope)
  _glpython_dirty_frames.clear()
  if changed:
    entry["frameLocals"] = changed

def _glpython_record_call_pending(call_node, name, scope):
  if _glpython_muted:
    return
  # Recorded right before a user-defined function call actually enters -
  # once its own function value *and* every argument have already been
  # resolved/substituted (so the call site reads e.g. "fact(2)", not
  # "fact(n - 1)"), but before the callee's own frame box appears. Lets the
  # UI show that fully-substituted call highlighted as plain text first,
  # with an arrow from name's own row in whichever frame defines it
  # (lookupFrameId) into the call - representing "looking up the
  # function" - before the next step opens its frame (see
  # nextStepPendingCall in App.tsx, which still keys off the *following*
  # "call-enter" step and so naturally only kicks in one step later now).
  global _glpython_step_count
  if _glpython_step_count >= _GLPYTHON_MAX_STEPS:
    raise _GlpythonTraceLimit()
  line, end_line, col, end_col = _glpython_pos(call_node)
  if line is None:
    return
  # This interpreter's simplified scope chain (see _GlpythonScope above)
  # only ever has at most two levels for any given name: the current
  # function's own vars, or the module scope - so resolving which frame
  # "owns" name never needs a real walk, just this one check.
  lookup_frame_id = _glpython_frame_stack[-1] if (scope.kind == "function" and (name in scope.vars or name in scope.free)) else 0
  entry = {
    "step": _glpython_step_count,
    "path": _glpython_current_path,
    "func": "<module>",
    "line": line,
    "endLine": end_line if end_line is not None else line,
    "col": col if col is not None else 0,
    "endCol": end_col if end_col is not None else 0,
    "kind": "call-pending",
    "label": f"call {name}(...)",
    "nodeId": getattr(call_node, "_glpython_id", None),
    "valueText": None,
    "locals": {},
    "stdoutLen": _glpython_stdout_len,
    "graphicsLen": len(_glpython_graphics_commands) if _glpython_graphics_commands is not None else 0,
    "resetNodeIds": [],
    "annotateNodeId": None,
    "annotateText": None,
    "frameId": _glpython_frame_stack[-1],
    "parentFrameId": None,
    "funcDefNodeId": None,
    "funcDefPath": None,
    "paramAnnotations": [],
    "argSources": [],
    "closesFrameId": None,
    "lookupName": name,
    "lookupFrameId": lookup_frame_id,
  }
  _glpython_append_step(entry)
  _glpython_step_count += 1

def _glpython_record_call_enter(call_node, glpython_function, frame_id, parent_frame_id, extra_locals, param_annotations, arg_sources=None, short_form=None):
  global _glpython_step_count
  if _glpython_step_count >= _GLPYTHON_MAX_STEPS:
    raise _GlpythonTraceLimit()
  line, end_line, col, end_col = _glpython_pos(call_node)
  if line is None:
    return
  entry = {
    "step": _glpython_step_count,
    "path": _glpython_current_path,
    "func": glpython_function._glpython_name,
    "line": line,
    "endLine": end_line if end_line is not None else line,
    "col": col if col is not None else 0,
    "endCol": end_col if end_col is not None else 0,
    "kind": "call-enter",
    "label": f"def {glpython_function._glpython_name}(...)",
    "nodeId": getattr(call_node, "_glpython_id", None),
    "valueText": None,
    "locals": extra_locals or {},
    "stdoutLen": _glpython_stdout_len,
    "graphicsLen": len(_glpython_graphics_commands) if _glpython_graphics_commands is not None else 0,
    "resetNodeIds": [],
    "annotateNodeId": None,
    "annotateText": None,
    "frameId": frame_id,
    "parentFrameId": parent_frame_id,
    "funcDefNodeId": getattr(glpython_function.node, "_glpython_id", None),
    "funcDefPath": glpython_function.def_path,
    "paramAnnotations": param_annotations or [],
    # The name of each plain positionally-passed parameter this call binds.
    # Lets the UI draw an arrow from that parameter's bound value - shown
    # one step early right in the callee's own "def f(n=3):" header via
    # paramAnnotations above - into that parameter's own (one-step-early,
    # valueless) placeholder row in the callee's about-to-open locals panel.
    # See "argSources"/"nextStepPendingCall" on the frontend. Keyword args,
    # *args/**kwargs, and defaulted-but-omitted params are left out, same
    # simplification as paramAnnotations above only covering positional
    # params.
    "argSources": arg_sources or [],
    "closesFrameId": None,
    "lookupName": None,
    "lookupFrameId": None,
    # Set only when the function qualifies for the UI's "substitution" mode
    # (see _glpython_short_form): its return expression's node id, each
    # parameter name inside that expression with the value to show in its
    # place, and whether the call sits in an operator context, where the
    # replacing expression needs parentheses ("1 * (3 * 2)").
    "shortForm": short_form,
    # For the evaluation chain export: whether the call's value is used by an
    # operator (its replacement needs parentheses), and whether the function
    # has local variables or loops (its replacement gets a comment).
    "inOperator": getattr(call_node, "_glpython_in_operator", False),
    "hasLocals": getattr(glpython_function.node, "_glpython_has_locals", False),
    # Without the short form: why the call stays a box (see
    # _glpython_box_reason), for the UI's note at the box.
    "boxReason": None if short_form is not None else getattr(glpython_function.node, "_glpython_box_reason", None),
  }
  # The enclosing variables the function uses, each with the function it
  # belongs to (P80): their rows follow the call's own ones, «aus …».
  if glpython_function.cells:
    entry["enclosing"] = {name: cell.owner for name, cell in glpython_function.cells.items()}
  _glpython_append_step(entry)
  _glpython_step_count += 1

def _glpython_snapshot_locals(scope, limit=80):
  # Only the scope's *own* vars are captured - a frame's panel should show
  # exactly what that frame itself holds (e.g. a function's own locals, or
  # the module's own top-level names), not names inherited/visible via LEGB
  # name resolution from an enclosing scope. In particular this keeps a
  # function's own name showing up only in the frame where it was defined
  # (typically the module frame), not re-appearing in every call frame that
  # happens to be able to look it up.
  snapshot = {}
  count = 0
  # A call's enclosing variables (P80) follow its own, for the rows
  # «x 10  aus outer_function» (the call-enter step's `enclosing`).
  import itertools
  if _glpython_pointers:
    # With objects (P83): a variable kept in a cell shows the cell.
    for name, value in itertools.chain(scope.vars.items(), scope.free.items()):
      if count >= limit:
        break
      if not _glpython_visible_name(name):
        continue
      if isinstance(value, _GlpythonCell):
        if value.value is _GLPYTHON_EMPTY:
          continue
        snapshot[name] = _glpython_object_key(value.real)
      else:
        snapshot[name] = _glpython_pointer_text(value) if _glpython_has_object(value) else _glpython_describe_for_locals_panel(value)
      count += 1
    return snapshot
  for name, value in itertools.chain(scope.own_items(), scope.free_items()):
    if count >= limit:
      break
    if name.startswith("_glpython") or (name.startswith("__") and name.endswith("__")):
      continue
    snapshot[name] = _glpython_describe_for_locals_panel(value)
    count += 1
  return snapshot

_glpython_current_path = None
_glpython_current_func_stack = ["<module>"]

def _glpython_current_func():
  return _glpython_current_func_stack[-1]

# ---------------------------------------------------------------------------
# Fallback: what the visualizer doesn't step through (a comprehension, a
# class body, an import, ...) real Python runs, in one step (P81). It runs
# against the live variables, as the program would: at the module's level
# in the module's own dict, in a call inside a function made for it whose
# parameters are the call's variables, whose free variables are the call's
# cells (_GlpythonCell's real cells, so a lambda or generator it makes shares
# them) and whose `global`s are the call's. What it binds or deletes is
# written back. This is the designed extension point: moving a node type out
# of it just means adding a case to _EXPR_HANDLERS / _STMT_HANDLERS below.
# ---------------------------------------------------------------------------
_GLPYTHON_PART_PREFIX = "_glpython_outer.<locals>._glpython_part"

# A code object with the qualified names Python would give what it defines
# ("f.<locals>.K" for a class K defined in f, not the wrapper's).
# (A class body sets its __qualname__ from a constant.)
def _glpython_requalify(code, qualname):
  def rename(name):
    return qualname + name[len(_GLPYTHON_PART_PREFIX):] if name.startswith(_GLPYTHON_PART_PREFIX + ".") or name == _GLPYTHON_PART_PREFIX else name
  consts = tuple(_glpython_requalify(const, qualname) if isinstance(const, _glpython_types.CodeType) else rename(const) if isinstance(const, str) else const for const in code.co_consts)
  return code.replace(co_consts=consts, co_qualname=rename(code.co_qualname))

def _glpython_part_code(statements, value, cells, params, unbound, declared_globals, qualname):
  lines = ["def _glpython_outer():"]
  lines.append("  " + (" = ".join(cells) + " = None" if cells else "pass"))
  lines.append(f"  def _glpython_part({', '.join(params + ['*', '_glpython_out'])}):")
  if cells:
    lines.append(f"    nonlocal {', '.join(cells)}")
  if declared_globals:
    lines.append(f"    global {', '.join(declared_globals)}")
  if unbound:
    # Local to the call, not yet bound: reading one fails as in the call.
    lines.append("    if False:")
    lines.append("      " + " = ".join(unbound) + " = None")
  lines.append("    try:")
  lines.append("      pass")
  lines.append("    finally:")
  lines.append("      _glpython_out.update(locals())")
  lines.append("  return _glpython_part")
  module = ast.parse("\n".join(lines))
  attempt = module.body[0].body[-2].body[-1]
  attempt.body = list(statements) + ([ast.Return(value=value, lineno=value.lineno, col_offset=value.col_offset, end_lineno=value.end_lineno, end_col_offset=value.end_col_offset)] if value is not None else [])
  ast.fix_missing_locations(module)
  code = compile(module, "<glpython>", "exec")
  outer = next(const for const in code.co_consts if isinstance(const, _glpython_types.CodeType))
  part = next(const for const in outer.co_consts if isinstance(const, _glpython_types.CodeType))
  return _glpython_requalify(part, qualname)

# Runs `statements` and then evaluates `value` (an expression node, or None)
# by real Python in `scope`; returns the value. `extra` gives names only the
# part sees (the subject of a match); with `out`, the part's variables at its
# end go there too.
def _glpython_run_part(statements, scope, value=None, extra=None, out=None):
  if scope.kind != "function":
    namespace = scope.vars
    added = [name for name in (extra or {}) if name not in namespace]
    namespace.update(extra or {})
    try:
      if value is not None and not statements:
        return eval(compile(ast.fix_missing_locations(ast.Expression(body=value)), "<glpython>", "eval"), namespace)
      exec(compile(ast.fix_missing_locations(ast.Module(body=list(statements), type_ignores=[])), "<glpython>", "exec"), namespace)
      if value is not None:
        return eval(compile(ast.fix_missing_locations(ast.Expression(body=value)), "<glpython>", "eval"), namespace)
      return None
    finally:
      if out is not None:
        out.update(namespace)
      for name in added:
        namespace.pop(name, None)
  module_vars = scope.module_scope.vars
  cells = {}
  for name, held in scope.vars.items():
    if isinstance(held, _GlpythonCell):
      cells[name] = held
  for name, cell in scope.free.items():
    cells.setdefault(name, cell)
  declared_globals = sorted(scope.declared_globals)
  plain = sorted(name for name, held in scope.vars.items() if not isinstance(held, _GlpythonCell) and name not in scope.declared_globals)
  extra = dict(extra or {})
  params = plain + sorted(name for name in extra if name not in scope.vars)
  unbound = sorted(scope.local_names - set(params) - set(cells) - scope.declared_globals)
  cell_names = sorted(cells)
  key = (tuple(cell_names), tuple(params), tuple(unbound), tuple(declared_globals), scope.qualname, id(value))
  anchor = statements[0] if statements else value
  cache = anchor.__dict__.setdefault("_glpython_parts", {})
  code = cache.get(key)
  if code is None:
    code = cache[key] = _glpython_part_code(statements, value, cell_names, params, unbound, declared_globals, scope.qualname)
  function = _glpython_types.FunctionType(code, module_vars, code.co_name, None, tuple(cells[name].real for name in code.co_freevars))
  arguments = [extra[name] if name in extra else scope.vars[name] for name in params]
  before_cells = {name: cell.value for name, cell in cells.items()}
  before_globals = dict(module_vars)
  final = {}
  try:
    return function(*arguments, _glpython_out=final)
  finally:
    # What it bound or deleted of the call's own variables...
    for name in plain + unbound:
      if name in final:
        if scope.vars.get(name, _GLPYTHON_EMPTY) is not final[name]:
          scope.vars[name] = final[name]
      else:
        scope.vars.pop(name, None)
    if out is not None:
      out.update(final)
    # ... and which other frames' variables it changed, for their boxes.
    for name, cell in cells.items():
      if cell.value is not before_cells[name] and cell.owner_scope is not scope and cell.owner_frame_id in _glpython_frame_scopes:
        _glpython_dirty_frames[cell.owner_frame_id] = cell.owner_scope
    _glpython_note_global_changes(before_globals)

# A step that changed module variables from inside a call (a `global` in a
# part, a method of a class that assigns one) brings them to the globals.
def _glpython_note_global_changes(before):
  module_vars = _glpython_module_scope.vars
  if len(before) != len(module_vars) or any(before.get(name, _GLPYTHON_EMPTY) is not value for name, value in module_vars.items()):
    _glpython_dirty_frames[0] = _glpython_module_scope

def _glpython_fallback_eval(node, scope):
  return _glpython_run_part((), scope, node)

def _glpython_fallback_exec(node, scope):
  _glpython_run_part((node,), scope)

def _glpython_summary_for_node(node):
  return getattr(node, "_glpython_summary", type(node).__name__)

# ---------------------------------------------------------------------------
# Expression evaluation. Returns the Python value of the node, recording an
# "eval" step (with the substituted display text) for node types that have a
# meaningful standalone value worth showing collapsing in place.
# ---------------------------------------------------------------------------
def _glpython_node_source(node):
  return getattr(node, "_glpython_source", _glpython_summary_for_node(node))

def _glpython_eval(node, scope):
  try:
    handler = _EXPR_HANDLERS.get(type(node))
    if handler is None:
      value = _glpython_fallback_eval(node, scope)
      _glpython_record(node, "eval", _glpython_node_source(node), _glpython_safe_repr(value), _glpython_current_func())
    else:
      value = handler(node, scope)
    # P85: every object an expression gives is one from now on (a list
    # that only lives in its statement, "[i]" in "xs + [i]", too).
    if _glpython_pointers and not _glpython_muted and _glpython_object_kind(value) is not None:
      _glpython_object_key(value)
    return value
  except BaseException as error:
    # Remembers the innermost student node an exception was raised at,
    # while the frame/func stacks still describe that point (they're
    # unwound by the time _glpython_run_visual sees the exception). Kept
    # free of Python-level calls on purpose: a RecursionError lands here
    # right at the recursion limit, where any further call would raise
    # again. See _glpython_record_error.
    if "_glpython_site" not in error.__dict__ and not isinstance(error, _GLPYTHON_CONTROL_FLOW):
      error._glpython_site = (node, _glpython_current_path, _glpython_frame_stack[:], _glpython_current_func_stack[-1])
      if _glpython_pointers:
        error._glpython_site_scopes = _glpython_frame_scopes.copy()
    # In the body of a call evaluated in one step (P76): where it failed in
    # the innermost call, which __call__ takes for its frame.
    if _glpython_muted and "_glpython_inner_site" not in error.__dict__ and not isinstance(error, _GLPYTHON_CONTROL_FLOW):
      error._glpython_inner_site = (node, _glpython_current_path)
    raise

def _eval_constant(node, scope):
  return node.value

def _eval_name(node, scope):
  value = scope.get(node.id)
  # "dauer[1]" is one step to the element, as the course writes it: the
  # name isn't first replaced by the whole list (see _glpython_indexed).
  if getattr(node, "_glpython_indexed", False):
    return value
  # P88: a name of an instance stays as written ("f(k1)", "b = k1").
  if _glpython_pointers and _glpython_plain_label(value) is not None:
    return value
  value_text = None if _glpython_is_uninteresting_for_substitution(value) else _glpython_safe_repr(value)
  _glpython_record(node, "eval", node.id, value_text, _glpython_current_func())
  return value

def _eval_binop(node, scope):
  left = _glpython_eval(node.left, scope)
  right = _glpython_eval(node.right, scope)
  op_func = _GLPYTHON_BINOPS.get(type(node.op))
  value = op_func(left, right) if op_func else _glpython_fallback_eval(node, scope)
  symbol = _GLPYTHON_OP_SYMBOLS.get(type(node.op), "?")
  _glpython_record(node, "eval", f"{_glpython_safe_repr(left, 40)} {symbol} {_glpython_safe_repr(right, 40)}", _glpython_safe_repr(value), _glpython_current_func())
  return value

# A negative number ("-3", "-2.5") is a literal, as on paper: no step.
def _glpython_is_negative_number(node):
  return isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub) and isinstance(node.operand, ast.Constant) and type(node.operand.value) in (int, float, complex)

def _eval_unaryop(node, scope):
  operand = _glpython_eval(node.operand, scope)
  op_func = _GLPYTHON_UNARY_OPS.get(type(node.op))
  value = op_func(operand) if op_func else _glpython_fallback_eval(node, scope)
  if _glpython_is_negative_number(node):
    return value
  symbol = _GLPYTHON_OP_SYMBOLS.get(type(node.op), "?")
  text = f"{symbol}{_glpython_safe_repr(operand, 40)}"
  value_text = _glpython_safe_repr(value)
  # "-x" with x = 7 already reads "-7" once x is replaced: no step that
  # changes nothing (but "-x" with x = -7 reads "--7", which becomes 7).
  if isinstance(node.op, ast.USub) and isinstance(node.operand, ast.Name) and text == value_text:
    return value
  _glpython_record(node, "eval", text, value_text, _glpython_current_func())
  return value

def _eval_boolop(node, scope):
  symbol = _GLPYTHON_OP_SYMBOLS.get(type(node.op), "?")
  result = None
  evaluated_texts = []
  for index, value_node in enumerate(node.values):
    result = _glpython_eval(value_node, scope)
    evaluated_texts.append(_glpython_safe_repr(result, 40))
    if isinstance(node.op, ast.And) and not result:
      break
    if isinstance(node.op, ast.Or) and result:
      break
  _glpython_record(node, "eval", (" " + symbol + " ").join(evaluated_texts), _glpython_safe_repr(result), _glpython_current_func())
  return result

def _eval_compare(node, scope):
  left = _glpython_eval(node.left, scope)
  parts = [_glpython_safe_repr(left, 40)]
  result = True
  current = left
  for op, comparator_node in zip(node.ops, node.comparators):
    right = _glpython_eval(comparator_node, scope)
    op_func = _GLPYTHON_COMPARE_OPS.get(type(op))
    step_result = op_func(current, right) if op_func else _glpython_fallback_eval(node, scope)
    parts.append(_GLPYTHON_OP_SYMBOLS.get(type(op), "?"))
    parts.append(_glpython_safe_repr(right, 40))
    result = result and step_result
    current = right
    if not result:
      break
  _glpython_record(node, "eval", " ".join(parts), _glpython_safe_repr(result), _glpython_current_func())
  return result

def _eval_ifexp(node, scope):
  condition = _glpython_eval(node.test, scope)
  chosen = node.body if condition else node.orelse
  value = _glpython_eval(chosen, scope)
  _glpython_record(node, "eval", _glpython_node_source(node), _glpython_safe_repr(value), _glpython_current_func())
  return value

# A display ("[1, 2]", "(a, b)", "{x}", "{k: v}") has no step of its own:
# once its parts are values, it already reads as its value, as on paper - so
# a display of literals has no steps at all, and "[1 + 2, 3]" only the one of
# "1 + 2". Only where the value reads differently is there a step:
# unpacking ("[*a, 2]", "{**d}") and a set or dict whose duplicates go.
def _glpython_record_display(node, value, rewrites):
  if rewrites:
    _glpython_record(node, "eval", _glpython_node_source(node), _glpython_safe_repr(value), _glpython_current_func())
  return value

def _glpython_display_items(node, scope):
  values = []
  for item in node.elts:
    if isinstance(item, ast.Starred):
      values.extend(_glpython_eval(item, scope))
    else:
      values.append(_glpython_eval(item, scope))
  return values

def _glpython_has_starred(node):
  return any(isinstance(item, ast.Starred) for item in node.elts)

def _eval_list(node, scope):
  return _glpython_record_display(node, _glpython_display_items(node, scope), _glpython_has_starred(node))

def _eval_tuple(node, scope):
  return _glpython_record_display(node, tuple(_glpython_display_items(node, scope)), _glpython_has_starred(node))

def _eval_set(node, scope):
  values = _glpython_display_items(node, scope)
  result = set(values)
  return _glpython_record_display(node, result, _glpython_has_starred(node) or len(result) < len(values))

def _eval_dict(node, scope):
  result = {}
  entries = 0
  for key_node, value_node in zip(node.keys, node.values):
    if key_node is None:
      result.update(_glpython_eval(value_node, scope))
      entries = None
    else:
      key = _glpython_eval(key_node, scope)
      result[key] = _glpython_eval(value_node, scope)
      if entries is not None:
        entries += 1
  return _glpython_record_display(node, result, entries is None or len(result) < entries)

# P88: a chain of names, attributes and subscripts through an instance is
# one step to its value ("leute[0].wert" -> 5), and none where it ends in an
# instance ("b = leute[0]"); its step notes the element, entry or row read.
def _glpython_read_extra(target, index=None, attr=None):
  if not _glpython_pointers or _glpython_object_kind(target) is None:
    return None
  part = _glpython_part_of(target, index=index, attr=attr)
  return {"reads": [[_glpython_object_key(target), part]]} if part is not None else None

def _eval_attribute(node, scope):
  target = _glpython_eval(node.value, scope)
  value = getattr(target, node.attr)
  if _glpython_pointers and _glpython_plain_label(value) is not None:
    return value
  value_text = None if _glpython_is_uninteresting_for_substitution(value) else _glpython_safe_repr(value)
  extra = _glpython_read_extra(target, attr=node.attr) if value_text is not None else None
  _glpython_record(node, "eval", f"{_glpython_safe_repr(target, 30)}.{node.attr}", value_text, _glpython_current_func(), extra=extra)
  return value

def _eval_subscript(node, scope):
  target = _glpython_eval(node.value, scope)
  index = _glpython_eval(node.slice, scope)
  value = target[index]
  if _glpython_pointers and _glpython_plain_label(value) is not None:
    return value
  target_text = node.value.id if isinstance(node.value, ast.Name) else _glpython_safe_repr(target, 30)
  _glpython_record(node, "eval", f"{target_text}[{_glpython_safe_repr(index, 20)}]", _glpython_safe_repr(value), _glpython_current_func(), extra=_glpython_read_extra(target, index=index))
  return value

def _eval_slice(node, scope):
  lower = _glpython_eval(node.lower, scope) if node.lower else None
  upper = _glpython_eval(node.upper, scope) if node.upper else None
  step = _glpython_eval(node.step, scope) if node.step else None
  return slice(lower, upper, step)

def _eval_joinedstr(node, scope):
  parts = []
  for value_node in node.values:
    if isinstance(value_node, ast.Constant):
      parts.append(str(value_node.value))
    else:
      parts.append(str(_glpython_eval(value_node, scope)))
  value = "".join(parts)
  _glpython_record(node, "eval", _glpython_node_source(node), _glpython_safe_repr(value), _glpython_current_func())
  return value

# A replacement field ("{x!r:>10.2f}") as Python formats it (P81): its
# conversion, then format() with its spec, whose own fields come first.
_GLPYTHON_CONVERSIONS = {115: str, 114: repr, 97: ascii}

def _eval_formattedvalue(node, scope):
  value = _glpython_eval(node.value, scope)
  conversion = _GLPYTHON_CONVERSIONS.get(node.conversion)
  if conversion is not None:
    value = conversion(value)
  spec = ""
  if node.format_spec is not None:
    spec = "".join(str(part.value) if isinstance(part, ast.Constant) else _glpython_eval(part, scope) for part in node.format_spec.values)
  return format(value, spec)

def _eval_starred(node, scope):
  return _glpython_eval(node.value, scope)

# ---------------------------------------------------------------------------
# User-defined functions are represented by this small callable wrapper so
# calling them re-enters the interpreter (pushing a fresh scope) instead of
# falling back to real Python - this is what lets steps inside student
# functions show up in the trace with correct locals per call.
# ---------------------------------------------------------------------------
# A function with the same parameters as `node` (with the values of its
# defaults, annotations left out). Calling it with a call's arguments raises
# exactly the TypeError Python would for a wrong number or name of arguments,
# with Python's own message, before the call is traced.
def _glpython_argument_stub(node, qualname, defaults):
  arguments = ast.arguments(
    posonlyargs=[ast.arg(arg=a.arg) for a in node.args.posonlyargs],
    args=[ast.arg(arg=a.arg) for a in node.args.args],
    vararg=node.args.vararg and ast.arg(arg=node.args.vararg.arg),
    kwonlyargs=[ast.arg(arg=a.arg) for a in node.args.kwonlyargs],
    kw_defaults=[None if default is None else ast.Constant(value=None) for default in node.args.kw_defaults],
    kwarg=node.args.kwarg and ast.arg(arg=node.args.kwarg.arg),
    defaults=[ast.Constant(value=None) for _ in node.args.defaults],
  )
  # It returns the parameters as the call binds them (P81): defaults,
  # positional-only and keyword-only ones as Python does.
  stub_def = ast.FunctionDef(name="_glpython_stub", args=arguments, body=[ast.Return(value=ast.Call(func=ast.Name(id="locals", ctx=ast.Load()), args=[], keywords=[]))], decorator_list=[], returns=None, type_params=[])
  namespace = {}
  exec(compile(ast.fix_missing_locations(ast.Module(body=[stub_def], type_ignores=[])), "<glpython>", "exec"), namespace)
  stub = namespace["_glpython_stub"]
  stub.__defaults__ = defaults[0] or None
  stub.__kwdefaults__ = defaults[1] or None
  stub.__name__ = qualname.rsplit(".", 1)[-1]
  stub.__qualname__ = qualname
  return stub

# A box's header: each parameter's value at the call ("def f(n=3):").
def _glpython_param_annotations(def_node, call_vars):
  arguments = def_node.args
  positional_names = [a.arg for a in arguments.posonlyargs + arguments.args]
  defaults = arguments.defaults
  param_annotations = []
  default_nodes = dict(zip(positional_names[len(positional_names) - len(defaults):], defaults)) if defaults else {}
  for arg_node in arguments.posonlyargs + arguments.args:
    if arg_node.arg in call_vars:
      arg_id = getattr(arg_node, "_glpython_id", None)
      if arg_id is not None:
        # The parameter's own name is carried alongside its node id
        # and "=value" text so the UI can match this annotation back
        # to the matching entry in arg_sources by name (the two
        # lists aren't necessarily parallel/same-length, e.g. a
        # defaulted-but-omitted param has no arg_sources entry).
        annotation = [arg_id, "=" + _glpython_safe_repr(call_vars[arg_node.arg]), arg_node.arg]
        # A parameter with a default also carries the span of its
        # " = 0" after the name ([line, col, end line, end col],
        # annotation included in the name's node), which the box's
        # header leaves out: it shows "tiefe=3", not "tiefe=3=0".
        default_node = default_nodes.get(arg_node.arg)
        if default_node is not None:
          _, line, _, col = _glpython_pos(arg_node)
          _, end_line, _, end_col = _glpython_pos(default_node)
          annotation.append([line, col, end_line, end_col])
        # Which object the value is (P83).
        key = _glpython_object_key(call_vars[arg_node.arg]) if _glpython_pointers else None
        if key is not None:
          if len(annotation) == 3:
            annotation.append(None)
          annotation.append(key)
        param_annotations.append(annotation)
  return param_annotations

# One frame of a call evaluated in one step that failed (P76), as a box
# shows it at the moment of the error: the function, its parameters' values
# at the call, its variables and where it failed (the call of the next frame,
# or in the innermost one the failing node). Recorded while the error
# unwinds, so the values are those of that moment. Free of anything that
# could fail again: a RecursionError lands here near the limit.
def _glpython_one_step_frame(function, scope, entry_vars, site, state):
  global _glpython_muted
  node, path = site
  line, end_line, col, end_col = _glpython_pos(node)
  muted = _glpython_muted
  # Unmuted while the values are described, so their full texts and trees
  # are noted for the error step.
  _glpython_muted = 0
  try:
    locals_ = _glpython_snapshot_locals(scope)
    params = _glpython_param_annotations(function.node, entry_vars)
  except BaseException:
    locals_, params = {}, []
  finally:
    _glpython_muted = muted
  return {
    "func": function._glpython_name,
    "funcDefNodeId": getattr(function.node, "_glpython_id", None),
    "funcDefPath": function.def_path,
    "paramAnnotations": params,
    "locals": locals_,
    "enclosing": {name: cell.owner for name, cell in function.cells.items()},
    "substitutions": [[node_id, text] for node_id, text in state[0].items()] if state else [],
    "annotations": [[node_id, text] for node_id, text in state[1].items()] if state else [],
    "path": path,
    "nodeId": getattr(node, "_glpython_id", None),
    "line": line,
    "endLine": end_line if end_line is not None else line,
    "col": col if col is not None else 0,
    "endCol": end_col if end_col is not None else 0,
  }

# Evaluates in one step (P81): what the visualizer runs at a "def" (its
# defaults and decorators) records nothing, as a function evaluated in one
# step doesn't; a call in it opens no box. An error in a call made there is
# the `site`'s (the decorator's line).
def _glpython_in_one_step(evaluate, site=None):
  global _glpython_muted
  _glpython_muted += 1
  try:
    return evaluate()
  except BaseException as error:
    if not isinstance(error, _GLPYTHON_CONTROL_FLOW):
      error.__dict__.pop("_glpython_inner_site", None)
      error.__dict__.pop("_glpython_inner_frames", None)
      if site is not None:
        error._glpython_site = (site, _glpython_current_path, _glpython_frame_stack[:], _glpython_current_func_stack[-1])
    raise
  finally:
    _glpython_muted -= 1

# A function's defaults, evaluated where its "def" (or lambda) runs.
def _glpython_eval_defaults(arguments, scope):
  def evaluate():
    positional = tuple(_glpython_eval(default, scope) for default in arguments.defaults)
    keyword = {arg.arg: _glpython_eval(default, scope) for arg, default in zip(arguments.kwonlyargs, arguments.kw_defaults) if default is not None}
    return positional, keyword
  if not arguments.defaults and not any(default is not None for default in arguments.kw_defaults):
    return (), {}
  return _glpython_in_one_step(evaluate)

# Whether a "def" makes a generator function: a yield in its own body.
def _glpython_is_generator(node):
  stack = list(node.body)
  while stack:
    child = stack.pop()
    if isinstance(child, (ast.Yield, ast.YieldFrom)):
      return True
    if isinstance(child, _GLPYTHON_SCOPE_NODES + (ast.ClassDef,)):
      continue
    stack.extend(ast.iter_child_nodes(child))
  return False

class _GlpythonFunction:
  # What the visualizer keeps in slots, out of the function's __dict__,
  # which functools.wraps copies to its wrapper (P81). Its __name__ and
  # __qualname__ are the program's (a decorator may set them); the box
  # names the "def" it runs.
  __slots__ = ("node", "closure_scope", "defaults", "_glpython_scope_info", "cells", "_glpython_name", "_glpython_qualname", "_glpython_stub", "def_path", "__dict__")

  def __init__(self, node, closure_scope, name=None, cells=None, info=None, defaults=None):
    self.node = node
    self.closure_scope = closure_scope
    # Its defaults' values, taken when the "def" ran, as in Python (P81):
    # (positional ones, {keyword-only name: value}).
    self.defaults = defaults if defaults is not None else _glpython_eval_defaults(node.args, closure_scope)
    # Its closure (P80): the cells of the enclosing calls' variables it uses.
    self._glpython_scope_info = info or _glpython_scope_info(node)
    self.cells = cells if cells is not None else {free: closure_scope.cell_for(free) for free in self._glpython_scope_info.free_names}
    self._glpython_name = self.__name__ = name or node.name
    # As Python names it in its messages: "outer.<locals>.inner" for a
    # function defined inside another one.
    outer = _glpython_current_func_stack[-1] if _glpython_current_func_stack else "<module>"
    self._glpython_qualname = self.__qualname__ = self.__name__ if outer == "<module>" else f"{outer}.<locals>.{self.__name__}"
    self._glpython_stub = None
    # The file this "def" itself lives in, so a call-enter step recorded at
    # the *call site* (possibly in a different file, e.g. calling into an
    # imported module) can still tell the UI where to find the function's
    # own source for its box content.
    self.def_path = _glpython_current_path

  # As Python shows a function: "<function quadrat at 0x...>".
  def __repr__(self):
    return f"<function {self.__qualname__} at {hex(id(self))}>"

  def __call__(self, *args, **kwargs):
    global _glpython_call_depth, _glpython_frame_id_counter, _glpython_pending_call_node, _glpython_last_call_frame_id, _glpython_last_call_return, _glpython_current_path, _glpython_muted, _glpython_last_one_step
    # Consumed immediately, before anything else can overwrite it - see the
    # comment on _glpython_pending_call_node above.
    call_node = _glpython_pending_call_node
    _glpython_pending_call_node = None
    # Evaluated in one step (P75), or called from one: no box of its own.
    one_step = getattr(self.node, "_glpython_one_step", False) and not _glpython_muted
    if one_step or _glpython_muted:
      call_node = None
    _glpython_call_depth += 1
    if _glpython_call_depth > _GLPYTHON_MAX_CALL_DEPTH:
      _glpython_call_depth -= 1
      raise RecursionError("maximum interpreted recursion depth exceeded")
    try:
      if self._glpython_stub is None:
        self._glpython_stub = _glpython_argument_stub(self.node, self._glpython_qualname, self.defaults)
      call_vars = self._glpython_stub(*args, **kwargs)
    except TypeError:
      _glpython_call_depth -= 1
      raise
    frame_id = None
    return_info = None
    try:
      arguments = self.node.args
      positional_names = [a.arg for a in arguments.posonlyargs + arguments.args]
      # A call in one step, or inside one, keeps its parameters' values at
      # the call for the frames of an error (_glpython_one_step_frame).
      entry_vars = dict(call_vars) if (one_step or _glpython_muted) else None
      stdout_start = _glpython_stdout_len
      scope = _glpython_make_function_scope(dict(call_vars), self._glpython_scope_info, self.cells, self._glpython_name, self._glpython_qualname)
      _glpython_current_func_stack.append(self._glpython_name)
      if call_node is not None:
        _glpython_frame_id_counter += 1
        frame_id = _glpython_frame_id_counter
        _glpython_frame_scopes[frame_id] = scope
        for cell in scope.vars.values():
          if isinstance(cell, _GlpythonCell) and cell.owner_scope is scope:
            cell.owner_frame_id = frame_id
        parent_frame_id = _glpython_frame_stack[-1]
        _glpython_frame_stack.append(frame_id)
        param_annotations = _glpython_param_annotations(self.node, call_vars)
        # The names of the plain positionally-passed parameters this call
        # actually supplies a value for - lets the UI know which parameters
        # to show as one-step-early placeholder rows (and which to draw a
        # connector arrow for, from that parameter's own "=value" annotation
        # in param_annotations above). Starred ("*xs") arguments and
        # anything passed by keyword aren't included, same simplification
        # as elsewhere in this file.
        arg_sources = []
        call_args = getattr(call_node, "args", None) or []
        for index, name in enumerate(positional_names):
          if index >= len(call_args) or isinstance(call_args[index], ast.Starred):
            continue
          arg_sources.append(name)
        short_form = getattr(self.node, "_glpython_short_form", None)
        if short_form is not None:
          value_node, param_names = short_form
          short_form = {
            "returnNodeId": value_node._glpython_id,
            "paramValues": [[node_id, _glpython_safe_repr(call_vars[name]), *([key] if _glpython_pointers and (key := _glpython_object_key(call_vars[name])) else [])] for node_id, name in param_names if name in call_vars],
            "parens": getattr(call_node, "_glpython_in_operator", False),
          }
        _glpython_record_call_enter(call_node, self, frame_id, parent_frame_id, _glpython_snapshot_locals(scope), param_annotations, arg_sources, short_form)
      # The body's steps belong to the file the "def" lives in, which isn't
      # the caller's file when e.g. a traced REPL input calls a function
      # from main.py (the call-enter step above stays at the call site).
      caller_path = _glpython_current_path
      _glpython_current_path = self.def_path
      if one_step:
        _glpython_muted += 1
      state = None
      if _glpython_muted:
        state = ({}, {})
        _glpython_muted_states.append(state)
      try:
        _glpython_exec_stmts(self.node.body, scope)
        return None
      except _GlpythonReturn as ret:
        return_info = ret.info
        return ret.value
      except BaseException as error:
        # An error in a function evaluated in one step is the call's, as a
        # library function's is: the call site tags it (_glpython_eval). Its
        # frames, from this call down to where it failed, go with the error
        # (innermost first while it unwinds), for the call's step (P76).
        if _glpython_muted and not isinstance(error, _GLPYTHON_CONTROL_FLOW):
          try:
            site = error.__dict__.pop("_glpython_inner_site", None)
            frames = error.__dict__.setdefault("_glpython_inner_frames", [])
            if site is not None:
              frames.append(_glpython_one_step_frame(self, scope, entry_vars, site, state))
              error.__dict__.setdefault("_glpython_inner_scopes", []).append(scope)
            if one_step:
              error.__dict__.pop("_glpython_site", None)
              del error.__dict__["_glpython_inner_frames"]
              error._glpython_one_step = {"frames": frames[::-1], "output": [stdout_start, _glpython_stdout_len], "scopes": error.__dict__.pop("_glpython_inner_scopes", [])}
          except BaseException:
            pass
        raise
      finally:
        if state is not None:
          _glpython_muted_states.pop()
        if one_step:
          _glpython_muted -= 1
          _glpython_last_one_step = stdout_start
        _glpython_current_path = caller_path
        _glpython_current_func_stack.pop()
        if call_node is not None:
          _glpython_frame_stack.pop()
          _glpython_frame_scopes.pop(frame_id, None)
    finally:
      _glpython_last_call_frame_id = frame_id
      _glpython_last_call_return = return_info
      _glpython_call_depth -= 1

# The files of the traced project: their functions are the learner's own
# (set by _glpython_trace_program). "<glpython>" is code of theirs the
# visualizer compiled itself (a class body's methods), "<repl>" an earlier
# REPL input's.
_glpython_own_files = set()

# Whether a callee is a function of the learner's own (a "def" or lambda of
# the program, of one of its files or of a loaded library, also a method of
# their class), not a built-in, a method of a built-in type or a function of
# a module glpython or Python brings along (gturtle, random, ...).
def _glpython_is_own_function(func):
  if isinstance(func, _GlpythonFunction):
    return True
  code = getattr(getattr(func, "__func__", func), "__code__", None)
  return code is not None and code.co_filename in _glpython_own_files

def _eval_call(node, scope, suppress_none_result=False):
  global _glpython_pending_call_node, _glpython_last_call_frame_id, _glpython_last_one_step
  func_ids = getattr(node, "_glpython_func_ids", None) or []
  _glpython_suppress_substitution_ids.update(func_ids)
  try:
    func = _glpython_eval(node.func, scope)
  finally:
    _glpython_suppress_substitution_ids.difference_update(func_ids)
  args = []
  for arg_node in node.args:
    if isinstance(arg_node, ast.Starred):
      args.extend(_glpython_eval(arg_node, scope))
    else:
      args.append(_glpython_eval(arg_node, scope))
  kwargs = {}
  for kw in node.keywords:
    if kw.arg is None:
      kwargs.update(_glpython_eval(kw.value, scope))
    else:
      kwargs[kw.arg] = _glpython_eval(kw.value, scope)
  # Only recorded for a plain "name(...)" call into a user-defined function
  # (the only case that goes on to open a callee frame box, and the only
  # case where "which row does this name live in" is answerable at all -
  # an arbitrary callable expression like "funcs[0]()" has no single
  # locals-panel row to point an arrow at).
  if isinstance(func, _GlpythonFunction) and isinstance(node.func, ast.Name) and not getattr(func.node, "_glpython_one_step", False):
    _glpython_record_call_pending(node, node.func.id, scope)
  # P88: an append or extend writes after the list's last element.
  if _glpython_pointers and isinstance(getattr(func, "__self__", None), list) and getattr(func, "__name__", None) in ("append", "extend"):
    _glpython_note_write_part(func.__self__, "end")
  # P88: super() without arguments in a stepped method, as Python's.
  if _glpython_pointers and func is super and not args and not kwargs and _glpython_method_stack:
    owner, instance = _glpython_method_stack[-1]
    return super(owner, instance)
  # P88: a stepped method, or a class whose __init__ is stepped: its box.
  method = _glpython_traced_method(func) if _glpython_pointers else None
  init = _glpython_traced_init(func) if _glpython_pointers and method is None else None
  if init is not None and isinstance(node.func, ast.Name) and not getattr(init[0].node, "_glpython_one_step", False):
    _glpython_record_call_pending(node, node.func.id, scope)
  _glpython_pending_call_node = node
  _glpython_last_call_frame_id = None
  _glpython_last_one_step = None
  if method is not None or init is not None:
    traced, owner, instance = method if method is not None else (init[0], init[1], func.__new__(func))
    _glpython_method_stack.append((owner, instance))
    try:
      result = traced(instance, *args, **kwargs)
    finally:
      _glpython_method_stack.pop()
    if init is not None and result is not None:
      raise TypeError(f"__init__() should return None, not '{type(result).__name__}'")
    value = result if method is not None else instance
    if method is not None:
      func = traced
  else:
    value = func(*args, **kwargs)
  closes_frame_id = _glpython_last_call_frame_id
  one_step_output = _glpython_last_one_step
  _glpython_last_one_step = None
  _glpython_pending_call_node = None
  callee_name = getattr(func, "__name__", _glpython_node_source(node.func))
  # A bare "f(...)" statement whose result nobody uses keeps its call text
  # once it finishes when the callee is a built-in or a method of a built-in
  # type (print(...), xs.append(x)): the word "None" would only be noise
  # there. A call of the learner's own function shows its "None", even as a
  # statement - it's what a function without a matching "return" gives, and
  # what a doctest example or a REPL input compares or shows. Calls whose
  # value is used (an assignment, part of a bigger expression, etc.) always
  # show it.
  value_text = None if (suppress_none_result and value is None and not _glpython_is_own_function(func)) else _glpython_safe_repr(value)
  return_info = _glpython_last_call_return if closes_frame_id is not None else None
  # A call evaluated in one step that printed (P76): what it printed, from
  # where to where in the output, for its step.
  if one_step_output is not None and one_step_output < _glpython_stdout_len:
    return_info = {**(return_info or {}), "oneStep": {"output": [one_step_output, _glpython_stdout_len]}}
  # P88: a class of the program called by its name reads its row first, as
  # a function's call does (the UI's arrow from the row "K").
  if _glpython_pointers and isinstance(func, type) and isinstance(node.func, ast.Name) and _glpython_is_own_class(func) and closes_frame_id is None:
    name = node.func.id
    return_info = {**(return_info or {}), "lookupName": name, "lookupFrameId": _glpython_frame_stack[-1] if (scope.kind == "function" and (name in scope.vars or name in scope.free)) else 0}
  _glpython_record(node, "eval", f"{callee_name}(...)", value_text, _glpython_current_func(), closes_frame_id=closes_frame_id, extra=return_info)
  return value

def _eval_lambda(node, scope):
  info = _glpython_scope_info(node)
  return _GlpythonFunction(ast.FunctionDef(name="<lambda>", args=node.args, body=[ast.copy_location(ast.Return(value=node.body), node.body)], decorator_list=[], returns=None, type_comment=None, lineno=node.lineno, col_offset=node.col_offset, end_lineno=node.end_lineno, end_col_offset=node.end_col_offset), scope, info=info, defaults=_glpython_eval_defaults(node.args, scope))

# "n := len(xs)" (P81): its value, assigned where the name lives (the
# call's variable, a global or a cell); the step shows the value in its
# place and the variable.
def _eval_namedexpr(node, scope):
  value = _glpython_eval(node.value, scope)
  scope.set(node.target.id, value)
  _glpython_record(node, "eval", f"{node.target.id} := {_glpython_safe_repr(value, 40)}", _glpython_safe_repr(value), _glpython_current_func(), _glpython_snapshot_locals(scope))
  return value

_EXPR_HANDLERS = {
  ast.NamedExpr: _eval_namedexpr,
  ast.Constant: _eval_constant,
  ast.Name: _eval_name,
  ast.BinOp: _eval_binop,
  ast.UnaryOp: _eval_unaryop,
  ast.BoolOp: _eval_boolop,
  ast.Compare: _eval_compare,
  ast.IfExp: _eval_ifexp,
  ast.List: _eval_list,
  ast.Tuple: _eval_tuple,
  ast.Set: _eval_set,
  ast.Dict: _eval_dict,
  ast.Attribute: _eval_attribute,
  ast.Subscript: _eval_subscript,
  ast.Slice: _eval_slice,
  ast.JoinedStr: _eval_joinedstr,
  ast.FormattedValue: _eval_formattedvalue,
  ast.Starred: _eval_starred,
  ast.Call: _eval_call,
  ast.Lambda: _eval_lambda,
}

# ---------------------------------------------------------------------------
# Statement execution. _glpython_exec_stmts runs a list of statements in
# order (used for module bodies, function bodies, and - importantly - loop
# bodies, which are simply re-run in full for every iteration so the UI
# naturally "resets" the block's steps each time around).
# ---------------------------------------------------------------------------
def _glpython_assign_target(target, value, scope):
  if isinstance(target, ast.Name):
    scope.set(target.id, value)
  elif isinstance(target, (ast.Tuple, ast.List)):
    values = list(value)
    star_index = next((i for i, element in enumerate(target.elts) if isinstance(element, ast.Starred)), None)
    if star_index is None:
      for element, item in zip(target.elts, values):
        _glpython_assign_target(element, item, scope)
    else:
      before = target.elts[:star_index]
      after = target.elts[star_index + 1:]
      for element, item in zip(before, values[:len(before)]):
        _glpython_assign_target(element, item, scope)
      tail_count = len(after)
      _glpython_assign_target(target.elts[star_index].value, values[len(before): len(values) - tail_count], scope)
      for element, item in zip(after, values[len(values) - tail_count:]):
        _glpython_assign_target(element, item, scope)
  elif isinstance(target, ast.Attribute):
    obj = _glpython_target_eval(target.value, scope)
    _glpython_note_write_part(obj, _glpython_part_of(obj, attr=target.attr, adding=True))
    setattr(obj, target.attr, value)
  elif isinstance(target, ast.Subscript):
    obj = _glpython_target_eval(target.value, scope)
    index = _glpython_target_eval(target.slice, scope)
    _glpython_note_write_part(obj, _glpython_part_of(obj, index=index, adding=True))
    obj[index] = value
  else:
    raise NotImplementedError(f"unsupported assignment target: {type(target).__name__}")

# P88: an assignment's target stays as written, with objects: what it
# names is evaluated without steps.
def _glpython_target_eval(node, scope):
  if _glpython_pointers and not _glpython_muted:
    return _glpython_in_one_step(lambda: _glpython_eval(node, scope))
  return _glpython_eval(node, scope)

def _exec_assign(node, scope):
  value = _glpython_eval(node.value, scope)
  for target in node.targets:
    _glpython_assign_target(target, value, scope)
  names = ", ".join(_glpython_node_source(target) for target in node.targets)
  _glpython_record(node, "exec", f"{names} = {_glpython_safe_repr(value)}", None, _glpython_current_func(), _glpython_snapshot_locals(scope))

def _exec_augassign(node, scope):
  target = node.target
  if _glpython_pointers and isinstance(target, (ast.Attribute, ast.Subscript)):
    # P88: the target stays as written; the old value is read once, where
    # it is (a row, an element, an entry), and the new one goes there.
    obj = _glpython_target_eval(target.value, scope)
    index = _glpython_target_eval(target.slice, scope) if isinstance(target, ast.Subscript) else None
    current = getattr(obj, target.attr) if isinstance(target, ast.Attribute) else obj[index]
    if not _glpython_muted and _glpython_object_kind(obj) is not None:
      _glpython_pending_write_reads.append((obj, _glpython_part_of(obj, index=index, attr=getattr(target, "attr", None))))
    right = _glpython_eval(node.value, scope)
    op_func = _GLPYTHON_INPLACE_OPS.get(type(node.op))
    new_value = op_func(current, right)
    if isinstance(current, list) and new_value is current:
      _glpython_note_write_part(current, "end")
    if isinstance(target, ast.Attribute):
      _glpython_note_write_part(obj, _glpython_part_of(obj, attr=target.attr, adding=True))
      setattr(obj, target.attr, new_value)
    else:
      _glpython_note_write_part(obj, _glpython_part_of(obj, index=index, adding=True))
      obj[index] = new_value
    symbol = _GLPYTHON_OP_SYMBOLS.get(type(node.op), "?")
    _glpython_record(node, "exec", f"{_glpython_node_source(target)} {symbol}= {_glpython_safe_repr(right)}", _glpython_safe_repr(new_value), _glpython_current_func(), _glpython_snapshot_locals(scope))
    return
  current = _glpython_eval(node.target, scope) if not isinstance(node.target, ast.Name) else scope.get(node.target.id)
  right = _glpython_eval(node.value, scope)
  op_func = _GLPYTHON_INPLACE_OPS.get(type(node.op))
  new_value = op_func(current, right) if op_func else _glpython_fallback_eval(ast.BinOp(left=ast.Constant(value=current), op=node.op, right=ast.Constant(value=right), lineno=node.lineno, col_offset=node.col_offset, end_lineno=node.end_lineno, end_col_offset=node.end_col_offset), scope)
  if isinstance(current, list) and new_value is current:
    _glpython_note_write_part(current, "end")
  _glpython_assign_target(node.target, new_value, scope)
  symbol = _GLPYTHON_OP_SYMBOLS.get(type(node.op), "?")
  _glpython_record(node, "exec", f"{_glpython_node_source(node.target)} {symbol}= {_glpython_safe_repr(right)}", _glpython_safe_repr(new_value), _glpython_current_func(), _glpython_snapshot_locals(scope))

def _exec_annassign(node, scope):
  if node.value is not None:
    value = _glpython_eval(node.value, scope)
    _glpython_assign_target(node.target, value, scope)
    _glpython_record(node, "exec", f"{_glpython_node_source(node.target)} = {_glpython_safe_repr(value)}", None, _glpython_current_func(), _glpython_snapshot_locals(scope))

def _exec_expr(node, scope):
  # A bare expression statement's value is discarded by Python itself, so
  # if it's a plain call ("f(...)" on its own line), tell _eval_call it may
  # keep the call text instead of showing "None" - see the comment there.
  if isinstance(node.value, ast.Call):
    return _eval_call(node.value, scope, suppress_none_result=True)
  return _glpython_eval(node.value, scope)

def _exec_pass(node, scope):
  pass

# Every name read in an expression, not looking into lambdas or comprehensions
# (their names belong to their own scope).
def _glpython_names_read(expr):
  if isinstance(expr, ast.Name):
    if isinstance(expr.ctx, ast.Load):
      yield expr
    return
  if isinstance(expr, (ast.Lambda, ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp)):
    return
  for child in ast.iter_child_nodes(expr):
    yield from _glpython_names_read(child)

# An expression's source with every name in it that currently has a plain
# value (not a function, class or module) replaced by that value's repr -
# except an indexed one, which "dauer[1]" keeps (see _glpython_indexed).
def _glpython_source_with_values(expr, scope):
  source = getattr(expr, "_glpython_source", None)
  if source is None or getattr(expr, "lineno", None) is None:
    return None
  lines = source.split("\n")
  replacements = []
  for name in _glpython_names_read(expr):
    try:
      value = scope.get(name.id)
    except NameError:
      continue
    if _glpython_is_uninteresting_for_substitution(value) or name.end_lineno != name.lineno or getattr(name, "_glpython_indexed", False):
      continue
    # Columns are UTF-8 byte offsets; the first line of the source starts at
    # the expression's own column, later lines at column 0.
    row = name.lineno - expr.lineno
    shift = expr.col_offset if row == 0 else 0
    if not 0 <= row < len(lines):
      continue
    start = len(_glpython_text_before(lines[row], name.col_offset - shift))
    end = len(_glpython_text_before(lines[row], name.end_col_offset - shift))
    replacements.append((row, start, end, _glpython_safe_repr(value)))
  text_lines = list(lines)
  for row, start, end, value_text in sorted(replacements, reverse=True):
    text_lines[row] = text_lines[row][:start] + value_text + text_lines[row][end:]
  return " ".join(line.strip() for line in text_lines)

def _exec_if(node, scope):
  # The condition with its names already replaced by their values ("2 == 0"),
  # taken before it runs - for the evaluation chain's reason comment.
  condition_text = _glpython_source_with_values(node.test, scope)
  condition = _glpython_eval(node.test, scope)
  _glpython_record(node, "branch", f"if {_glpython_node_source(node.test)}", "true" if condition else "false", _glpython_current_func(), extra={"conditionText": condition_text})
  branch = node.body if condition else node.orelse
  _glpython_exec_stmts(branch, scope)

def _exec_while(node, scope):
  body_ids = getattr(node, "_glpython_body_ids", None) or []
  test_ids = getattr(node, "_glpython_test_ids", None) or []
  reset_ids = body_ids + test_ids
  while True:
    # Reset the condition (and body) back to their un-substituted source
    # right before re-evaluating the condition, so "while x >= 0:" visibly
    # reverts from the previous iteration's "while True:" before collapsing
    # to its new result, the same way the body resets before re-running.
    _glpython_record(node.test, "loop-iter", f"while {_glpython_node_source(node.test)}", None, _glpython_current_func(), reset_node_ids=reset_ids)
    condition = _glpython_eval(node.test, scope)
    _glpython_record(node, "branch", f"while {_glpython_node_source(node.test)}", "true" if condition else "false", _glpython_current_func())
    if not condition:
      break
    try:
      _glpython_exec_stmts(node.body, scope)
    except _GlpythonBreak:
      break
    except _GlpythonContinue:
      continue
  if node.orelse:
    _glpython_exec_stmts(node.orelse, scope)

def _exec_for(node, scope):
  iter_ids = getattr(node, "_glpython_iter_ids", None) or []
  _glpython_suppress_substitution_ids.update(iter_ids)
  try:
    iterable = _glpython_eval(node.iter, scope)
  finally:
    _glpython_suppress_substitution_ids.difference_update(iter_ids)
  body_ids = getattr(node, "_glpython_body_ids", None)
  # Only a plain "for x in ...:" target gets the inline "=value" annotation;
  # tuple/list unpacking targets (e.g. "for k, v in ...") are left alone for
  # now rather than guessing which name to annotate.
  target_id = node.target._glpython_id if isinstance(node.target, ast.Name) else None
  finished_normally = True
  for item in iterable:
    _glpython_assign_target(node.target, item, scope)
    _glpython_record(node, "loop-iter", f"for {_glpython_node_source(node.target)} in {_glpython_node_source(node.iter)}", None, _glpython_current_func(), _glpython_snapshot_locals(scope), reset_node_ids=body_ids, annotate_node_id=target_id, annotate_text=f"={_glpython_safe_repr(item)}")
    try:
      _glpython_exec_stmts(node.body, scope)
    except _GlpythonBreak:
      finished_normally = False
      break
    except _GlpythonContinue:
      continue
  if node.orelse and finished_normally:
    _glpython_exec_stmts(node.orelse, scope)

def _exec_break(node, scope):
  raise _GlpythonBreak()

def _exec_continue(node, scope):
  raise _GlpythonContinue()

def _glpython_return_names(node, scope):
  if node.value is None:
    return []
  known = dict(scope.free_items()) if scope.kind == "function" else {}
  known.update(scope.own_items() if scope.kind == "function" else scope.vars.items())
  return [[child._glpython_id, _glpython_safe_repr(known[child.id])] for child in _glpython_names_read(node.value) if child.id in known]

def _exec_return(node, scope):
  # Which return ran, and the values of the call's own variables (parameters
  # and locals) read in its expression, taken before it's evaluated: the
  # evaluation chain export replaces a boxed call by exactly this expression
  # with those names already filled in.
  info = {
    "returnNodeId": getattr(node.value, "_glpython_id", None) if node.value is not None else None,
    "returnNames": _glpython_return_names(node, scope),
  }
  value = _glpython_eval(node.value, scope) if node.value is not None else None
  # If node.value just got its own "eval" step on this very line (e.g.
  # "return result" substituting "result" -> "'even'"), the box already
  # shows the returned value - recording a second step for the "return"
  # keyword itself would be a no-op click (same line, same text). Only a
  # bare "return" or a value whose evaluation didn't produce a step of its
  # own (e.g. a literal constant) still needs its own record here.
  value_node_id = getattr(node.value, "_glpython_id", None) if node.value is not None else None
  last = _glpython_trace_log[-1] if _glpython_trace_log else None
  already_visible = (
    last is not None
    and value_node_id is not None
    and last["nodeId"] == value_node_id
    and last["line"] == node.lineno
  )
  if not already_visible:
    _glpython_record(node, "exec", "return", _glpython_safe_repr(value), _glpython_current_func())
  raise _GlpythonReturn(value, info)

def _exec_functiondef(node, scope):
  if _glpython_is_generator(node):
    # A generator function real Python runs (P81), in one step at its
    # calls like a function evaluated in one step: it defines it here,
    # with its decorators, sharing the call's cells.
    _glpython_fallback_exec(node, scope)
  else:
    # As Python: the decorators' expressions, then the defaults, then the
    # function, which the decorators get from the innermost out (P81).
    decorators = [_glpython_in_one_step(lambda decorator=decorator: _glpython_eval(decorator, scope)) for decorator in node.decorator_list]
    function = _GlpythonFunction(node, scope, defaults=_glpython_eval_defaults(node.args, scope))
    for decorator_node, decorator in reversed(list(zip(node.decorator_list, decorators))):
      function = _glpython_in_one_step(lambda decorator=decorator, function=function: decorator(function), decorator_node)
    scope.set(node.name, function)
  # Attach a locals snapshot so the defining frame's vars panel picks up the
  # newly-bound function name right away, instead of waiting for some later,
  # unrelated statement in that same frame to happen to snapshot locals.
  _glpython_record(node, "exec", f"def {node.name}(...)", None, _glpython_current_func(), _glpython_snapshot_locals(scope))

def _exec_classdef(node, scope):
  # Classes fall back to the real compiler for their whole body: this keeps
  # inheritance/metaclasses/descriptors correct without hand-writing them,
  # at the cost of the class body replaying as a single opaque step. A
  # dedicated handler (interpreting the body statement-by-statement into a
  # constructed type()) is a natural future extension here.
  _glpython_fallback_exec(node, scope)
  # Where it is defined, for the box its instances open (P87).
  if _glpython_pointers:
    try:
      cls = scope.get(node.name)
    except Exception:
      cls = None
    if isinstance(cls, type):
      _glpython_class_defs[id(cls)] = (cls, [_glpython_current_path, node._glpython_id])
      if scope.kind == "module":
        _glpython_register_methods(node, cls, scope)
  _glpython_record(node, "exec", f"class {node.name}", None, _glpython_current_func(), _glpython_snapshot_locals(scope))

# P88: the methods of a class defined at a module's top level that the
# visualizer steps through - a plain "def" in the class body (no decorator,
# no generator), unless a method needs Python's name mangling ("__x"). The
# class body ran in real Python; each method gets a traced function of its
# own "def", with the real one's defaults and name.
def _glpython_mangled(node):
  for child in ast.walk(node):
    name = child.attr if isinstance(child, ast.Attribute) else child.id if isinstance(child, ast.Name) else None
    if isinstance(name, str) and name.startswith("__") and not name.endswith("__"):
      return True
  return False

def _glpython_register_methods(node, cls, scope):
  if _glpython_mangled(node):
    return
  for statement in node.body:
    if not isinstance(statement, ast.FunctionDef) or statement.decorator_list or _glpython_is_generator(statement):
      continue
    real = vars(cls).get(statement.name)
    code = getattr(real, "__code__", None)
    if not isinstance(real, _glpython_types.FunctionType) or code.co_name != statement.name or code.co_firstlineno != statement.lineno:
      continue
    traced = _GlpythonFunction(statement, scope, name=statement.name, defaults=(real.__defaults__ or (), real.__kwdefaults__ or {}))
    traced._glpython_qualname = traced.__qualname__ = real.__qualname__
    _glpython_method_functions[code] = (traced, cls, real)

# P88: a call written in the code that steps into a method: a bound method
# of the program's class whose method is stepped, as (traced function, the
# class it is defined in, self); None for any other callable.
def _glpython_traced_method(func):
  if not isinstance(func, _glpython_types.MethodType) or isinstance(func.__self__, type):
    return None
  known = _glpython_method_functions.get(getattr(func.__func__, "__code__", None))
  if known is None or known[2] is not func.__func__:
    return None
  return known[0], known[1], func.__self__

# P88: the stepped __init__ a class call runs, if Python would create the
# instance the plain way (no __new__ or metaclass of its own).
def _glpython_traced_init(cls):
  if not isinstance(cls, type) or type(cls) is not type or not _glpython_is_own_class(cls) or cls.__new__ is not object.__new__:
    return None
  for klass in cls.__mro__:
    if "__init__" in vars(klass):
      init = vars(klass)["__init__"]
      known = _glpython_method_functions.get(getattr(init, "__code__", None))
      return known if known is not None and known[2] is init else None
  return None

def _exec_import(node, scope):
  _glpython_fallback_exec(node, scope)
  _glpython_record(node, "exec", _glpython_node_source(node), None, _glpython_current_func(), _glpython_snapshot_locals(scope))

def _exec_raise(node, scope):
  if node.exc is None:
    raise
  exc_value = _glpython_eval(node.exc, scope)
  _glpython_record(node, "exec", f"raise {_glpython_safe_repr(exc_value)}", None, _glpython_current_func())
  if node.cause is not None:
    cause_value = _glpython_eval(node.cause, scope)
    raise exc_value from cause_value
  raise exc_value

def _exec_try(node, scope):
  try:
    _glpython_exec_stmts(node.body, scope)
  except (_GlpythonBreak, _GlpythonContinue, _GlpythonReturn, _GlpythonTraceLimit):
    raise
  except BaseException as error:
    for handler in node.handlers:
      matches = True
      if handler.type is not None:
        exc_type = _glpython_eval(handler.type, scope)
        matches = isinstance(error, exc_type) if isinstance(exc_type, type) or isinstance(exc_type, tuple) else False
      if matches:
        _glpython_record(node, "exec", f"except {_glpython_node_source(handler.type) if handler.type else ''}", _glpython_safe_repr(error), _glpython_current_func())
        if handler.name:
          scope.set(handler.name, error)
        _glpython_exec_stmts(handler.body, scope)
        break
    else:
      raise
  else:
    if node.orelse:
      _glpython_exec_stmts(node.orelse, scope)
  finally:
    if node.finalbody:
      _glpython_exec_stmts(node.finalbody, scope)

# "with" (P81): real Python enters and leaves the context managers (their
# __enter__ and __exit__, as the statement calls them), the visualizer steps
# through the body, so a return, break or continue in it works.
def _exec_with(node, scope):
  _glpython_with_items(node, 0, scope)

def _glpython_with_items(node, index, scope):
  if index == len(node.items):
    _glpython_exec_stmts(node.body, scope)
    return
  item = node.items[index]
  manager = _glpython_eval(item.context_expr, scope)
  kind = type(manager)
  try:
    enter = kind.__enter__
    exit_ = kind.__exit__
  except AttributeError:
    raise TypeError(f"'{kind.__name__}' object does not support the context manager protocol") from None
  value = enter(manager)
  try:
    if item.optional_vars is not None:
      _glpython_assign_target(item.optional_vars, value, scope)
    _glpython_with_items(node, index + 1, scope)
  except _GLPYTHON_CONTROL_FLOW:
    exit_(manager, None, None, None)
    raise
  except BaseException as error:
    if not exit_(manager, type(error), error, error.__traceback__):
      raise
  else:
    exit_(manager, None, None, None)

# "match" (P81): real Python tests each case's pattern against the subject
# and binds its names (in the call's scope, _glpython_run_part); the
# visualizer evaluates the subject and the guards and steps through the
# chosen body, so a return, break or continue in it works. Each case tried
# is a step at its pattern.
_GLPYTHON_SUBJECT = "_glpython_subject"
_GLPYTHON_MATCHED = "_glpython_matched"

def _exec_match(node, scope):
  subject = _glpython_eval(node.subject, scope)
  for case in node.cases:
    test = getattr(case, "_glpython_test", None)
    if test is None:
      # match _glpython_subject:
      #   case <pattern>:
      #     _glpython_matched = True
      flag = ast.Assign(targets=[ast.Name(id=_GLPYTHON_MATCHED, ctx=ast.Store())], value=ast.Constant(value=True))
      test = ast.Match(subject=ast.Name(id=_GLPYTHON_SUBJECT, ctx=ast.Load()), cases=[ast.match_case(pattern=case.pattern, guard=None, body=[flag])])
      ast.copy_location(test, case.pattern)
      ast.copy_location(test.subject, case.pattern)
      ast.copy_location(flag, case.pattern)
      ast.copy_location(flag.targets[0], case.pattern)
      ast.copy_location(flag.value, case.pattern)
      case._glpython_test = test
    found = {}
    try:
      _glpython_run_part((test,), scope, extra={_GLPYTHON_SUBJECT: subject, _GLPYTHON_MATCHED: False}, out=found)
    except BaseException as error:
      # A pattern that fails ("case A(1)" for a class without
      # __match_args__) fails at its case.
      if "_glpython_site" not in error.__dict__ and not isinstance(error, _GLPYTHON_CONTROL_FLOW):
        error._glpython_site = (case.pattern, _glpython_current_path, _glpython_frame_stack[:], _glpython_current_func_stack[-1])
      raise
    matched = found.get(_GLPYTHON_MATCHED, False)
    if matched and case.guard is not None:
      matched = bool(_glpython_eval(case.guard, scope))
    _glpython_record(case.pattern, "branch", f"case {_glpython_node_source(case.pattern)}", "true" if matched else "false", _glpython_current_func(), _glpython_snapshot_locals(scope))
    if matched:
      _glpython_exec_stmts(case.body, scope)
      return

# `global` and `nonlocal` only declare: the call's scope knows its global
# names and cells from the start (_glpython_make_function_scope).
def _exec_global(node, scope):
  pass

# "del" (P87): a name, an element, a slice, an attribute, as Python does
# it, and a step of its own.
def _glpython_delete_target(target, scope):
  if isinstance(target, ast.Name):
    scope.delete(target.id)
  elif isinstance(target, (ast.Tuple, ast.List)):
    for element in target.elts:
      _glpython_delete_target(element, scope)
  elif isinstance(target, ast.Attribute):
    obj = _glpython_target_eval(target.value, scope)
    _glpython_note_write_part(obj, _glpython_part_of(obj, attr=target.attr))
    delattr(obj, target.attr)
  elif isinstance(target, ast.Subscript):
    obj = _glpython_target_eval(target.value, scope)
    index = _glpython_target_eval(target.slice, scope)
    _glpython_note_write_part(obj, _glpython_part_of(obj, index=index))
    del obj[index]
  else:
    raise NotImplementedError(f"unsupported del target: {type(target).__name__}")

def _exec_delete(node, scope):
  for target in node.targets:
    _glpython_delete_target(target, scope)
  _glpython_record(node, "exec", _glpython_node_source(node), None, _glpython_current_func(), _glpython_snapshot_locals(scope))

_STMT_HANDLERS = {
  ast.Assign: _exec_assign,
  ast.AugAssign: _exec_augassign,
  ast.AnnAssign: _exec_annassign,
  ast.Expr: _exec_expr,
  ast.Pass: _exec_pass,
  ast.If: _exec_if,
  ast.While: _exec_while,
  ast.For: _exec_for,
  ast.Break: _exec_break,
  ast.Continue: _exec_continue,
  ast.Return: _exec_return,
  ast.FunctionDef: _exec_functiondef,
  ast.ClassDef: _exec_classdef,
  ast.Import: _exec_import,
  ast.ImportFrom: _exec_import,
  ast.Raise: _exec_raise,
  ast.Try: _exec_try,
  ast.With: _exec_with,
  ast.Match: _exec_match,
  ast.Global: _exec_global,
  ast.Nonlocal: _exec_global,
  ast.Delete: _exec_delete,
}

def _glpython_exec_stmt(node, scope):
  try:
    handler = _STMT_HANDLERS.get(type(node))
    if handler is None:
      _glpython_fallback_exec(node, scope)
      _glpython_record(node, "exec", _glpython_node_source(node), None, _glpython_current_func(), _glpython_snapshot_locals(scope))
      return
    # An expression statement's handler returns its value (see
    # _glpython_trace_program's report_value).
    return handler(node, scope)
  except BaseException as error:
    # Same error-site tagging as _glpython_eval, for exceptions raised by a
    # statement itself rather than one of its expressions (e.g. "raise").
    if "_glpython_site" not in error.__dict__ and not isinstance(error, _GLPYTHON_CONTROL_FLOW):
      error._glpython_site = (node, _glpython_current_path, _glpython_frame_stack[:], _glpython_current_func_stack[-1])
      if _glpython_pointers:
        error._glpython_site_scopes = _glpython_frame_scopes.copy()
    if _glpython_muted and "_glpython_inner_site" not in error.__dict__ and not isinstance(error, _GLPYTHON_CONTROL_FLOW):
      error._glpython_inner_site = (node, _glpython_current_path)
    raise

def _glpython_exec_stmts(statements, scope):
  for statement in statements:
    _glpython_exec_stmt(statement, scope)

# ---------------------------------------------------------------------------
# AST preprocessing: assigns every node a stable id (shared between the trace
# steps' "nodeId" and the AST-as-JSON tree sent to the UI) plus a short
# human-readable summary and its exact original source text (used as the
# step label / substituted-value placeholder text).
# ---------------------------------------------------------------------------
def _glpython_summary(node):
  kind = type(node).__name__
  try:
    if kind == "Name":
      return node.id
    if kind == "Constant":
      return _glpython_safe_repr(node.value, 40)
    if kind in ("FunctionDef", "AsyncFunctionDef", "ClassDef"):
      return node.name
    if kind == "Attribute":
      return "." + node.attr
    if kind == "arg":
      return node.arg
    if kind == "Compare":
      return "".join(_GLPYTHON_OP_SYMBOLS.get(type(op), "?") for op in node.ops)
    if kind in ("BinOp", "BoolOp", "UnaryOp", "AugAssign"):
      return _GLPYTHON_OP_SYMBOLS.get(type(node.op), "?")
    if kind == "Import":
      return ", ".join(alias.name for alias in node.names)
    if kind == "ImportFrom":
      return node.module or ""
  except Exception:
    pass
  return ""

# Expressions whose names a plain textual substitution can't handle (they
# open their own scope or rebind names), so a function returning one never
# gets the short form.
_GLPYTHON_SHORT_FORM_EXCLUDED = (ast.Lambda, ast.ListComp, ast.SetComp, ast.DictComp, ast.GeneratorExp, ast.NamedExpr, ast.Yield, ast.YieldFrom, ast.Await)

# A function qualifies for the UI's "substitution" mode - its call replaced
# by its return expression with the arguments filled in, as in the course's
# paper notation - only if its body is a single "return <expression>",
# optionally after a docstring. Returns that expression plus (node id, name)
# for every parameter name read in it, or None.
def _glpython_short_form(def_node):
  body = def_node.body
  if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant) and isinstance(body[0].value.value, str):
    body = body[1:]
  if len(body) != 1 or not isinstance(body[0], ast.Return) or body[0].value is None:
    return None
  value = body[0].value
  if any(isinstance(child, _GLPYTHON_SHORT_FORM_EXCLUDED) for child in ast.walk(value)):
    return None
  arguments = def_node.args
  params = {arg.arg for arg in arguments.posonlyargs + arguments.args + arguments.kwonlyargs}
  if arguments.vararg:
    params.add(arguments.vararg.arg)
  if arguments.kwarg:
    params.add(arguments.kwarg.arg)
  names = [(child._glpython_id, child.id) for child in ast.walk(value) if isinstance(child, ast.Name) and isinstance(child.ctx, ast.Load) and child.id in params]
  return value, names

_GLPYTHON_LOCALS_STATEMENTS = (ast.Assign, ast.AugAssign, ast.AnnAssign, ast.For, ast.AsyncFor, ast.While, ast.With, ast.AsyncWith, ast.NamedExpr)

# Whether a function's own body assigns local variables or loops (nested
# functions and classes don't count) - such a call gets the evaluation chain's
# "body with local variables" comment.
def _glpython_has_locals(def_node):
  pending = list(def_node.body)
  while pending:
    node = pending.pop()
    if isinstance(node, _GLPYTHON_LOCALS_STATEMENTS):
      return True
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
      continue
    pending.extend(ast.iter_child_nodes(node))
  return False

# Why a function doesn't get the short form, for the note at its box in the
# substitution and tree modes: "locals" (it assigns local variables or
# loops), "branches" (an "if" or "match" chooses what runs), "expression" (a
# single "return" whose expression can't be written out with the values,
# e.g. a comprehension), "no-return" (no "return <expression>" at all), or
# "statements" (several statements). Nested functions and classes don't count.
def _glpython_box_reason(def_node):
  if _glpython_has_locals(def_node):
    return "locals"
  body = def_node.body
  if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant) and isinstance(body[0].value.value, str):
    body = body[1:]
  statements = []
  pending = list(body)
  while pending:
    node = pending.pop()
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
      continue
    statements.append(node)
    pending.extend(ast.iter_child_nodes(node))
  if any(isinstance(node, (ast.If, ast.Match)) for node in statements):
    return "branches"
  if len(body) == 1 and isinstance(body[0], ast.Return) and body[0].value is not None:
    return "expression"
  if not any(isinstance(node, ast.Return) and node.value is not None for node in statements):
    return "no-return"
  return "statements"

def _glpython_preprocess(tree, source, counter):
  # Lines as ast numbers them (it treats \r\n, \r and \n as line breaks).
  lines = re.split(r"\r\n|\r|\n", source)
  for node in ast.walk(tree):
    counter[0] += 1
    node._glpython_id = counter[0]
    if getattr(node, "lineno", None) is not None and node.col_offset is not None:
      node._glpython_col = _glpython_ui_column(lines[node.lineno - 1], node.col_offset)
      if node.end_lineno is not None and node.end_col_offset is not None:
        node._glpython_end_col = _glpython_ui_column(lines[node.end_lineno - 1], node.end_col_offset)
    node._glpython_summary = _glpython_summary(node)
    try:
      segment = ast.get_source_segment(source, node)
    except Exception:
      segment = None
    node._glpython_source = segment if segment is not None else node._glpython_summary or type(node).__name__
  # For/While loops need to tell the UI which node ids belong to their body,
  # so that starting a fresh iteration can clear any inline value
  # substitutions left over from the previous iteration - this is what makes
  # the loop body visibly "reset" to its original source each time around,
  # instead of staying stuck showing the last iteration's computed values.
  for node in ast.walk(tree):
    if isinstance(node, ast.FunctionDef):
      node._glpython_short_form = _glpython_short_form(node)
      node._glpython_has_locals = _glpython_has_locals(node)
      node._glpython_box_reason = _glpython_box_reason(node)
    # A call whose value an operator works on - including the object of an
    # attribute or subscript - needs parentheses around an expression that
    # replaces it (see "parens" on the call-enter step).
    # The name of an indexed variable ("dauer" in "dauer[1]") gets no step
    # of its own; the list stays visible in the variables panel.
    if isinstance(node, ast.Subscript) and isinstance(node.value, ast.Name):
      node.value._glpython_indexed = True
    for child in ast.iter_child_nodes(node):
      child._glpython_parent = node
      if isinstance(child, ast.Call):
        child._glpython_in_operator = isinstance(node, (ast.BinOp, ast.UnaryOp, ast.BoolOp, ast.Compare)) or (isinstance(node, (ast.Attribute, ast.Subscript)) and child is node.value)
    if isinstance(node, (ast.For, ast.While)):
      body_ids = []
      for stmt in node.body:
        for child in ast.walk(stmt):
          child_id = getattr(child, "_glpython_id", None)
          if child_id is not None:
            body_ids.append(child_id)
      node._glpython_body_ids = body_ids
    if isinstance(node, ast.While):
      # Every node id inside the loop's condition expression, so it can also
      # be reset to its un-substituted source right before each re-check -
      # otherwise "while x >= 0:" would stay collapsed to "while True:" from
      # the previous iteration until the condition's sub-expressions happen
      # to be re-evaluated, instead of visibly reverting first like the body.
      node._glpython_test_ids = [
        child_id
        for child in ast.walk(node.test)
        if (child_id := getattr(child, "_glpython_id", None)) is not None
      ]
    if isinstance(node, ast.For):
      # Every node id inside the loop's iterable expression, so its "eval"
      # step can be suppressed from inline substitution (see
      # _glpython_suppress_substitution_ids) - "range(3)" must always be
      # shown as written, never collapsed to "range(0, 3)".
      node._glpython_iter_ids = [
        child_id
        for child in ast.walk(node.iter)
        if (child_id := getattr(child, "_glpython_id", None)) is not None
      ]
    if isinstance(node, ast.Call) and not any(isinstance(d, ast.Call) for d in ast.walk(node.func)):
      # Every node id inside the callee expression ("print" in
      # "print(f(4))", or "funcs[0]" in "funcs[0](4)") - resolving a
      # callable never has a substitution worth showing (it's always a
      # function/builtin, never a plain value), so recording a step for it
      # would just be a no-op the learner has to click past (see
      # _glpython_suppress_substitution_ids). Suppressing it also means the
      # "next step" preview no longer collapses to that bare callee token;
      # it stays on the whole call expression until the call is genuinely
      # next (see _eval_call). Skipped entirely when the callee expression
      # itself contains a nested call (e.g. "make_adder(5)(3)") so that
      # inner call's own steps still show normally.
      node._glpython_func_ids = [
        child_id
        for child in ast.walk(node.func)
        if (child_id := getattr(child, "_glpython_id", None)) is not None
      ]

# The functions the traced program defines, for the menu's "Schritt für
# Schritt" (P75): [{"name", "marked"}] in the order of their "def"s, named
# with the classes and functions around them ("Baum.tiefe"). A function is
# marked when the line directly above its "def" (or its first decorator) is
# exactly _GLPYTHON_ONE_STEP_MARK; it then starts evaluated in one step, and
# the menu's choices override that. Sets each def's _glpython_one_step.
def _glpython_step_functions(tree, source):
  lines = re.split(r"\r\n|\r|\n", source)
  found = []
  def visit(node, prefix):
    for child in ast.iter_child_nodes(node):
      if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef)):
        name = prefix + child.name
        if not isinstance(child, ast.ClassDef):
          # A generator function always runs in one step (P81): not listed,
          # nor what it defines.
          if _glpython_is_generator(child):
            child._glpython_one_step = True
            continue
          first = min([child.lineno, *(d.lineno for d in child.decorator_list)])
          marked = first >= 2 and lines[first - 2].strip() == _GLPYTHON_ONE_STEP_MARK
          stepped = _glpython_step_choices.get(name, not marked)
          child._glpython_one_step = stepped is False
          found.append((child.lineno, child.col_offset, name, marked))
        visit(child, name + ".")
      else:
        visit(child, prefix)
  visit(tree, "")
  result = []
  for _, _, name, marked in sorted(found, key=lambda item: item[:2]):
    if all(entry["name"] != name for entry in result):
      result.append({"name": name, "marked": marked})
  return result

def _glpython_ast_to_dict(node):
  if isinstance(node, ast.AST):
    entry = {"id": node._glpython_id, "type": type(node).__name__, "summary": node._glpython_summary}
    if hasattr(node, "lineno"):
      entry["line"] = node.lineno
      entry["endLine"] = getattr(node, "end_lineno", node.lineno)
      _, _, col, end_col = _glpython_pos(node)
      entry["col"] = col
      entry["endCol"] = end_col if end_col is not None else col
    fields = {}
    for field_name, value in ast.iter_fields(node):
      if isinstance(value, ast.AST):
        fields[field_name] = _glpython_ast_to_dict(value)
      elif isinstance(value, list):
        fields[field_name] = [
          _glpython_ast_to_dict(item) if isinstance(item, ast.AST) else _glpython_safe_repr(item)
          for item in value
        ]
      elif value is not None:
        fields[field_name] = _glpython_safe_repr(value)
    entry["fields"] = fields
    return entry
  return _glpython_safe_repr(node)

class _GlpythonCapture:
  def __init__(self):
    self._chunks = []
  def write(self, text):
    global _glpython_stdout_len
    text = str(text)
    self._chunks.append(text)
    _glpython_stdout_len += len(text)
    return len(text)
  def flush(self):
    pass
  def getvalue(self):
    return "".join(self._chunks)

# Appends one final "error" step at the node the exception was raised at
# (see the error-site tagging in _glpython_eval), tagged with the frame it
# was raised in - so the UI can step up to the failure, with every call box
# that was open at that moment still open.
def _glpython_record_error(site, message, one_step=None, scopes=None):
  global _glpython_current_path, _glpython_frame_stack, _glpython_error_roots
  node, path, frame_stack, func = site
  _glpython_current_path = path
  _glpython_frame_stack = frame_stack
  # The objects of the boxes open at the error, and of the frames of a call
  # in one step that failed (P83).
  if _glpython_pointers:
    _glpython_error_roots = (scopes, (one_step or {}).get("scopes", ()))
  # A call evaluated in one step failed here (P76): its frames and what it
  # printed, if anything, go with the error step at the call.
  extra = None
  if one_step is not None:
    start, end = one_step["output"]
    extra = {"oneStep": {"frames": one_step["frames"], **({"output": [start, end]} if start < end else {})}}
  _glpython_record(node, "error", message, message, func, force=True, extra=extra)
  _glpython_error_roots = None

# A traceback in the learner's terms: only their own files/lines, rebuilt
# from the call-enter steps of the frames open at the error site - the real
# traceback would list this interpreter's own frames instead. Repeated
# identical lines collapse like CPython's own "[Previous line repeated ...]".
def _glpython_learner_traceback(site, message, source_lines):
  node, path, frame_stack, func = site
  call_enters = {entry["frameId"]: entry for entry in _glpython_trace_log if entry["kind"] == "call-enter"}
  locations = []
  caller = "<module>"
  for frame_id in frame_stack[1:]:
    entry = call_enters.get(frame_id)
    if entry is None:
      continue
    locations.append((entry["path"], entry["line"], caller))
    caller = entry["func"]
  locations.append((path, getattr(node, "lineno", 0), func))

  lines = ["Traceback (most recent call last):"]
  def flush_repeats(count):
    if count > 3:
      lines.append(f"  [Previous line repeated {count - 3} more times]")
  previous = None
  count = 0
  for location in locations:
    if location == previous:
      count += 1
      if count > 3:
        continue
    else:
      flush_repeats(count)
      previous = location
      count = 1
    location_path, line, name = location
    lines.append(f'  File "{location_path}", line {line}, in {name}')
    file_lines = source_lines.get(location_path, [])
    if 0 < line <= len(file_lines) and file_lines[line - 1].strip():
      lines.append("    " + file_lines[line - 1].strip())
  flush_repeats(count)
  lines.append(message)
  return "\n".join(lines) + "\n"

def _glpython_run_visual(main_path, file_paths_json):
  sources = {}
  for path in json.loads(file_paths_json):
    with open("/" + path, "r", encoding="utf-8") as handle:
      sources[path] = handle.read()
  return _glpython_trace_program(main_path, sources, None)

# Traces one REPL input as if it were a tiny main file, against the REPL's
# namespace from the last Run - so "quadrat(a + 2)" sees the learner's "a"
# and opens a call box for the file's own quadrat. `sources_json` holds the
# files as they were at that Run (the editor may have changed since), which
# is also what the UI must render the call boxes from. An input that doesn't
# parse isn't traced at all: it reports its error line like a REPL input.
# An earlier input of the REPL's history is traced against the namespace its
# replay rebuilt (see _glpython_replay_begin), and reports its value, so the
# worker can check the replay reproduced what the learner saw.
def _glpython_run_visual_repl(source, sources_json, main_path, namespace="repl"):
  try:
    ast.parse(source, _GLPYTHON_REPL_PATH, "exec")
  except SyntaxError as error:
    return json.dumps({"replError": _glpython_error_message(error)})
  sources = {path: code for path, code in json.loads(sources_json).items() if path.endswith(".py")}
  sources[_GLPYTHON_REPL_PATH] = source
  # A failing doctest example is traced against the definitions the Tests run
  # loaded (see doctests.py), a REPL input against the last Run's.
  values = _glpython_test_namespace if namespace == "test" else _glpython_replay_namespace if namespace == "replay" else _glpython_repl_namespace
  return _glpython_trace_program(_GLPYTHON_REPL_PATH, sources, lambda scope, trees: _glpython_fill_scope_from_repl(scope, trees, main_path, values), report_value=namespace == "replay", program_path=main_path)

# Fills the traced module scope from the REPL namespace. Functions the last
# Run defined at the top level of the file it ran are swapped for this
# interpreter's own version of the same "def" node, so calling them is traced
# step by step. Functions from imported files (e.g. a course's shared
# parser.py) stay opaque callables, as they are when visualizing the file.
# Other values are deep-copied where possible, so the visualization is a dry
# run that leaves the REPL's own lists etc. untouched.
def _glpython_fill_scope_from_repl(scope, trees, main_path, values):
  global _glpython_current_path, _glpython_defining_file
  # The last Run's file is the learner's own, as in a visualization of it.
  _glpython_defining_file = "/" + main_path
  import copy
  defs = {}
  for path, tree in trees.items():
    if path != main_path:
      continue
    # Nested ones too (P80): a closure of the session is traced as well,
    # with the cells it keeps.
    for node in tree.body:
      if isinstance(node, ast.FunctionDef):
        _glpython_scope_info(node)
    for node in ast.walk(tree):
      if isinstance(node, ast.FunctionDef):
        defs[("/" + path, node.name, node.lineno)] = (path, node)
  for name, value in values.items():
    if name == "__builtins__":
      continue
    if isinstance(value, _glpython_types.ModuleType) and value.__dict__ is values:
      # "import __main__" in the file: the traced module, so that the input
      # stays a dry run (see _glpython_trace_program).
      value = sys.modules["__main__"]
    elif isinstance(value, _glpython_types.FunctionType):
      found = defs.get((value.__code__.co_filename, value.__name__, value.__code__.co_firstlineno))
      # A generator function stays real Python, as when it is traced (P81).
      if found is not None and not _glpython_is_generator(found[1]):
        # _GlpythonFunction takes the file its "def" lives in from here.
        _glpython_current_path = found[0]
        # A closure of the session (P80) keeps its cells' values, which
        # its code object names; the function they belong to is the part
        # of its qualified name before ".<locals>".
        code = value.__code__
        cells = None
        if value.__closure__:
          owner = value.__qualname__.rsplit(".<locals>.", 1)[0].rsplit(".", 1)[-1]
          cells = {}
          for free, real_cell in zip(code.co_freevars, value.__closure__):
            try:
              contents = copy.deepcopy(real_cell.cell_contents)
            except ValueError:
              contents = _GLPYTHON_EMPTY
            except Exception:
              contents = real_cell.cell_contents
            cells[free] = _GlpythonCell(free, owner, contents)
        info = _glpython_info_from_code(found[1], code) if code.co_freevars or code.co_cellvars else None
        # Its defaults as the session has them (a mutable one as it was
        # left), copied like the other values.
        try:
          defaults = copy.deepcopy((value.__defaults__ or (), value.__kwdefaults__ or {}))
        except Exception:
          defaults = (value.__defaults__ or (), value.__kwdefaults__ or {})
        value = _GlpythonFunction(found[1], scope, cells=cells, info=info, defaults=defaults)
    else:
      try:
        value = copy.deepcopy(value)
      except Exception:
        pass
    scope.vars[name] = value

# What call boxes leave out of a function's source: comments and docstrings,
# which don't change what Python executes. Each entry is [line, col, end
# line, end col] (lines 1-based, columns in characters); an entry that only
# covers whitespace and a comment or docstring removes its whole lines.
def _glpython_hidden_ranges(source, tree):
  import io
  import tokenize
  lines = source.split("\n")
  ranges = []
  try:
    for token in tokenize.generate_tokens(io.StringIO(source).readline):
      if token.type != tokenize.COMMENT:
        continue
      (row, col), (end_row, end_col) = token.start, token.end
      before = _glpython_text_before(lines[row - 1], col, "chars")
      if before.strip():
        # A comment after code: drop it together with the spaces before it.
        # (tokenize counts characters; the UI needs UTF-16 code units.)
        ranges.append([row, _glpython_ui_column(lines[row - 1], len(before.rstrip()), "chars"), end_row, _glpython_ui_column(lines[end_row - 1], end_col, "chars")])
      else:
        ranges.append([row, 0, row + 1, 0])
  except (tokenize.TokenError, IndentationError, SyntaxError):
    pass
  for node in ast.walk(tree):
    if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) or not node.body:
      continue
    first = node.body[0]
    if not (isinstance(first, ast.Expr) and isinstance(first.value, ast.Constant) and isinstance(first.value.value, str)):
      continue
    # Only a docstring on lines of its own (not "def f(): \"\"\"doc\"\"\"; ...").
    if _glpython_text_before(lines[first.lineno - 1], first.col_offset).strip() or first.lineno == node.lineno:
      continue
    ranges.append([first.lineno, 0, first.end_lineno + 1, 0])
  return ranges

# With report_value, a main file that is a single expression (a REPL input)
# also reports its value as _glpython_repl does.
def _glpython_trace_program(main_path, sources, fill_scope, report_value=False, program_path=None):
  global _glpython_trace_log, _glpython_step_count, _glpython_stdout_len, _glpython_graphics_commands
  global _glpython_module_scope, _glpython_current_path, _glpython_current_func_stack, _glpython_call_depth
  global _glpython_frame_id_counter, _glpython_frame_stack, _glpython_pending_call_node, _glpython_last_call_frame_id
  global _glpython_defining_file, _glpython_muted, _glpython_muted_work
  _glpython_trace_log = []
  _glpython_muted = 0
  _glpython_muted_work = 0
  _glpython_muted_states.clear()
  _glpython_dirty_frames.clear()
  _glpython_frame_scopes.clear()
  _glpython_step_count = 0
  _glpython_pending_abbreviations.clear()
  _glpython_full_values.clear()
  _glpython_full_value_index.clear()
  _glpython_pending_trees.clear()
  _glpython_trees.clear()
  _glpython_tree_index.clear()
  _glpython_stdout_len = 0
  _glpython_call_depth = 0
  _glpython_current_func_stack = ["<module>"]
  _glpython_frame_id_counter = 0
  _glpython_frame_stack = [0]
  _glpython_pending_call_node = None
  _glpython_last_call_frame_id = None
  _glpython_own_files.clear()
  _glpython_own_files.update(["<glpython>", _GLPYTHON_REPL_PATH, *("/" + path for path in sources if path != _GLPYTHON_REPL_PATH)])
  _glpython_functions.clear()
  _glpython_function_values.clear()
  _glpython_function_ids.clear()
  _glpython_cell_ids.clear()
  _glpython_cells_shown.clear()
  _glpython_pending_functions.clear()
  _glpython_pending_function_texts.clear()
  _glpython_object_ids.clear()
  _glpython_objects_shown.clear()
  _glpython_rows_shown.clear()
  _glpython_row_texts.clear()
  _glpython_pending_values.clear()
  _glpython_own_classes.clear()
  _glpython_class_defs.clear()
  _glpython_method_functions.clear()
  _glpython_method_stack.clear()
  _glpython_defining_file = "/" + main_path

  if "/" not in sys.path:
    sys.path.insert(0, "/")

  ast_by_file = {}
  hidden_by_file = {}
  step_functions = []
  trees = {}
  source_lines = {}
  counter = [0]
  main_error = None
  for path, source in sources.items():
    source_lines[path] = source.splitlines()
    try:
      tree = ast.parse(source, filename=path)
      if path == main_path:
        # What Python's compiler refuses beyond the parser ("break" outside
        # a loop, a wildcard case before others, P81): Python doesn't run
        # the file, so the visualizer doesn't either.
        try:
          compile(tree, path, "exec", dont_inherit=True)
        except SyntaxError as error:
          main_error = error
      _glpython_preprocess(tree, source, counter)
      trees[path] = tree
      ast_by_file[path] = _glpython_ast_to_dict(tree)
      hidden_by_file[path] = _glpython_hidden_ranges(source, tree)
      if path == (program_path or main_path):
        step_functions = _glpython_step_functions(tree, source)
    except Exception as parse_error:
      ast_by_file[path] = {"error": _glpython_safe_repr(parse_error, 300)}
      if path == main_path and isinstance(parse_error, SyntaxError):
        main_error = parse_error

  import gturtle
  _glpython_graphics_commands = gturtle.commands

  # Swap in a capturing stdout/stderr only for the duration of this trace run
  # - must restore the originals before returning, otherwise a later normal
  # "run" (which drives output via pyodide.setStdout/setStderr, i.e. the
  # underlying IO stream, not the "sys.stdout" attribute itself) would keep
  # writing into this now-abandoned capture object forever, silently
  # swallowing all of that run's output ("Keine Ausgabe" bug).
  original_stdout = sys.stdout
  original_stderr = sys.stderr
  # The traced file is the module "__main__" while it runs, as in a Run (see
  # _glpython_new_main); the REPL's own one comes back afterwards.
  original_main = sys.modules.get("__main__")
  capture = _GlpythonCapture()
  sys.stdout = capture
  sys.stderr = capture

  error_text = None
  error_message = None
  error_hint = None
  truncated = False
  value = None
  session_globals = None
  try:
    module_vars = _glpython_new_main(main_path)
    _glpython_module_scope = _GlpythonScope(module_vars, parent=None, kind="module")
    if fill_scope is not None:
      fill_scope(_glpython_module_scope, trees)
      # A REPL input doesn't run the file's "def"s and assignments, so no
      # step of its own would show the session's globals (P61): they come
      # with the result, as the state before its first step, with the full
      # values and trees behind their texts.
      session_globals = {"locals": _glpython_snapshot_locals(_glpython_module_scope)}
      _glpython_rows_shown[0] = session_globals["locals"]
      if _glpython_pending_abbreviations:
        session_globals["fullValues"] = dict(_glpython_pending_abbreviations)
        _glpython_pending_abbreviations.clear()
      if _glpython_pending_trees:
        session_globals["trees"] = dict(_glpython_pending_trees)
        _glpython_pending_trees.clear()
      # The objects they lead to (P83), for the state before the first step.
      if _glpython_pointers:
        _glpython_attach_objects(session_globals, {}, ())
        _glpython_pending_values.clear()
    _glpython_current_path = main_path
    main_tree = trees.get(main_path)
    try:
      if main_error is not None:
        raise main_error
      if main_tree is None:
        raise SyntaxError(f"could not parse {main_path}")
      if report_value and len(main_tree.body) == 1 and isinstance(main_tree.body[0], ast.Expr):
        # As the REPL (_glpython_repl): no value for None.
        result = _glpython_exec_stmt(main_tree.body[0], _glpython_module_scope)
        value = None if result is None else _glpython_repl_value(result)
      else:
        _glpython_exec_stmts(main_tree.body, _glpython_module_scope)
    except _GlpythonTraceLimit:
      truncated = True
    except _GlpythonReturn:
      pass
    except BaseException as error:
      error_message = _glpython_error_message(error)
      error_hint = _glpython_error_hint(error)
      site = error.__dict__.get("_glpython_site")
      if site is not None:
        _glpython_record_error(site, error_message, error.__dict__.get("_glpython_one_step"), error.__dict__.get("_glpython_site_scopes"))
        error_text = _glpython_learner_traceback(site, error_message, source_lines)
      else:
        # Nothing was traced (e.g. the main file doesn't parse) - keep the
        # raw traceback, shown as the visualizer's warning banner.
        error_text = "".join(traceback.format_exception(type(error), error, error.__traceback__))
  finally:
    sys.stdout = original_stdout
    sys.stderr = original_stderr
    sys.modules["__main__"] = original_main

  if _glpython_pointers:
    _glpython_finish_objects(([session_globals] if session_globals is not None else []) + _glpython_trace_log)
  return json.dumps({
    "trace": _glpython_trace_log,
    "ast": ast_by_file,
    "hidden": hidden_by_file,
    "output": capture.getvalue(),
    "graphics": gturtle.commands,
    "error": error_text,
    "errorMessage": error_message,
    "errorHint": error_hint,
    "truncated": truncated,
    "value": value,
    "values": _glpython_full_values,
    "trees": _glpython_trees,
    "globals": session_globals,
    "functions": _glpython_functions,
    "functionValues": _glpython_function_values,
    "stepFunctions": step_functions,
    "pointers": _glpython_pointers,
  })
