"""Shows matplotlib charts in Tinker's Charts tab. plt.show() writes a picture for Tinker to pick up and returns at once."""
import atexit
import itertools
import json
import os
import sys
import time
import traceback

import matplotlib
from matplotlib._pylab_helpers import Gcf
from matplotlib.backend_bases import FigureManagerBase, TimerBase
from matplotlib.backends.backend_agg import FigureCanvasAgg

_run = '%d-%d' % (time.time_ns(), os.getpid())
_count = itertools.count(1)
_LONGEST = 5000      # pixels along the longer side
_GAP = .25           # seconds between two pictures of the same figure, for programs that redraw in a loop. More if pictures take long.


class _Timer(TimerBase):
    pass


class FigureManager(FigureManagerBase):
    key = None         # stays the same for one figure, so drawing it again replaces its picture
    last = 0
    late = False       # changed since the last picture was made
    took = 0
    moving = False
    title = ''

    def get_window_title(self):
        return self.title

    def set_window_title(self, title):
        self.title = title

    def show(self):
        self.late = False
        began = time.monotonic()
        try:
            _send(self)
        except OSError as e:
            print("Tinker couldn't show this chart: %s" % e, file=sys.stderr)
        self.last = time.monotonic()
        self.took = self.last - began

    def show_soon(self):
        if time.monotonic() - self.last < max(_GAP, self.took * 4):
            self.late = True
        else:
            self.show()


class FigureCanvas(FigureCanvasAgg):
    manager_class = FigureManager
    required_interactive_framework = None

    def new_timer(self, interval=None, callbacks=None):
        t = _Timer(interval=interval, callbacks=callbacks)
        self.__dict__.setdefault('_tinker_timers', []).append(t)
        return t

    def start_event_loop(self, timeout=0):
        if timeout > 0:      # nobody can click on a picture, so waiting for a click would never end
            super().start_event_loop(timeout)


def _step_animation(canvas):
    """Runs an animation part of the way, because its first frame is often empty."""
    timers = canvas.__dict__.pop('_tinker_timers', None)
    if not timers:
        return False
    canvas.draw()          # this starts it
    end, moving = time.monotonic() + 1, False
    for t in timers:
        for f, _, _ in list(t.callbacks):
            total = getattr(getattr(f, '__self__', None), '_save_count', None)
            moving = moving or hasattr(getattr(f, '__self__', None), 'new_frame_seq')
            steps = max(1, min(30, total * 2 // 3)) if isinstance(total, int) else 10
            try:
                while steps and t.callbacks and time.monotonic() < end:
                    t._on_timer()
                    steps -= 1
            except Exception:
                traceback.print_exc()
    return moving


def _title(manager):
    fig = manager.canvas.figure
    name = manager.get_window_title() or ''
    if name and name != 'Figure %s' % manager.num:
        return name
    heads = [getattr(fig, '_suptitle', None)] + [getattr(a, 'title', None) for a in fig.axes]
    for h in heads:
        text = h.get_text().strip() if h is not None and hasattr(h, 'get_text') else ''
        if text:
            return ' '.join(text.split())
    return name or 'Figure %s' % manager.num


def _send(manager):
    folder = os.environ.get('TINKER_CHARTS', '')
    if not os.path.isdir(folder):
        print("This terminal's Tinker window has closed, so the chart can't be shown.", file=sys.stderr)
        return
    canvas = manager.canvas
    fig = canvas.figure
    manager.moving = _step_animation(canvas) or manager.moving
    if manager.key is None:
        manager.key = '%s-%d' % (_run, next(_count))
    # At least twice matplotlib's usual size, so it is sharp on a Retina screen.
    dpi = min(max(fig.dpi, 200), _LONGEST / max(fig.get_size_inches()))
    path = os.path.join(folder, '%s-%d' % (manager.key, time.time_ns()))
    try:
        canvas.print_figure(path + '.tmp', format='png', dpi=dpi, facecolor=fig.get_facecolor(), edgecolor=fig.get_edgecolor())
        os.replace(path + '.tmp', path + '.png')
        with open(path + '.txt', 'w', encoding='utf-8') as f:
            json.dump({'run': _run, 'key': manager.key, 'title': _title(manager), 'moving': manager.moving, 'program': os.path.basename(sys.argv[0] if sys.argv else '')}, f)
        os.replace(path + '.txt', path + '.json')      # last, and in one go: Tinker looks for this
    finally:
        for end in ('.tmp', '.txt'):
            if os.path.exists(path + end):
                os.remove(path + end)


def show(*args, block=None, **kwargs):
    if block is None:
        block = not matplotlib.is_interactive()
    for m in Gcf.get_all_fig_managers():
        m.show() if block or not isinstance(m, FigureManager) else m.show_soon()
    if block:      # as if the person had closed the windows
        Gcf.destroy_all()


@atexit.register
def _last_pictures():
    for m in Gcf.get_all_fig_managers():
        if isinstance(m, FigureManager) and (m.late or m.key is None and matplotlib.is_interactive()):
            m.show()
