// Drives the real app. EL is the program to start; APP is the app folder when EL is plain Electron.
const {_electron}=require('playwright');const fs=require('fs'),path=require('path'),os=require('os'),cp=require('child_process');
exports.go=async(name,setup,fn)=>{const d=fs.mkdtempSync(os.tmpdir()+'/tk-'),proj=d+'/my proj';fs.mkdirSync(proj);const home=d+'/home';fs.mkdirSync(home);setup?.(proj);
fs.mkdirSync(d+'/data');fs.writeFileSync(d+'/data/state.json',JSON.stringify({recent:[proj]}));
const app=await _electron.launch({executablePath:process.env.EL,args:process.env.APP?['--no-sandbox',process.env.APP]:[],env:{...process.env,TINKER_DATA:d+'/data',HOME:home,SHELL:process.platform==='darwin'?'/bin/zsh':'/bin/bash',GIT_CONFIG_GLOBAL:home+'/.gitconfig'}});
const proc=app.process();const p=await app.firstWindow();p.setDefaultTimeout(9000);const errs=[];p.on('pageerror',e=>errs.push(e.stack.slice(0,400)));p.on('console',m=>m.type()==='error'&&errs.push(m.text()));
const ok=(n,v,x)=>console.log(`${name}: ${v?'ok  ':'FAIL'} ${n}`,v?'':JSON.stringify(x)?.slice(0,700)??'');
const h={ok,app,p,proj,sleep:t=>new Promise(r=>setTimeout(r,t)),cmd:c=>app.evaluate(({BrowserWindow},c)=>BrowserWindow.getAllWindows()[0].webContents.send('command',c),c),
term:()=>p.evaluate(()=>[...document.querySelectorAll('#terms>div:not([hidden]) .xterm-rows>div')].map(r=>r.textContent.replace(/\u00a0/g,' ').trimEnd()).join('\n')),
until:async(f,t=9000)=>{const e=Date.now()+t;while(Date.now()<e){if(await f())return true;await h.sleep(120)}return false},
seen:(re,t)=>h.until(async()=>re.test(await h.term()),t),
dialog:n=>app.evaluate(({dialog},n)=>{dialog.showMessageBox=async()=>({response:n})},n),
file:n=>p.locator('#files .open',{hasText:n}).first().click(),
write:async t=>{await p.locator('.cm-content').click();await p.keyboard.press(process.platform==='darwin'?'Meta+a':'Control+a');await p.evaluate(t=>{const d=new DataTransfer();d.setData('text/plain',t);document.querySelector('.cm-content').dispatchEvent(new ClipboardEvent('paste',{clipboardData:d,bubbles:true,cancelable:true}))},t)},
shot:n=>p.screenshot({path:(process.env.SHOTS||os.tmpdir())+'/'+n+'.png'}),text:()=>p.locator('.cm-content').innerText(),msg:()=>p.locator('#msg').innerText()};
try{await p.locator('#w-recent button').first().click();await p.waitForSelector('#welcome',{state:'hidden'});await fn(h)}catch(e){ok('no crash',false,[e.message.slice(0,500),await h.msg().catch(()=>''),await h.term().catch(()=>'')]);await h.shot('fail-'+name).catch(()=>{})}
console.log(name,'errors',JSON.stringify(errs.filter(e=>!h.blocked?.test(e))));await h.dialog(2).catch(()=>{});await Promise.race([app.close(),h.sleep(4000)]);try{proc.kill("SIGKILL")}catch{}};
