// One thread for each open table, so a big file never holds up the rest of the app and closing it frees its memory.
import { parentPort } from 'node:worker_threads';
import fs from 'node:fs';
import { Table } from './table.js';
let table = null;
const ops = {
  load(path, tsv, view) {
    const next = new Table(fs.readFileSync(path), { tsv, header: view?.header });
    if (view) next.setView(view);
    table = next; return table.info();
  },
  view(view) { table.setView(view); return table.info(); },
  page: (...a) => table.page(...a), copy: (...a) => table.copy(...a), summary: c => table.summary(c),
  cell: (i, c) => (i < 0 ? table.names()[c] : table.cell(table.order[i], c)) ?? '',
};
parentPort.on('message', ([id, op, args]) => {
  try { parentPort.postMessage([id, ops[op](...args)]); } catch (e) { parentPort.postMessage([id, null, e.message || String(e)]); }
});
