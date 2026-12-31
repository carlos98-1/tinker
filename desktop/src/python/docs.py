"""Prints the short explanations built into Python (str.split, len, math.sqrt and so on) as JSON."""
import builtins, inspect, json, math, sys, time, itertools

out = {}

def add(name, thing):
    doc = inspect.getdoc(thing) or ''
    # Older ones start with the signature on a line of its own, which is shown separately.
    parts = [p for p in doc.split('\n\n') if p.strip()]
    if parts and '(' in parts[0] and ' -> ' in parts[0].split('\n')[0]:
        parts[0] = '\n'.join(parts[0].split('\n')[1:]) or ''
        parts = [p for p in parts if p.strip()]
    if parts:
        out[name] = ' '.join(parts[0].split())[:400]

for module, prefix in ((builtins, ''), (math, 'math.'), (sys, 'sys.'), (time, 'time.'), (itertools, 'itertools.')):
    for name, thing in vars(module).items():
        if name.startswith('_') or not callable(thing):
            continue
        add(prefix + name, thing)
        if isinstance(thing, type) and not issubclass(thing, BaseException):
            for part, member in vars(thing).items():
                if not part.startswith('_'):
                    add(prefix + name + '.' + part, member)
print(json.dumps(out))
