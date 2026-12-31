// VENV can name a Python environment with matplotlib and pandas. Without it, the terminal's own python3 is used.
const {go}=require('./lib.cjs'),fs=require('fs'),os=require('os'),path=require('path');
const left=()=>fs.readdirSync(os.tmpdir()).filter(n=>n.startsWith('tinker-charts-'));let mine='';
go('charts',d=>{if(process.env.VENV)for(const f of ['.bash_profile','.zprofile'])fs.writeFileSync(path.dirname(d)+'/home/'+f,`export PATH="${process.env.VENV}/bin:$PATH"\n`);
fs.writeFileSync(d+'/two.py','import matplotlib.pyplot as plt\nplt.plot([1, 3, 2])\nplt.title("Sales/week")\nplt.savefig("saved.png")\nplt.figure("Second")\nplt.bar(["a", "b"], [1, 2])\nplt.show()\nprint("went", "on", plt.get_fignums())\n');
fs.writeFileSync(d+'/pan.py','import pandas as pd, matplotlib.pyplot as plt\npd.DataFrame({"x": [1, 2, 3], "y": [3, 5, 4]}).plot(title="From pandas")\nplt.show()\nprint("pandas", "ok")\n');
fs.writeFileSync(d+'/move.py','import matplotlib.pyplot as plt\nfrom matplotlib.animation import FuncAnimation\nfig, ax = plt.subplots()\nax.set_xlim(0, 20); ax.set_ylim(0, 20)\nl, = ax.plot([], [])\ndef step(i):\n    l.set_data(range(i), range(i)); return l,\na = FuncAnimation(fig, step, frames=20, blit=True)\nplt.show()\nplt.ion(); plt.figure("Live")\nfor i in range(12):\n    plt.cla(); plt.plot(range(i + 2)); plt.pause(.02)\nprint("moved", "on")\n');
fs.writeFileSync(d+'/own.py','import matplotlib\nmatplotlib.use("Agg")\nimport matplotlib.pyplot as plt\nplt.plot([1]); plt.show()\nprint("own", plt.get_backend().lower())\n');
fs.writeFileSync(d+'/plain.py','import os, sys\nprint("plain", [k for k in os.environ if "MPL" in k], [m for m in sys.modules if "tinker" in m or "json" in m])\n');
fs.writeFileSync(d+'/lack.py','raise ModuleNotFoundError("No module named \'matplotlib\'")\n')},async h=>{const {p,ok,proj,app}=h;
const run=async n=>{await h.file(n);await h.until(async()=>(await p.locator('.tab.on').innerText()).includes(n));await h.cmd('run')},on=()=>p.locator('.tab.on').innerText(),thumbs=()=>p.locator('.ch-strip button').count();
await run('plain.py');ok('plain program untouched',await h.seen(/plain \[\] \[\]/,20000),await h.term());
await run('lack.py');ok('how to install',await h.until(async()=>/python3 -m pip install matplotlib/.test(await h.msg()),15000),[await h.msg(),await h.term()]);
await p.keyboard.type('clear; python3 -c "import matplotlib, pandas; print(\'has\', \'it\')" || echo has "not"\n');await h.seen(/has (it|not)/,60000);
if(!/has it/.test(await h.term())){console.log('charts: skipped: the python3 in the terminal has no matplotlib and pandas');return}
mine=left().find(n=>n.includes('-'+app.process().pid+'-'))||'';
await run('two.py');ok('chart arrives',await h.until(async()=>/Charts/.test(await on())&&await thumbs()===2,60000),await h.term());ok('program goes on',await h.seen(/went on \[\]/),await h.term());ok('savefig untouched',fs.existsSync(proj+'/saved.png'));
ok('newest is large',await h.until(async()=>await p.locator('.ch .dt-bar b').innerText()==='Second')&&await p.locator('.pic-stage img').evaluate(i=>i.naturalWidth>600));ok('terminal keeps the cursor',await p.evaluate(()=>!!document.activeElement.closest('#terms')));await h.shot('charts');
await p.locator('.ch-strip button').first().click();ok('earlier one',await h.until(async()=>/^Sales\/week/.test(await p.locator('.ch .dt-bar b').innerText())));
await p.locator('.ch .small',{hasText:'Copy'}).click();ok('copied',await h.until(()=>app.evaluate(({clipboard})=>clipboard.has('image/png'))));
await app.evaluate(({dialog},to)=>{dialog.showSaveDialog=async(w,o)=>{global.asked=o.defaultPath;return{canceled:false,filePath:to}}},proj+'/kept.png');await p.locator('.ch .small',{hasText:'Save as'}).click();ok('saved',await h.until(()=>fs.existsSync(proj+'/kept.png')&&fs.readFileSync(proj+'/kept.png').length>5000)&&/Sales week\.png$/.test(await app.evaluate(()=>global.asked)));
await run('pan.py');ok('pandas, a new run',await h.until(async()=>await p.locator('.ch .dt-bar b').innerText().catch(()=>'')==='From pandas'&&!await p.locator('.ch-strip').isVisible(),40000),await h.term());
ok('run again from the chart',await p.locator('#run').isEnabled());await h.seen(/pandas ok/,20000);await p.keyboard.type('clear\n');await h.until(async()=>!/pandas/.test(await h.term()));await h.cmd('run');ok('ran again',await h.seen(/pandas ok/,40000),await h.term());
await run('move.py');ok('animation and live chart',await h.seen(/moved on/,40000)&&await h.until(async()=>await thumbs()===2),[await h.term(),await thumbs()]);await p.locator('.ch-strip button').first().click();ok('one moment',/animation/.test(await p.locator('.ch .dt-tally').innerText()));await h.cmd('themeDark');await h.sleep(300);await h.shot('charts-dark');await h.cmd('themeRetro');
await run('own.py');ok('own choice kept',await h.seen(/own agg/,30000),await h.term());ok('no chart from it',/own\.py/.test(await on()),[await on(),await p.locator('.ch .dt-bar').innerText({timeout:500}).catch(()=>''),await h.term()]);
await p.keyboard.type('clear; PYTHONPATH=/tmp python3 -c "import matplotlib.pyplot as p; print(\'other\', \'path\')"\n');ok('another PYTHONPATH is safe',await h.seen(/other path/,30000),await h.term());
await h.cmd('charts');await p.locator('.ch .small',{hasText:'Clear'}).click();ok('cleared',await p.locator('.ch-none').isVisible());
await h.until(()=>mine&&fs.readdirSync(os.tmpdir()+'/'+mine).length===0);ok('nothing left in the folder',mine&&fs.readdirSync(os.tmpdir()+'/'+mine).length===0,mine);
}).then(()=>{if(mine)console.log('charts:',fs.existsSync(os.tmpdir()+'/'+mine)?'FAIL':'ok  ','folder removed')});
