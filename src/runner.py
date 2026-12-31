import ast, importlib, json, os, runpy, shutil, sys, traceback

_ROOT = "/project"


def _prepare(files):
    os.chdir("/")
    shutil.rmtree(_ROOT, ignore_errors=True)
    os.makedirs(_ROOT)
    for path, text in json.loads(files).items():
        full = os.path.join(_ROOT, path)
        os.makedirs(os.path.dirname(full), exist_ok=True)
        with open(full, "w", encoding="utf-8", newline="") as f:
            f.write(text)
    # Forget the user's own modules, so edits show up on the next run.
    for name, mod in list(sys.modules.items()):
        if str(getattr(mod, "__file__", None) or "").startswith(_ROOT + "/"):
            del sys.modules[name]
    importlib.invalidate_caches()


def _walk():
    for base, dirs, names in os.walk(_ROOT):
        dirs[:] = [d for d in dirs if d != "__pycache__"]
        for n in names:
            yield os.path.relpath(os.path.join(base, n), _ROOT)


def _imports():
    found = set()
    for path in _walk():
        if not path.endswith(".py"):
            continue
        try:
            with open(os.path.join(_ROOT, path), encoding="utf-8") as f:
                tree = ast.parse(f.read())
        except (SyntaxError, ValueError):
            continue
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                found.update(a.name.split(".")[0] for a in node.names)
            elif isinstance(node, ast.ImportFrom) and node.module and not node.level:
                found.add(node.module.split(".")[0])
    return json.dumps(sorted(found - set(sys.stdlib_module_names)))


def _run(path, args):
    full = os.path.join(_ROOT, path)
    folder = os.path.dirname(full)
    old_path = sys.path[:]
    sys.path.insert(0, folder)
    sys.argv = [path] + json.loads(args)
    os.chdir(_ROOT)
    sys.stdout.reconfigure(line_buffering=True)
    code = 0
    try:
        runpy.run_path(full, run_name="__main__")
    except SystemExit as e:
        if isinstance(e.code, int):
            code = e.code
        elif e.code is not None:
            print(e.code, file=sys.stderr)
            code = 1
    except BaseException as e:
        code = 1
        tb = e.__traceback__
        while tb and not tb.tb_frame.f_code.co_filename.startswith(_ROOT):
            tb = tb.tb_next
        sys.stdout.flush()
        traceback.print_exception(type(e), e, tb)
    finally:
        sys.stdout.flush()
        sys.stderr.flush()
        sys.path[:] = old_path
    return code


def _collect(files):
    before = json.loads(files)
    changed, seen = {}, set()
    for path in _walk():
        seen.add(path)
        try:
            with open(os.path.join(_ROOT, path), encoding="utf-8", newline="") as f:
                text = f.read()
        except (UnicodeDecodeError, OSError):
            continue
        if "\0" not in text and before.get(path) != text:
            changed[path] = text
    return json.dumps([changed, sorted(set(before) - seen)])
