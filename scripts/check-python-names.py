#!/usr/bin/env python3
"""Undefined-name check for this repo's Python, stdlib only.

Flags names a file reads but never defines — the `ADAPTERS` vs `HARNESS`
class of bug that compiles fine and crashes at runtime. A name counts as
defined when it is bound at module level (assignment, import, def/class) or
assigned under a `global` statement in any scope; builtins and runtime
dunders (__name__, __file__, ...) count too.

Targets: every tracked *.py file, plus tracked extensionless files under
machine/ whose first line is a python shebang, so new machine scripts are
checked without editing this list. A file with a star import is skipped:
its names cannot be known statically.
"""
import ast
import builtins
import re
import subprocess
import symtable
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
BUILTINS = frozenset(dir(builtins))
RUNTIME_DUNDER = re.compile(r"^__[a-z_]+__$")


def targets():
    tracked = subprocess.run(
        ["git", "-C", str(ROOT), "ls-files", "-z"],
        capture_output=True, text=True, check=True,
    ).stdout.split("\0")
    paths = []
    for name in tracked:
        if not name:
            continue
        path = ROOT / name
        if name.endswith(".py"):
            paths.append(path)
        elif name.startswith("machine/") and not path.suffix and has_python_shebang(path):
            paths.append(path)
    return paths


def has_python_shebang(path):
    if not path.is_file():
        return False
    with path.open(encoding="utf-8", errors="replace") as handle:
        return bool(re.match(r"^#!.*\bpython", handle.readline()))


def module_bindings(table):
    names = {
        s.get_name() for s in table.get_symbols()
        if s.is_assigned() or s.is_imported() or s.is_namespace()
    }

    def walk(scope):
        for child in scope.get_children():
            for sym in child.get_symbols():
                if sym.is_global() and sym.is_assigned():
                    names.add(sym.get_name())
            walk(child)

    walk(table)
    return names


def undefined_names(source, filename):
    """Names read but never defined; None when a star import makes it unknowable."""
    tree = ast.parse(source, filename)
    if any(isinstance(n, ast.ImportFrom) and any(a.name == "*" for a in n.names) for n in ast.walk(tree)):
        return None, tree
    table = symtable.symtable(source, filename, "exec")
    defined = module_bindings(table) | BUILTINS

    def known(name):
        return name in defined or RUNTIME_DUNDER.match(name)

    bad = set()
    for sym in table.get_symbols():
        if sym.is_referenced() and not known(sym.get_name()):
            bad.add(sym.get_name())

    def walk(scope):
        for child in scope.get_children():
            for sym in child.get_symbols():
                if sym.is_referenced() and sym.is_global() and not sym.is_assigned() and not known(sym.get_name()):
                    bad.add(sym.get_name())
            walk(child)

    walk(table)
    return bad, tree


def main():
    problems = []
    checked = 0
    for path in targets():
        if not path.is_file():
            continue
        rel = path.relative_to(ROOT)
        source = path.read_text(encoding="utf-8")
        try:
            bad, tree = undefined_names(source, str(rel))
        except SyntaxError as exc:
            problems.append(f"{rel}:{exc.lineno}: syntax error: {exc.msg}")
            continue
        if bad is None:
            print(f"check-python-names: skipped {rel} (star import)")
            continue
        checked += 1
        if bad:
            lines = {}
            for node in ast.walk(tree):
                if isinstance(node, ast.Name) and isinstance(node.ctx, ast.Load):
                    lines.setdefault(node.id, node.lineno)
            for name in sorted(bad):
                problems.append(f"{rel}:{lines.get(name, '?')}: undefined name '{name}'")
    if problems:
        for problem in problems:
            print(problem, file=sys.stderr)
        print(f"check-python-names: {len(problems)} problem(s)", file=sys.stderr)
        return 1
    print(f"check-python-names: {checked} files OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())