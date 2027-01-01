const {go}=require('./lib.cjs'),fs=require('fs');
go('prompt',d=>fs.writeFileSync(d+'/a.py','print("ran")\n'),async h=>{const {p,ok}=h;await h.file('a.py');await h.until(async()=>/ran/.test(await h.text()));await h.cmd('run');await h.seen(/^ran$/m);
await p.locator('#panel .xterm-helper-textarea').last().focus();await p.keyboard.type("PROMPT_COMMAND='for ((i=0;i<250000;i++)); do :; done'\n");await h.sleep(2500);

const count=async()=>((await h.term()).match(/^ran$/mg)||[]).length;for(let i=0;i<3;i++){const c=await count();await h.cmd('run');await h.until(async()=>await count()===c+1)}
await h.sleep(900);const t=await h.term();ok('typed only at a prompt',!/^python3 a\.py/m.test(t),t);
fs.writeFileSync(h.proj+'/a.py','got = input()\nprint("got", got)\n');await h.sleep(500);await h.cmd('run');await h.cmd('run');await h.sleep(3500);const u=await h.term();ok('Run twice does not answer the program',!/got python3/.test(u),u);ok('two runs, two terminals',await p.locator('#terms button, #term-tabs button, .term-tab').count()>=2)});
