const {go}=require('./lib.cjs'),fs=require('fs');let root;
go('revise',d=>{root=d;fs.mkdirSync(d+'/ai');fs.writeFileSync(d+'/plain.md','# Nothing here\n\nCost: 5. A::b is C++.\n\n```\nx :: y\nQ: no\nA: no\n```\n')},async h=>{const {p,ok}=h,T=()=>p.locator('.rv-in').innerText().catch(()=>''),left=()=>p.locator('.rv-left').innerText(),key=k=>p.keyboard.press(k);
await h.until(async()=>await p.locator('.node',{hasText:'plain.md'}).count()===1);await h.cmd('revise');ok('no cards yet',await h.until(async()=>/No cards yet/.test(await T())),await T());
fs.writeFileSync(root+'/ai/search.md',`# Search

**Q:** What does $h(n)$ stand for?
**A:** The heuristic: the *estimated* cost to the goal.

It never counts this line.

Q: What does this print?
\`\`\`python
# Q: not a question
print(1 :: 2)
\`\`\`
A: Two things:

- an error
- nothing else

1. Q: Which is uninformed?
   A. A*
   B. BFS
   A: BFS

## Words
- frontier :: nodes waiting to be looked at
admissible :: never over-estimates
frontier :: a second copy
`);await h.cmd('revise');ok('finds the cards',await h.until(async()=>/5 to go/.test(await left())),await left());
const answers={'stand for':/estimated cost to the goal\.$/,'this print':/an error\s+nothing else$/,uninformed:/BFS\s+BFS$/,frontier:/waiting to be looked at/,admissible:/never over/};let maths=null,code=null,right=0;const body=()=>p.locator('.rv-card').innerText();
for(let i=0;i<5;i++){const q=await body(),k=Object.keys(answers).find(k=>q.includes(k));if(k==='stand for')maths=await p.locator('.rv-card math').count()===1;if(k==='this print')code=/Q: not a question/.test(q)&&await h.until(async()=>await p.locator('.rv-card pre .p-k, .rv-card pre .p-f, .rv-card pre .p-c').count()>0);if(Object.values(answers).some(a=>a.test(q.trim())))right=-9;await key('Space');const a=(await body()).trim();if(k&&answers[k].test(a))right++;else console.log('card',k,JSON.stringify(a));if(i===1)await h.shot('revise-retro');await key(i===0?'1':'2');if(i===0)ok('not yet puts it back',/5 to go/.test(await left()),await left())}
ok('answers belong to their questions',right===5,right);ok('maths and code on cards',maths!==false&&code!==false&&(maths||code),[maths,code]);ok('the missed one again',/1 to go/.test(await left()),await left());await key('Enter');await key('2');ok('done',await h.until(async()=>/All done/.test(await T())&&/You knew 5 cards/.test(await T())&&/tomorrow/.test(await T())),await T());
await h.cmd('closeTab');await h.cmd('revise');ok('remembers',await h.until(async()=>/Nothing to go over today/.test(await T())),await T());await p.evaluate(()=>{const k=Object.keys(localStorage).find(k=>k.startsWith('cards:')),s=JSON.parse(localStorage.getItem(k));for(const c of Object.values(s))c.due-=1;localStorage.setItem(k,JSON.stringify(s))});await h.cmd('closeTab');await h.cmd('revise');ok('back the next day',await h.until(async()=>/5 to go/.test(await left())));for(let i=0;i<5;i++){await key('Space');await key('2')}ok('then later',/in 3 days/.test(await T()),await T());
await p.getByRole('button',{name:'Go over all of them anyway'}).click();ok('or all of them anyway',/5 to go/.test(await left()));await h.cmd('themeDark');await key('Space');await h.sleep(200);await h.shot('revise-dark');await p.getByRole('button',{name:'Edit'}).click();ok('edit goes to the card',await h.until(async()=>/search\.md/.test(await p.locator('.tab.on').innerText())&&!/(Line|Ln : )\s?1\b/.test(await p.locator('#where').innerText())),await p.locator('#where').innerText());
});
