// The half of each feature that runs outside the page. Each is a function that gets `m` (see ../main.js) and may return:
//   api       functions the page can call and wait for     messages  one-way messages from the page
//   menu      { Run: [[label, shortcut, command]] }         env()     extra variables for new terminals
//   folder(root)  the open folder changed (null = closed)   quit()    the window closed: stop anything still running
//   changed(path)  something in the folder changed on disk
import check from './check.js';
import jdebug from './jdebug.js';
import pydebug from './pydebug.js';
import data from './data.js';
import github from './github.js';
import robot from './robot.js';
import update from './update.js';
import tests from './tests.js';
import history from './history.js';
import tidy from './tidy.js';
import notebook from './notebook.js';
import database from './database.js';
import pdf from './pdf.js';
import packages from './packages.js';
import handin from './handin.js';
import speed from './speed.js';
import practice from './practice.js';
export default [check, jdebug, pydebug, data, github, robot, update, tests, history, tidy, notebook, database, pdf, packages, handin, speed, practice];
