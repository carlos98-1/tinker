// Each feature lives in its own file here, with an optional partner in ../main for work the page can't do.
// A feature is a function that gets `ctx` (see renderer.js) and may return:
//   extensions(path)  CodeMirror extensions for a file      commands / names / needsFolder  palette commands
//   opens(path, line)  returns a function that opens the file its own way, or nothing
//   gitView(status, btn)  returns what the Git view shows instead of the usual, or nothing      gitSays(message)  a plain sentence for one of Git's errors
//   runs(path)        takes over the Run button for a file, and says so by returning true
//   debuggers         { java: { start(path, breakpoints) } }   on  { event: fn }  see `emit` in renderer.js
import check from './check.js';
import jdebug from './jdebug.js';
import pydebug from './pydebug.js';
import data from './data.js';
import conflicts from './conflicts.js';
import github from './github.js';
import robot from './robot.js';
import update from './update.js';
import tests from './tests.js';
import history from './history.js';
import tidy from './tidy.js';
import rename from './rename.js';
import watch from './watch.js';
import notebook from './notebook.js';
import database from './database.js';
import classes from './classes.js';
import preview from './preview.js';
import packages from './packages.js';
import handin from './handin.js';
import speed from './speed.js';
import revise from './revise.js';
import search from './search.js';
import practice from './practice.js';
export default [check, jdebug, pydebug, data, conflicts, github, robot, update, tests, history, tidy, rename, watch, notebook, database, classes, preview, packages, handin, speed, revise, search, practice];
