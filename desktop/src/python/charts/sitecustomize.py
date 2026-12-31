# Tinker puts this folder on PYTHONPATH in its own terminals, so Python runs this file as it starts.
# It does nothing until a program imports matplotlib. Then it asks matplotlib to show charts in Tinker,
# unless the program or the person already chose somewhere else. Setting MPLBACKEND in the terminal instead
# would break programs started with another PYTHONPATH, and stop Jupyter showing charts in the notebook.
import os
import sys


class _Watch:
    ours = False

    def find_spec(self, name, path=None, target=None):
        if name == 'matplotlib' and not os.environ.get('MPLBACKEND') and os.path.isdir(os.environ.get('TINKER_CHARTS', '')):
            os.environ['MPLBACKEND'] = 'module://tinker_charts'
            self.ours = True
        elif name == 'matplotlib.pyplot':      # matplotlib has read it by now, so programs started from this one don't need to see it
            if self.ours and os.environ.get('MPLBACKEND') == 'module://tinker_charts':
                del os.environ['MPLBACKEND']
            if self in sys.meta_path:
                sys.meta_path.remove(self)
        return None


def _own():
    # Python runs only the first sitecustomize it finds, so pass on to the one that would have run (Homebrew's Python has one).
    here = os.path.dirname(os.path.abspath(__file__))
    rest = [p for p in sys.path if os.path.abspath(p or '.') != here]
    for finder in list(sys.meta_path):
        find = getattr(finder, 'find_spec', None)
        spec = find and find('sitecustomize', rest)
        if spec and spec.loader:
            mod = type(sys)('sitecustomize')
            mod.__spec__, mod.__loader__, mod.__file__, mod.__cached__ = spec, spec.loader, spec.origin, spec.cached
            sys.modules['sitecustomize'] = mod
            spec.loader.exec_module(mod)
            return


if os.environ.get('TINKER_CHARTS'):
    sys.meta_path.insert(0, _Watch())
_own()
