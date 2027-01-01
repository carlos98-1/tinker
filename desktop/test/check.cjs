const {go}=require('./lib.cjs'),fs=require('fs');
const M=b=>`public class Main {\n    public static void main(String[] args) {\n${b}\n    }\n}\n`;
go('check',d=>{
fs.writeFileSync(d+'/a.py','import helper\nimport nosuchlib\n\nwords = ["one", "two"]\ns = "h\u00e9\ud83d\ude00"; q = nope\nprint(helper.shout("x"), s, q)\n');
fs.writeFileSync(d+'/helper.py','class Cat:\n    """A small cat."""\n    def purr(self, times: int) -> str:\n        """Purrs quietly."""\n        return "r" * times\n\ndef shout(text):\n    """Makes it loud."""\n    return text.upper()\n');
fs.writeFileSync(d+'/Dog.java','/** A good dog. */\r\npublic class Dog {\r\n    /** Barks loudly. */\r\n    public String bark(int times) { return "woof"; }\r\n}\r\n');
fs.writeFileSync(d+'/Main.java',M('        String s = "h\u00e9\ud83d\ude00"; int n = s;\n        Dog d = new Dog();\n        System.out.println(d.bark(2) + n);'));
fs.mkdirSync(d+'/src/shop',{recursive:true});fs.writeFileSync(d+'/src/shop/Item.java','package shop;\n\npublic class Item {\n    public int price = 3;\n}\n');fs.writeFileSync(d+'/src/shop/Till.java','package shop;\n\npublic class Till {\n    int total(Item i) { return i.price; }\n}\n');
fs.writeFileSync(d+'/notes.txt','hello');
},async h=>{const {p,ok,proj}=h;const mod=process.platform==='darwin'?'Meta':'Control';
const under=()=>p.evaluate(()=>[...document.querySelectorAll('.cm-lintRange')].map(e=>(e.className.includes('error')?'E:':'W:')+e.textContent));
const foot=()=>p.locator('#problems').innerText({timeout:500}).catch(()=>'');const has=async(re,t=12000)=>h.until(async()=>re.test((await under()).join('|')),t);
const clean=(t=9000)=>h.until(async()=>(await under()).length===0&&/No problems/.test(await foot()),t);
const options=()=>p.evaluate(()=>[...document.querySelectorAll('.cm-tooltip-autocomplete li')].map(l=>l.innerText.replace(/\n/g,' ')));
const end=async()=>{await p.keyboard.press(process.platform==='darwin'?'Meta+ArrowDown':'Control+End')};
const caret=()=>p.locator('#where').innerText();const word=t=>p.locator('.cm-line span,.cm-line',{hasText:t}).last();
const at=(text,n=0,off=0)=>p.evaluate(([text,n,off])=>{let k=0;for(const l of document.querySelectorAll('.cm-line'))for(let i=-1;(i=l.textContent.indexOf(text,i+1))>=0;){if(k++<n)continue;const w=document.createTreeWalker(l,4);let left=i+off;for(let x;x=w.nextNode();left-=x.data.length)if(left<x.data.length){const r=document.createRange();r.setStart(x,left);r.setEnd(x,left+1);const b=r.getBoundingClientRect();return{x:b.left+b.width/2,y:b.top+b.height/2}}}throw new Error('not shown: '+text)},[text,n,off]);
const tip=async(text,n,off)=>{const b=await at(text,n,off);await p.mouse.move(5,300);await p.mouse.move(b.x-1,b.y);await p.mouse.move(b.x,b.y);let t='';await h.until(async()=>(t=await p.locator('.cm-tooltip-hover').innerText({timeout:200}).catch(()=>'')),4000);return t};
// ---- Python
let t0=Date.now();await h.file('a.py');ok('py underlines',await has(/E:nope/),[await under(),await foot()]);console.log('py first',Date.now()-t0);
ok('py exact range and amber import',(await under()).join()==='W:nosuchlib,E:nope',await under());ok('count',/2 problems/.test(await foot()),await foot());ok('gutter',await p.locator('.cm-lineNumbers .line-error').innerText()==='5');
let t=await tip('nope',0,1);ok('hover message',/doesn’t exist yet/.test(t),t);await h.shot('check-py-hover');
t=await tip('shout');ok('hover type and doc',/shout\(/.test(t)&&/Makes it loud/.test(t),t);await p.mouse.move(5,300);
await p.click('#problems');ok('list',await p.locator('#problem-list button').count()===2,await p.locator('#problem-list').innerText());ok('pip help',/pip install nosuchlib/.test(await p.locator('#problem-list').innerText()));await h.shot('check-list');
await p.locator('#problem-list button',{hasText:'nope'}).click();ok('jump',/Ln : 5 +Col : 17/.test(await caret()),await caret());
await end();await p.keyboard.type('words.app');ok('py members',await h.until(async()=>(await options())[0]?.includes('append')),await options());await h.until(async()=>/append/.test(await p.locator('.cm-completionInfo').innerText({timeout:200}).catch(()=>'')),3000);await h.shot('check-py-complete');
await p.keyboard.press('Enter');ok('py picked',/words\.append$/m.test(await h.text()),await h.text());await p.keyboard.type('(1)\nhelper.Cat().');ok('py own class',await h.until(async()=>(await options()).some(o=>/purr/.test(o))),await options());await p.keyboard.press('Escape');
await p.keyboard.type('purr(2)\n');await h.until(async()=>/nope/.test((await under()).join()));const b=await at('shout');await p.keyboard.down(mod);await p.mouse.move(b.x,b.y);await p.mouse.click(b.x,b.y);await p.keyboard.up(mod);ok('cmd click goes there',await h.until(async()=>/helper\.py/.test(await p.locator('.tab.on').innerText())&&/Ln : 7 +Col : 5/.test(await caret())),await caret());
// what is typed in one tab counts in another, before it is saved
await h.write('class Cat:\n    pass\n');await p.locator('.tab .name',{hasText:'a.py'}).click();ok('py unsaved text used',await has(/shout/),await under());
await h.write('def f(n):\n    return n\n\nfor i in range(3):\n    total = f(i)\nprint(total)\nname = input()\nif name == "x":\n    print("hi " + name)\n');ok('py correct code is quiet',await clean(),[await under(),await foot()]);
await h.write('x = 5\nif x = 3:\n    print("a" + 1)\n');ok('py plain syntax',await has(/E:=/),await under());
await h.write('def f():\n    return');await p.keyboard.type(' (1');const quick=await (async()=>{await h.sleep(500);return under()})();ok('no nagging mid word',quick.length===0,quick);
// ---- Java
t0=Date.now();await h.file('Main.java');ok('java underlines',await has(/E:s/,20000),[await under(),await foot()]);console.log('java first',Date.now()-t0);ok('java exact',(await under()).join()==='E:s',await under());
t=await tip('= s;',0,2);ok('java message',/This is a String, but an int is needed/.test(t),t);await h.shot('check-java-hover');
t=await tip('bark');ok('java hover',/String Dog\.bark\(int times\)/.test(t)&&/Barks loudly/.test(t),t);await p.mouse.move(5,300);
await p.mouse.click(...Object.values(await at('bark',0,1)));await h.cmd('definition');ok('java F12',await h.until(async()=>/Dog/.test(await p.locator('.tab.on').innerText())&&/Ln : 4 +Col : 19/.test(await caret())),await caret());
await h.write('public class Dog {\n    public String growl(int times) { return "grr"; }\n}\n');await p.locator('.tab .name',{hasText:'Main.java'}).click();ok('java unsaved text used',await has(/E:d\.bark/),await under());ok('java count',/problems/.test(await foot()),await foot());
await h.write(M('        Dog d = new Dog();\n        String s = "abc";'));ok('java clean',await clean(),[await under(),await foot()]);
await p.mouse.click(...Object.values(await at('"abc"',0,3)));await p.keyboard.press('End');await p.keyboard.type('\nd.');ok('java own members',await h.until(async()=>(await options()).some(o=>/growl.*\(int times\) : String/.test(o))),await options());await h.shot('check-java-complete');
await p.keyboard.type('gr');await h.until(async()=>(await options())[0]?.startsWith('growl'));await h.sleep(120);await p.keyboard.press('Enter');await p.keyboard.type('3);');ok('java picked',/d\.growl\(3\);$/m.test(await h.text()),await h.text());
await p.keyboard.type('\nArrayL');ok('java import offered',await h.until(async()=>(await options()).some(o=>/^ArrayList\s*java\.util/.test(o))),await options());await h.sleep(120);await p.keyboard.press('Enter');ok('java import added',/^import java\.util\.ArrayList;/.test(await h.text())&&/^        ArrayList$/m.test(await h.text()),await h.text());
await p.keyboard.type('<String> list = new ArrayList<>();\nsou');ok('shortcut once',await h.until(async()=>(await options()).filter(o=>/^sout/.test(o)).length===1),await options());await h.sleep(120);await p.keyboard.press('Enter');await p.keyboard.type('list.');ok('members in brackets',await h.until(async()=>(await options()).some(o=>/^size\b/.test(o))),await options());await h.until(async()=>false,900);ok('quiet while half typed',(await under()).length===0,await under());ok('then says so',await has(/E:/,5000),await under());
await p.keyboard.press('Escape');await h.write(M('        int x = 3\n        Scanner in = new Scanner(System.in);\n        if (args[0] == "a") { }'));ok('java several',await has(/E:3\|E:Scanner\|E:Scanner\|W:args/),await under());
t=await tip('Scanner');await h.shot('check-java-import');await p.locator('.cm-diagnosticAction').first().click();ok('import button',await h.until(async()=>/^import java\.util\.Scanner;/.test(await h.text())),await h.text());
// packages, and a class changed on disk by something else
await p.locator('#files .open',{hasText:'src'}).click();await p.locator('#files .open',{hasText:'shop'}).click();await h.file('Till.java');await h.until(async()=>/Till/.test(await p.locator('.tab.on').innerText())&&/class Till/.test(await h.text()));ok('package',!await has(/./,1500),await under());fs.writeFileSync(proj+'/src/shop/Item.java','package shop;\n\npublic class Item {\n    public int cost = 3;\n}\n');ok('change on disk noticed',await has(/E:i\.price/),await under());
// quick switching, closing, plain files
for(let i=0;i<4;i++)for(const n of ['a.py','Main.java','helper.py','Till.java'])await p.locator('.tab .name',{hasText:n}).click();ok('right marks after switching',await has(/^E:i\.price$/),await under());
await h.file('notes.txt');ok('nothing in a text file',(await under()).length===0);
await h.dialog(2);for(const n of ['Main.java','Till.java','Dog.java'])await p.getByLabel('Close '+(n==='Till.java'?n:n)).click();await p.locator('.tab .name',{hasText:'a.py'}).click();ok('closed files leave the count',await h.until(async()=>!/Main|Till/.test(await p.evaluate(()=>{document.querySelector('#problems').click();const t=document.querySelector('#problem-list').innerText;document.querySelector('#problems').click();return t}))));
});
