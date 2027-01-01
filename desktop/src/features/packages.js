// Installs Python libraries. Well-known ones are offered by name when a program can't find them. Others are only installed if
// the person types the name, because a slip of the keyboard could fetch something that only looks like the real one.
const SAME = 'numpy pandas matplotlib seaborn scipy sympy statsmodels plotly bokeh altair tensorflow torch torchvision keras xgboost lightgbm nltk spacy gensim transformers datasets networkx requests flask django fastapi uvicorn sqlalchemy selenium scrapy lxml openpyxl xlrd pygame pyglet arcade kivy pytest hypothesis tqdm rich click colorama tabulate termcolor faker jupyter notebook ipython ipywidgets streamlit gradio dash pydantic psutil pymongo pymysql redis numba cython joblib shapely geopandas folium wordcloud simpy mesa pyttsx3 emoji cowsay'.split(' ');
const OTHER = { sklearn: 'scikit-learn', cv2: 'opencv-python', PIL: 'pillow', bs4: 'beautifulsoup4', yaml: 'pyyaml', skimage: 'scikit-image', dotenv: 'python-dotenv', serial: 'pyserial', dateutil: 'python-dateutil', docx: 'python-docx', pptx: 'python-pptx', fitz: 'pymupdf', mysql: 'mysql-connector-python', psycopg2: 'psycopg2-binary', speech_recognition: 'SpeechRecognition', graphviz: 'graphviz', IPython: 'ipython', gym: 'gymnasium', gymnasium: 'gymnasium', gi: '' };
export const library = name => { const top = String(name).split('.')[0]; return Object.hasOwn(OTHER, top) ? OTHER[top] : SAME.includes(top) ? top : ''; };

export default ctx => {
  const { call, say, attempt } = ctx, known = new Set([...SAME, ...Object.values(OTHER)]); let busy = false;
  const install = attempt(async name => {
    if (busy) return say('Something is still being installed.'); const line = await call('pipCommand', name); busy = true;
    try {
      const t = await ctx.inTerminal('Run', line); if (!t) return; say(`Installing ${name}…`); const mark = t.x.registerMarker(0); let idle = 0; const began = Date.now();
      while (ctx.terms.has(t.id) && idle < 4) { await new Promise(r => setTimeout(r, 300)); const now = await call('termBusy', t.id).catch(() => false); idle = now || Date.now() - began < 1500 ? 0 : idle + 1; }
      if (!ctx.terms.has(t.id)) return; const b = t.x.buffer.active; let text = ''; for (let y = Math.max(0, mark.line); y <= b.baseY + b.cursorY; y++) text += (b.getLine(y)?.translateToString(true) ?? '') + '\n';
      if (/Successfully installed|already satisfied/i.test(text)) { say(`${name} is installed. Run your program again.`); ctx.recheck?.(); } else say(`${name} wasn’t installed. The terminal says why.`, true);
    } finally { busy = false; }
  });
  ctx.installLibrary = install;
  return { commands: { install: attempt(async () => {
    const r = await ctx.ask({ title: 'Install a Python library', text: 'It is downloaded from PyPI, where Python libraries live.', fields: [{ label: 'Name', hint: 'pandas' }], yes: 'Install', check: n => /^[A-Za-z0-9][\w.-]{0,80}$/.test(n) ? '' : 'That isn’t the name of a library.' }); if (!r) return;
    const name = library(r[0]) || r[0]; if (!known.has(name) && !await call('confirm', `Install ${name}?`, 'Tinker doesn’t know this library. Check the spelling: some harmful ones have names very close to popular ones.', 'Install', false)) return; await install(name);
  }) }, names: [['Install a Python Library…', 'install']] };
};
