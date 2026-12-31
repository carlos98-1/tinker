# Tinker

A code editor that runs Python and JavaScript in the browser. Nothing is sent to a server: files are kept in the browser on each device.

## Use it on your computer

```bash
python3 -m http.server 8000 --directory docs
```

Then open http://localhost:8000. Opening `docs/index.html` directly will not work.

## Change it

```bash
npm install
```

```bash
npm run build
```

- `src/main.js`: files, tabs, output, running programs
- `src/editor.js`: the typing area (CodeMirror), colours, shortcuts
- `src/py-worker.js`, `src/runner.py`: running Python (Pyodide)
- `src/js-worker.js`: running JavaScript
- `static/`: page, styles, icons, offline support
- `docs/`: the built app. Don't edit it by hand.

To publish on GitHub Pages, serve the `/docs` folder of the `main` branch.

## Limits

- JavaScript files load each other with `require('./file.js')`, not `import`. There is no web page to draw on.
- Python can't open windows (tkinter, pygame), start other programs, or see real folders.
- Packages such as numpy and pandas download the first time a program imports them, so that needs internet.
- Only text files can be imported.
