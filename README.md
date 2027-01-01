# Tinker

A code editor that runs Python, Java and JavaScript in the browser. Nothing is sent to a server: files are kept in the browser on each device.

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
- `src/java-worker.js`, `src/java-extras.js`, `src/Scanner.java`: running Java (javac and TeaVM)
- `src/js-worker.js`: running JavaScript
- `src/store.js`: saved projects
- `static/`: page, styles, icons, offline support
- `docs/`: the built app. Don't edit it by hand.

To publish on GitHub Pages, serve the `/docs` folder of the `main` branch.

## Projects

Each launch starts with a clean project. Earlier work is under **Past projects**. Reloading the page keeps the current project, and so does returning to the app on an iPhone within 15 minutes.

## Tinker for Mac

The Mac app adds real folders, a terminal, Git, search across files and Python and Java debugging. The Tests tab runs JUnit, unittest and pytest tests, marks each one beside its code and says in plain words why a test failed. It uses the Python, Java and Git installed on your Mac. To install it, paste this into Terminal:

```bash
curl -fsSL https://carlos98-1.github.io/tinker/desktop/install.sh | bash
```

After that, an **Update** button appears in the status bar when there is a new version. You can also use **File > Check for Updates**, or quit Tinker and run the command again.

- **Checking as you type:** mistakes in Python and Java are underlined. F8 goes to the next one, F12 goes to where something is defined. Java needs a JDK, which is free from [adoptium.net](https://adoptium.net).
- **Debugging:** click beside a line number for a red dot, then press F5. A panel shows your variables, for Python and Java.
- **Rename Everywhere:** put the cursor on a variable, method or class and press F2. Its name changes in every Python or Java file that uses it, and nowhere else.
- **Tidy Up Code:** Shift+Option+F fixes the spacing and indentation of Python, Java, JavaScript, HTML, CSS, JSON and Markdown. Java code needs Java 17 or newer for this.
- **Earlier versions:** Tinker keeps a copy each time you save, for 60 days, on your Mac only. **File > Earlier Versions** shows what changed and brings one back. Files that may hold passwords are left out.
- **Watch It Run:** press F6 and Tinker runs your Python or Java program once, then plays it back. Go forwards or backwards a step at a time and see each list, dictionary and object drawn, with the latest change marked. It keeps the first 1,000 steps.
- **How Fast Is It?** in the Run menu runs one Python function on bigger and bigger inputs, draws how the work grows and names its Big-O. It also notices when a built-in such as `in` or `sorted` is doing the hidden work. Only the file’s functions, classes, imports and values are loaded, not the rest of the program.
- **Notebooks:** Jupyter notebooks (.ipynb) open as cells you can edit, run and save. Only Python is needed, not Jupyter. Jupyter’s own `%` commands are mostly left out.
- **Databases:** open an SQLite file (.db, .sqlite) to see its tables and write SQL, with an entity-relationship diagram drawn from the foreign keys. Press Run on a .sql file to try it in an empty practice database or in one of yours. CSV files can be loaded as tables, and results saved as CSV. Nothing to install.
- **Explain a query:** the Explain button shows what each part of a `SELECT` does to the rows, in the order the database works. **Check design** looks for missing keys and for facts stored more than once.
- **Class diagrams:** **Go > Class Diagram** draws the project’s Java and Python classes as UML. Drag the boxes, then copy the picture or save it as a PNG.
- **Reports:** Markdown files show a live preview, with maths written as `$x^2$`. **File > Save as PDF** works for Markdown, notebooks and code.
- **Search Visualiser:** **Go > Search Visualiser** steps through breadth-first, depth-first, uniform cost, greedy and A* on a graph you type or a maze you draw. **Test me** asks you what comes off the frontier next.
- **Practice problems:** **Go > Practice Problems** has 20 exercises in Python and Java. Your code goes in a `practice` folder in your project. The problems and their tests are in `desktop/src/problems.js`.
- **Revise:** **Go > Revise** makes flashcards from Markdown notes. Write `Q:` and `A:` on their own lines, or `term :: meaning`. A card you knew comes back after 1, 3, 7, 16, then 35 days.
- **Handing in:** **File > Hand In as ZIP** packs the project into one folder in a ZIP. It leaves out Git’s records, installed libraries, compiled files and files that may hold passwords, and lists them so you can check.
- **To-do list:** **Go > To-Do List** gathers `TODO` and `FIXME` comments, and unticked boxes in Markdown.
- **Missing libraries:** when Python can’t find a well-known library such as pandas, click the robot and it installs it. **Install a Python Library** in the Command Palette does the same for any other.
- **Two files side by side:** press Cmd+\\, or hold Option and click a file.
- **Tables and pictures:** `.csv` and `.tsv` files open as tables. `plt.show()` in Python opens a Charts tab.
- **Group projects:** **File > Copy from GitHub** and **File > Put on GitHub** do what they say, without the terminal. Your sign-in is kept in the Mac's Keychain. If you and a teammate change the same lines, Pull shows both versions side by side and you choose.
- **The robot** watches your programs run. Click it after a crash to go to the line, read what the error means and get hints. **View > Show or Hide the Robot** turns it off.

It opens with a retro look, like a Windows XP text editor. To change it, use **View > Theme**.

The code is in `desktop/`, and `npm run build` packs it into `docs/desktop/`. `.github/workflows/mac.yml` installs and tests it on a Mac after each change. Each feature has its own files in `desktop/src/features/` and `desktop/src/main/`. To release an update, change `version` and `news` in `desktop/package.json`, build, and push to `main`. To remove the app, move Tinker to the Bin.

## Limits of the web version

- JavaScript files load each other with `require('./file.js')`, not `import`. There is no web page to draw on.
- Python can't open windows (tkinter, pygame), start other programs, or see real folders.
- Java has the common classes (collections, streams, Scanner, files) but not Swing, JavaFX, networking or JUnit.
- In Java, a null reference, a bad array index or a wrong cast ends the program. `catch` can't catch those three. Other exceptions work normally.
- Packages such as numpy and pandas download the first time a program imports them, so that needs internet.
- Only text files can be imported.

The Java engine comes from `@live-codes/java-wasm`. Its licences are in `docs/java/`. Python checking in the Mac app uses [Pyright](https://github.com/microsoft/pyright) and [pandas-stubs](https://github.com/pandas-dev/pandas-stubs), with their licences in the app. Java tests run with [JUnit](https://junit.org) 5 (Eclipse Public License 2.0), which also brings JUnit 4; its licences are in the app too.
