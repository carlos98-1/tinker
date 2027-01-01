// Save as PDF: lays the page out in a hidden window that can't run scripts or reach the internet, and prints that to a file.
import { BrowserWindow } from 'electron';
import fsp from 'node:fs/promises';
import path from 'node:path';

export default m => ({
  menu: { File: [['Save as PDF…', 'CmdOrCtrl+Shift+S', 'pdf']], View: [['Markdown Preview', 'CmdOrCtrl+Shift+V', 'preview']] },
  api: {
    async pdfSave(html, name) {
      const r = await m.dialog.showSaveDialog(m.win, { title: 'Save as PDF', buttonLabel: 'Save', defaultPath: path.join(m.root || m.app.getPath('documents'), String(name).replace(/[/\\:]/g, '-') + '.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
      if (r.canceled || !r.filePath) return null;
      const file = path.join(m.tempDir(), `print-${process.pid}.html`); await fsp.mkdir(m.tempDir(), { recursive: true }); await fsp.writeFile(file, String(html));
      const w = new BrowserWindow({ show: false, webPreferences: { javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'print' } });
      try {
        w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); await w.loadFile(file);
        const data = await w.webContents.printToPDF({ pageSize: 'A4', printBackground: true, margins: { top: .7, bottom: .75, left: .7, right: .7 }, displayHeaderFooter: true, headerTemplate: '<span></span>', footerTemplate: '<div style="width:100%;text-align:center;font:8px Arial;color:#777"><span class="pageNumber"></span></div>' });
        await fsp.writeFile(r.filePath, data); return path.basename(r.filePath);
      } finally { w.destroy(); await fsp.rm(file, { force: true }); }
    },
  },
});
