const {go}=require('./lib.cjs'),fs=require('fs'),path=require('path');let root;
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FABJADveWkH6oAAAAAElFTkSuQmCC','base64');
go('preview',d=>{root=d;fs.mkdirSync(d+'/img');fs.writeFileSync(d+'/img/red dot.png',PNG);fs.writeFileSync(d+'/report.md',`# My report

It costs $5 and $10, and $E = mc^2$ holds. Snake_case_words stay.

$$
\\frac{a_1}{b_2} = \\sum_{i=1}^{n} x_i
$$

\`\`\`python
def f(x): return "hi"
\`\`\`

| Name | Score |
|------|------:|
| Tom  | 12 |

- [x] done
- [ ] not done

![A dot](img/red%20dot.png) ![Spy](https://example.com/spy.png) <script>window.bad=1</script><b onclick="window.bad=1">bold</b>

$\\notacommand{$

[code](app.py) [bottom](#the-end) [bad](javascript:alert(1)) [gone](nope.md)

${'para\n\n'.repeat(60)}## The end
`);fs.writeFileSync(d+'/app.py','import nosuch\n\n\ndef add(a, b):\n    """Adds."""\n    return a + b  # sum\n');fs.writeFileSync(d+'/lack.py','import cowsay\nprint(cowsay.__name__, "works")\n');
fs.writeFileSync(d+'/maths.ipynb',JSON.stringify({cells:[{cell_type:'markdown',metadata:{},source:['# Sums\n','Here $x^2$ and \\begin{align} a &= b \\\\ c &= d \\end{align}\n','![dot](img/red%20dot.png)\n','\n```python\nreturn 1\n```\n']},{cell_type:'code',metadata:{},execution_count:1,outputs:[{output_type:'stream',name:'stdout',text:['42\n']}],source:['print(42)']}],metadata:{},nbformat:4,nbformat_minor:4}));
for(const f of ['.bash_profile','.zprofile'])fs.appendFileSync(path.dirname(d)+'/home/'+f,'\nexport PIP_USER=1 PIP_BREAK_SYSTEM_PACKAGES=1 PIP_DISABLE_PIP_VERSION_CHECK=1\n')},async h=>{const {p,ok}=h;h.blocked=/^Executing inline event handler violates/;
const words=n=>{try{return require('child_process').execFileSync('pdftotext',['-layout',root+'/'+n,'-']).toString()}catch{return null}};      // only where pdftotext is installed
const side=()=>p.locator('#preview').innerText().catch(()=>''),saveTo=n=>h.app.evaluate(({dialog},to)=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:to})},root+'/'+n),pdf=async n=>{await saveTo(n);await h.cmd('pdf');const r=await h.until(async()=>fs.existsSync(root+'/'+n)&&fs.statSync(root+'/'+n).size>3000&&fs.readFileSync(root+'/'+n).subarray(0,5).toString()==='%PDF-',15000);if(r&&process.env.SHOTS)fs.copyFileSync(root+'/'+n,process.env.SHOTS+'/'+n);return r};
await h.file('report.md');ok('a preview beside it',await h.until(async()=>/My report/.test(await side())));const t=await side();ok('prices are not maths',/costs \$5 and \$10/.test(t)&&/Snake_case_words/.test(t),t.slice(0,200));ok('formulas',await p.locator('#preview math').count()===2&&await p.locator('#preview mfrac').count()===1,await p.locator('#preview math').count());ok('a broken formula says so',await p.locator('#preview .n-badsum').count()===1);
ok('table and ticks',await p.locator('#preview td').count()===2&&/☑\s*done/.test(t)&&/☐\s*not done/.test(t),t);ok('coloured code',await p.locator('#preview .p-k').first().innerText()==='def');ok('pictures from the project',await h.until(async()=>await p.locator('#preview img').count()===1&&await p.locator('#preview img').evaluate(i=>i.naturalWidth)===10));ok('not from the internet',/\[Picture: Spy\]/.test(t)&&await p.evaluate(()=>window.bad===undefined));await h.shot('preview-retro');
await p.locator('.cm-content').click();await p.keyboard.press('ControlOrMeta+Home');await p.keyboard.press('End');await p.keyboard.type(' two');ok('follows typing',await h.until(async()=>/My report two/.test(await side())));
ok('a PDF',await pdf('report.pdf'),await h.msg());await h.cmd('themeDark');await h.sleep(200);await h.shot('preview-dark');await h.cmd('preview');ok('can be hidden',await p.locator('#preview').count()===0&&/^Preview$/.test(await p.locator('#preview-button').innerText()));await h.cmd('preview');
await h.file('app.py');await h.file('report.md');await h.until(async()=>await p.locator('#preview').count()===1);await h.cmd('beside');await h.sleep(300);ok('makes room for two files',await p.locator('#preview').count()===0&&await p.locator('#halves .half-name:visible').count()===2,[await p.locator('#preview').count(),await p.locator('#halves .half-name:visible').count()]);await h.cmd('preview');ok('and says why',/Close one of the two/.test(await h.msg()),await h.msg());await h.cmd('beside');ok('then comes back',await h.until(async()=>await p.locator('#preview').count()===1));
{const go=t=>p.locator('#preview a',{hasText:t}).click();ok('unsafe links do nothing',await p.locator('#preview a[href],#preview a[data-to]').count()===3);await go('bottom');ok('links to a heading',await h.until(async()=>await p.locator('#preview').evaluate(e=>e.scrollTop)>100));await go('gone');ok('a link to nowhere',await h.until(async()=>/no nope\.md/.test(await h.msg())),await h.msg());await go('code');ok('links to a file',await h.until(async()=>/app\.py/.test(await p.locator('.tab.on').innerText())))}
await h.file('app.py');ok('only for Markdown',await h.until(async()=>/import nosuch/.test(await h.text())&&await p.locator('#preview').count()===0));await h.app.evaluate(({dialog})=>{dialog.showSaveDialog=async()=>({canceled:false,filePath:'/no/such/place/x.pdf'})});await h.cmd('pdf');ok('a PDF that can’t be saved says so',await h.until(async()=>/couldn|can’t|could not|no such/i.test(await h.msg())),await h.msg());await h.app.evaluate(({dialog})=>{dialog.showSaveDialog=async()=>({canceled:true})});await h.cmd('pdf');await h.sleep(500);ok('Cancel is quiet',!/Saved/.test(await h.msg()));ok('code as a PDF',await pdf('code.pdf'));{const w=words('code.pdf');if(w!==null)ok('with line numbers',/app\.py[\s\S]*6\s+return a \+ b\s+# sum/.test(w),w)}
await h.file('maths.ipynb');ok('maths in notebooks',await h.until(async()=>await p.locator('.notebook math').count()===2&&await p.locator('.notebook .n-read img').evaluate(i=>i.naturalWidth).catch(()=>0)===10),await p.locator('.notebook math').count());ok('coloured code in its text',await p.locator('.notebook .p-k').count()===1);ok('a notebook as a PDF',await pdf('notebook.pdf'));{const w=words('notebook.pdf');if(w!==null)ok('with its code and results',/print\(42\)\s+42/.test(w)&&/return 1/.test(w)&&!/undefined/.test(w),w)}
await h.file('lack.py');await h.until(async()=>/cowsay/.test(await h.text()));await h.cmd('run');ok('misses a library',await h.until(async()=>/ModuleNotFoundError/.test(await p.locator('#robot').innerText().catch(()=>'')),20000),await h.term());await h.cmd('explain');const b=p.getByRole('button',{name:'Install cowsay'});ok('offers to install it',await h.until(async()=>await b.isVisible()));await b.click();ok('installs it',await h.until(async()=>/cowsay is installed/.test(await h.msg()),45000),[await h.msg(),await h.term()]);await h.cmd('run');ok('and it works',await h.seen(/cowsay works/,15000),await h.term());
await h.file('app.py');await h.until(async()=>/nosuch/.test(await h.text()));await h.cmd('run');await h.until(async()=>/ModuleNotFoundError/.test(await p.locator('#robot').innerText().catch(()=>'')),15000);await h.cmd('explain');ok('never offers names it doesn’t know',await p.locator('#tutor').isVisible()&&await p.locator('#tutor button',{hasText:'Install'}).count()===0);
});
