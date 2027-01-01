// Each feature lives in its own file here, with an optional partner in ../main for work the page can't do.
// A feature is a function that gets `ctx` (see renderer.js) and may return:
//   extensions(path)  CodeMirror extensions for a file      commands / names / needsFolder  palette commands
//   opens(path, line)  returns a function that opens the file its own way, or nothing
//   runs(path)        takes over the Run button for a file, and says so by returning true
//   debuggers         { java: { start(path, breakpoints) } }   on  { event: fn }  see `emit` in renderer.js
import check from './check.js';
import jdebug from './jdebug.js';
import data from './data.js';
import robot from './robot.js';
import update from './update.js';
import tests from './tests.js';
export default [check, jdebug, data, robot, update, tests];
