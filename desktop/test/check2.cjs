// The awkward moments: a helper that dies, renames, other folders, changes tabs, and what is left running afterwards.
const {go}=require('./lib.cjs'),fs=require('fs'),{execFileSync}=require('child_process');
const bad='public class Main {\n    public static void main(String[] args) {\n        int n = "x";\n    }\n}\n';
const helpers=()=>execFileSync('ps',['-axo','pid=,ppid=,command=']).toString().split('\n').map(l=>l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(m=>m&&/Check\.java|pyright-langserver/.test(m[3])&&!/\bps\b/.test(m[3]));
go('check2',d=>{const g=(...a)=>execFileSync('git',['-c','user.name=a','-c','user.email=a@b.c',...a],{cwd:d});
fs.writeFileSync(d+'/Main.java',bad);fs.writeFileSync(d+'/a.py','x = 1\nprint(x)\n');fs.writeFileSync(d+'/json.py','open("ran.txt", "w").write("yes")\n');g('init','-q');g('add','-A');g('commit','-qm','one');fs.writeFileSync(d+'/Main.java',bad.replace('"x"','"changed"'));
fs.mkdirSync(d+'/../other one');fs.writeFileSync(d+'/../other one/b.py','print(oops)\n');fs.writeFileSync(d+'/../data-state','');},async h=>{const {p,ok,proj}=h;
const under=()=>p.evaluate(()=>[...document.querySelectorAll('.cm-lintRange')].map(e=>e.textContent).join('|'));const has=(s,t=15000)=>h.until(async()=>await under()===s,t);
const mine=()=>{const kids=new Set([String(h.app.process().pid)]);const all=execFileSync('ps',['-axo','pid=,ppid=']).toString().trim().split('\n').map(l=>l.trim().split(/\s+/));for(let n=-1;n!==kids.size;){n=kids.size;for(const[a,b]of all)if(kids.has(b))kids.add(a)}return helpers().filter(m=>kids.has(m[1]))};
await h.file('Main.java');ok('java',await has('"changed"'),await under());await h.file('a.py');await h.write('print(nope)\n');ok('python',await has('nope'),await under());ok('two helpers',mine().length===2,mine());
ok('project files are not run',!fs.existsSync(proj+'/ran.txt')&&!fs.existsSync('/ran.txt'));
for(const m of mine())process.kill(+m[1],'SIGKILL');await h.until(()=>mine().length===0,2000);await h.write('print(again)\n');ok('python back after a crash',await has('again'),[await under(),mine()]);
await p.locator('.tab .name',{hasText:'Main.java'}).click();await h.write(bad.replace('"x"','"later"'));ok('java back after a crash',await has('"later"'),[await under(),mine()]);
// a changes tab shows the same file but is never checked
await h.cmd('git');await p.locator('#git .open',{hasText:'Main.java'}).click();ok('changes tab',await h.until(async()=>/changes/.test(await p.locator('.tab.on').innerText())));await h.sleep(900);ok('changes tab has no marks',await under()==='',await under());ok('no count for it',!/Checking/.test(await p.locator('#problems').innerText({timeout:300}).catch(()=>'')));
await p.locator('.tab .name',{hasText:'Main.java'}).first().click();ok('marks still there',await has('"later"'));
// renaming keeps the unsaved text, and a public class in the wrong file is a real mistake
await h.cmd('files');const row=p.locator('#files .node',{hasText:'Main.java'});await row.hover();await row.locator('.act',{hasText:'Rename'}).click();await p.locator('#ask-fields input').fill('Other.java');await p.click('#ask-yes');ok('renamed',await has('public class Main {|"later"')||/Main/.test(await under()),await under());
// another folder starts afresh
await h.dialog(2);const other=fs.realpathSync(proj+'/../other one');await h.app.evaluate(({dialog},d)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[d]})},other);await h.cmd('openFolder');await h.file('b.py');ok('other folder',await has('oops'),await under());ok('old helpers gone',await h.until(()=>mine().length===1),mine());
await p.click('#problems');ok('only this folder in the list',await p.locator('#problem-list button').count()===1);
const before=mine().map(m=>m[1]);await h.app.evaluate(({app})=>{app.exit(0)}).catch(()=>{});ok('nothing left running',await h.until(()=>!helpers().some(m=>before.includes(m[1])),8000),helpers());
});
