"""Where matplotlib draws while a notebook runs: each chart goes under its cell."""
from matplotlib.backend_bases import FigureManagerBase
from matplotlib.backends.backend_agg import FigureCanvasAgg

FigureCanvas, FigureManager = FigureCanvasAgg, FigureManagerBase


def show(*args, **kwargs):
    import tinker_notebook
    tinker_notebook.charts()
