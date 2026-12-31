// Draws Tinker's icon and writes every size the Mac app and the web app need. Run: node art/draw-icon.cjs (needs Playwright).
const fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const root = path.join(__dirname, '..'), C = 34, AT = 104;       // one pixel is 34 units; the art is 24 pixels wide
const colours = { k: '#1d2742', b: '#efe8cf', c: '#d5cba8', s: '#12204a', w: '#ffffff', g: '#6cf07a', o: '#f59a1e', y: '#ffc35a', d: '#b86608', m: '#c3cddb', n: '#7e8ca3', B: '#1a1af0', E: '#2f8d38', R: '#e02a1f', V: '#7a0fe0' };
const head = ['.......o.......', '.......k.......', '..kkkkkkkkkkk..', '.kbbbbbbbbbbbk.', '.kbsssssssssbk.', 'kkbsswssswssbkk', 'okbsswssswssbko', 'okbsssssssssbko', 'kkbssgsssgssbkk', '.kbsssgggsssbk.', '.kcccccccccccck'.slice(0, 13) + 'k.', '..kkkkkkkkkkk..'];
const page = ['kkkkkkkkkkkkkkkkk', 'kwwwwwwwwwwwwwwwk', 'kwwwwwwwwwwwwwwwk', 'kwBBBwVVVVwwwwwwk', 'kwwwwwwwwwwwwwwwk', 'kwwwEEEEEwwwwwwwk', 'kwwwwwwwwwwwwwwwk', 'kwwwRRwVVVwwwwwwk', 'kwwwwwwwwwwwwwwwk', 'kwBBBBwwwwwwwwwwk', 'kwwwwwwwwwwwwwwwk', 'kwwwwwwwwwwwwwwwk', 'kwwwwwwwwwwwwwwwk'];
const hand = ['kkkk', 'kbbk', 'kbbk', '.kk.'];
const driver = ['.....kkk.', '....kyook', '...kyodok', '..kyodook', '..kodook.', '..kkook..', '..mnkk...', '.mn......', 'mmn......', 'mn.......'];
const px = (rows, x, y) => rows.map((r, j) => [...r].map((q, i) => colours[q] ? `<rect x="${AT + (x + i) * C}" y="${AT + (y + j) * C}" width="${C}" height="${C}" fill="${colours[q]}"/>` : '').join('')).join('');
const defs = '<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5aa9f2"/><stop offset="1" stop-color="#a9d8fb"/></linearGradient><linearGradient id="hill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fd05a"/><stop offset="1" stop-color="#3f8f2b"/></linearGradient><clipPath id="t"><rect x="100" y="100" width="824" height="824" rx="185"/></clipPath>';
const scene = `<rect x="60" y="60" width="904" height="904" fill="url(#sky)"/><path d="M60 712q260-150 500-52t404-62v366H60z" fill="url(#hill)"/><g shape-rendering="crispEdges">${px(head, 4.5, 1)}${px(page, 3.5, 12)}${px(hand, 5.5, 11)}${px(hand, 14.5, 11)}${px(driver, 14.5, 13)}</g>`;
const svg = (box, inner) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"><defs>${defs}</defs>${inner}</svg>`;
const mac = svg('0 0 1024 1024', `<g clip-path="url(#t)">${scene}</g><rect x="104" y="104" width="816" height="816" rx="181" fill="none" stroke="#0b1c3a" stroke-opacity=".22" stroke-width="8"/>`), full = svg('100 100 824 824', scene);
const small = svg(`${AT + 4 * C} ${AT + C} ${16 * C} ${12 * C}`, `<g shape-rendering="crispEdges">${px(head, 4.5, 1)}</g>`);
(async () => {
  const b = await chromium.launch(), p = await b.newPage();
  const shot = async (s, size) => { await p.setViewportSize({ width: size, height: size }); await p.setContent(`<body style="margin:0"><img src="data:image/svg+xml;base64,${Buffer.from(s).toString('base64')}" style="width:${size}px;height:${size}px;display:block">`); await p.waitForFunction(() => document.images[0].complete); return p.screenshot({ omitBackground: true }); };
  const parts = [];
  for (const [type, size] of [['ic10', 1024], ['ic09', 512], ['ic08', 256], ['ic07', 128], ['ic12', 64], ['ic11', 32]]) { const d = await shot(mac, size), h = Buffer.alloc(8); h.write(type); h.writeUInt32BE(d.length + 8, 4); parts.push(h, d); }
  const body = Buffer.concat(parts), h = Buffer.alloc(8); h.write('icns'); h.writeUInt32BE(body.length + 8, 4);
  fs.writeFileSync(root + '/desktop/icon.icns', Buffer.concat([h, body]));
  fs.writeFileSync(root + '/desktop/title-icon.png', await shot(small, 68));
  for (const s of [180, 192, 512]) fs.writeFileSync(`${root}/static/icons/icon-${s}.png`, await shot(full, s));
  fs.writeFileSync(__dirname + '/icon.svg', mac);
  if (process.argv[2]) fs.writeFileSync(process.argv[2], await shot(mac, 1024)), fs.writeFileSync(process.argv[2].replace('.png', '-64.png'), await shot(mac, 64));
  await b.close();
})();
