// With UPDATE_FROM (a folder made by update-fixture.sh) this really replaces the installed app. Otherwise a stand-in installer is used.
const fs=require('fs'),os=require('os'),cp=require('child_process'),crypto=require('crypto');const real=process.env.UPDATE_FROM;
const from=real||fs.mkdtempSync(os.tmpdir()+'/tk up-');
if(!real){const s='#!/bin/bash\nif [ -e "'+from+'/fail" ]; then echo; echo "Tinker was not installed: the download failed." >&2; exit 1; fi\nsleep 1\necho READY\nwhile kill -0 "$TINKER_PID" 2>/dev/null; do sleep 0.2; done\ntouch "'+from+'/swapped"\n';fs.writeFileSync(from+'/install.sh',s);fs.writeFileSync(from+'/fail','');
fs.writeFileSync(from+'/version.json',JSON.stringify({version:'9.9.9',news:['<b>New</b> thing'],installer:crypto.createHash('sha256').update(s).digest('hex')}));process.env.TINKER_UPDATE_TEST='1'}
process.env.TINKER_FROM='file://'+encodeURI(from);
const {go}=require('./lib.cjs');
go('update',d=>fs.writeFileSync(d+'/a.py','x = 1\n'),async h=>{const {p,ok}=h;
ok('offers it',await h.until(()=>p.locator('#update').isVisible()));await p.click('#update');ok('says what is new',/9\.9\.9/.test(await p.locator('#up').innerText())&&(real||/<b>New<\/b>/.test(await p.locator('#up').innerText())),await p.locator('#up').innerText());await h.shot('update');
if(!real){await p.click('#up-yes');ok('failure is explained',await h.until(async()=>/download failed/.test(await p.locator('#up p').innerText())),await p.locator('#up p').innerText());ok('shows the command',await p.locator('#up code').isVisible());await h.shot('update-failed');fs.rmSync(from+'/fail')}
await p.click('#up-yes');await p.locator('#up .small').click();await h.file('a.py');await h.write('x = 2\n');ok('can keep working',/x = 2/.test(await h.text()));
ok('gets ready',await h.until(async()=>/Restart/.test(await p.locator('#update').innerText()),90000),await p.locator('#up p').textContent());
await p.click('#update');await h.shot('update-ready');await h.dialog(1);await p.click('#up-yes');await h.sleep(600);ok('cancel keeps it open',await p.locator('.tab.dirty').count()===1);
await h.dialog(2);await p.click('#update');const proc=h.app.process();await p.click('#up-yes');ok('closes',await h.until(()=>proc.exitCode!==null||proc.signalCode!==null,15000));
if(real){const v=()=>{try{return cp.execSync('/usr/libexec/PlistBuddy -c "Print CFBundleShortVersionString" /Applications/Tinker.app/Contents/Info.plist',{stdio:'pipe'}).toString().trim()}catch{return ''}};
ok('new copy in place',await h.until(()=>v()==='9.9.9',60000),v());const up=()=>cp.spawnSync('pgrep',['-f','/Applications/Tinker.app/Contents/MacOS/Tinker']).stdout.toString().trim();ok('opens again',await h.until(()=>up(),20000));await h.sleep(2000);ok('stays open',!!up());ok('signature is good',cp.spawnSync('codesign',['--verify','--deep','--strict','/Applications/Tinker.app']).status===0);ok('nothing left behind',!fs.readdirSync('/Applications').some(f=>f.startsWith('.Tinker')));for(const n of up().split('\n').filter(Boolean))process.kill(+n)}
else ok('installer finishes after it closes',await h.until(()=>fs.existsSync(from+'/swapped')));
});
