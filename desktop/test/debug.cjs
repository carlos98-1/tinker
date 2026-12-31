const {go}=require('./lib.cjs'),fs=require('fs'),{execSync}=require('child_process');
const src='def add(a, b):\n    total = a + b\n    return total\n\nfor i in range(3):\n    x = add(i, 10)\n    print(x)\n';
go('debug',d=>{fs.writeFileSync(d+'/loop.py',src);fs.writeFileSync(d+'/bad.py','x = 1\ny = x / 0\n')},async h=>{const {p,ok}=h;
await h.file('loop.py');await p.waitForSelector('#editor .cm-line');await p.locator('.cm-bp .cm-gutterElement').nth(1).click();ok('dot',await p.locator('.cm-bp .on').count()===1);
await h.cmd('debug');const at=()=>p.locator('.cm-stopped').innerText({timeout:300}).catch(()=>'');ok('stops at breakpoint',await h.until(async()=>/total = a/.test(await at())),[await at(),await h.term()]);
await p.click('[data-d=n]');ok('next line',await h.until(async()=>/return total/.test(await at())),[await at(),await h.term()]);await p.click('[data-d=v]');ok('variables',await h.seen(/'total': 10/),await h.term());await h.shot('debug');
await p.click('[data-d=c]');ok('continue',await h.until(async()=>/total = a/.test(await at())),await at());await p.click('[data-d=c]');await h.sleep(500);await p.click('[data-d=c]');ok('finishes',await h.until(async()=>!await p.locator('#dbg').isVisible(),8000),await h.term());ok('highlight gone',await at()==='');
await h.cmd('debug');await h.until(async()=>/total = a/.test(await at()));await p.click('[data-d=q]');ok('stop button',await h.until(async()=>!await p.locator('#dbg').isVisible(),8000),await h.term());
for(let i=0;i<4;i++){await h.cmd('debug');ok('again '+i,await h.until(async()=>/total = a/.test(await at())),[await at(),await h.term()]);await p.click('[data-d=q]');ok('ended '+i,await h.until(async()=>!await p.locator('#dbg').isVisible()),await h.term())}
await h.file('bad.py');await h.cmd('debug');ok('stops at crash',await h.until(async()=>/x \/ 0/.test(await at())),[await at(),await h.term()]);await p.click('[data-d=c]');ok('ends after crash',await h.until(async()=>!await p.locator('#dbg').isVisible(),8000),await h.term());
});
