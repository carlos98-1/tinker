// Small coloured toolbar pictures, drawn on a 16 x 16 grid.
const page = (x = 2.5, y = 1.5) => `<path d="M${x} ${y}h7l3 3v9h-10z" fill="#fff" stroke="#7a8aa0"/><path d="M${x + 7} ${y}v3h3" fill="#d5dfee" stroke="#7a8aa0"/>`;
const disk = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M.5.5h12l1 1v12H.5z" fill="#3f6fc9" stroke="#1f3f86"/><path d="M3 .8h8v5H3z" fill="#fff"/><path d="M3.5 8.500h7V13h-7z" fill="#c9d8f2"/><path d="M4.500 9.500h2V12h-2z" fill="#1f3f86"/></g>`;
const lens = sign => `<circle cx="6.500" cy="6.500" r="4.500" fill="#dcebff" stroke="#4a6a9c" stroke-width="1.400"/><path d="M10 10l4 4" stroke="#b07a2a" stroke-width="2.400" stroke-linecap="round"/>${sign}`;
const folder = '<path d="M1.500 3.500h5l1 1.500h6v8h-12z" fill="#e8b547" stroke="#9a6d14"/><path d="M3 7h12l-2 6H1.500z" fill="#ffdc83" stroke="#9a6d14"/>';
const P = {
  newFile: page() + '<circle cx="11.500" cy="11.500" r="3.500" fill="#35a23c"/><path d="M11.500 9.500v4M9.500 11.500h4" stroke="#fff" stroke-width="1.500"/>',
  openFolder: folder, save: disk(1, 1), saveAll: disk(4, 1, .8) + disk(1, 4, .8),
  closeTab: page() + '<circle cx="11.500" cy="11.500" r="3.500" fill="#d6462c"/><path d="M9.500 11.500h4" stroke="#fff" stroke-width="1.500"/>',
  cut: '<path d="M4 1l5 9M12 1L7 10" stroke="#6c7a90" stroke-width="1.600"/><circle cx="4.500" cy="12" r="2.200" fill="none" stroke="#2f5fc0" stroke-width="1.500"/><circle cx="11.500" cy="12" r="2.200" fill="none" stroke="#2f5fc0" stroke-width="1.500"/>',
  copy: '<path d="M1.500 1.500h8v10h-8z" fill="#fff" stroke="#7a8aa0"/><path d="M5.500 4.500h8v10h-8z" fill="#fff" stroke="#3a62ad"/><path d="M7 7.500h5M7 9.500h5M7 11.500h3" stroke="#8fa9d8"/>',
  paste: '<path d="M2.500 2.500h10v12h-10z" fill="#c8954a" stroke="#7d5520"/><path d="M5 1h5v3H5z" fill="#d9d9d9" stroke="#777"/><path d="M6.500 6.500h8v8h-8z" fill="#fff" stroke="#3a62ad"/><path d="M8 9h5M8 11h5" stroke="#8fa9d8"/>',
  undo: '<path d="M4 6h6a3.500 3.500 0 010 7H6" fill="none" stroke="#2f6fd0" stroke-width="2.200"/><path d="M6.500 1.500L1.500 6l5 4.500z" fill="#2f6fd0"/>',
  redo: '<path d="M12 6H6a3.500 3.500 0 000 7h4" fill="none" stroke="#2f9a4a" stroke-width="2.200"/><path d="M9.500 1.500l5 4.500-5 4.500z" fill="#2f9a4a"/>',
  find: '<path d="M2 4h4v3H2zM10 4h4v3h-4z" fill="#4a5a74"/><path d="M1 7h5.500v7H1zM9.500 7H15v7H9.500z" fill="#2c3a52"/><path d="M6 8h4v3H6z" fill="#7d8ba3"/>',
  search: folder + '<circle cx="9.500" cy="8.500" r="3" fill="#eef5ff" stroke="#334d7c" stroke-width="1.300"/><path d="M11.700 10.700l3 3.300" stroke="#334d7c" stroke-width="2"/>',
  bigger: lens('<path d="M6.500 4.500v4M4.500 6.500h4" stroke="#23863a" stroke-width="1.600"/>'), smaller: lens('<path d="M4.500 6.500h4" stroke="#c83a20" stroke-width="1.600"/>'),
  terminal: '<path d="M1.500 2.500h13v11h-13z" fill="#111" stroke="#7a8aa0"/><path d="M2 3h12v2H2z" fill="#3a78e0"/><path d="M4 7l2 2-2 2M7.500 11.500h4" fill="none" stroke="#e8e8e8" stroke-width="1.200"/>',
  git: '<path d="M4 4v8M4 9.500c5 0 7-1 7-4" fill="none" stroke="#5b6b85" stroke-width="1.600"/><circle cx="4" cy="3" r="2" fill="#e2662f"/><circle cx="4" cy="13" r="2" fill="#e2662f"/><circle cx="11" cy="4.500" r="2" fill="#3f8fd8"/>',
};
export const TOOLS = [['newFile', 'New file'], ['openFolder', 'Open folder'], ['save', 'Save'], ['saveAll', 'Save all'], ['closeTab', 'Close file'], null,
  ['cut', 'Cut'], ['copy', 'Copy'], ['paste', 'Paste'], null, ['undo', 'Undo'], ['redo', 'Redo'], null, ['find', 'Find in this file'], ['search', 'Find in all files'], null,
  ['bigger', 'Bigger text'], ['smaller', 'Smaller text'], null, ['terminal', 'Show or hide terminal'], ['git', 'Git'], null];
export const icon = id => `<svg viewBox="0 0 16 16" aria-hidden="true">${P[id]}</svg>`;
