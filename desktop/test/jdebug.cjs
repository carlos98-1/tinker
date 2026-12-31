// The Java debugger: stopping, stepping, variables, typing, errors, and starting again and again.
const {go}=require('./lib.cjs'),fs=require('fs'),cp=require('child_process'),path=require('path');
const main=`package app;

import java.util.*;

public class Main {
    static int count = 0;

    public static void main(String[] args) {
        Scanner in = new Scanner(System.in);
        List<Integer> nums = new ArrayList<>(List.of(3, 5, 8));
        Map<String, Integer> ages = new HashMap<>();
        ages.put("a", 1);
        // a comment, so a dot here means the next line
        Dog dog = new Dog("Rex", 3);
        int[] big = new int[100000];
        for (int n : nums) {
            count += n;
        }
        System.out.println("total " + count);
        nums.forEach(n -> {
            int twice = n * 2;
            System.out.println(twice);
        });
        String name = in.nextLine();
        dog.rename(name);
        System.out.println("bye " + dog.name);
    }
}
`;
const dog=`package app;

public class Dog {
    String name;
    private int age;
    Dog friend = this;

    Dog(String name, int age) {
        this.name = name;
        this.age = age;
    }

    void rename(String to) {
        String old = name;
        name = to;
    }

    @Override public String toString() { while (true) { } }
}
`;
const crash=`public class Crash {
    static int divide(int a, int b) {
        return a / b;
    }
    public static void main(String[] args) {
        System.out.println("start");
        try {
            divide(4, 0);
        } finally {
            System.out.println("tidy");
        }
    }
}
`;
const loop='import java.util.Scanner;\npublic class Loop {\n    public static void main(String[] args) {\n        int x = 1;\n        System.out.println("type");\n        new Scanner(System.in).nextLine();\n        System.exit(3);\n    }\n}\n';
// Java programs started by this test. Nothing else may be looking at the same folder.
const left=()=>cp.execSync('ps -axo pid=,command=').toString().split('\n').filter(l=>/bin\/java|^\s*\d+ java /.test(l)&&(l.includes(process.env.TMPDIR)||l.includes('debug.args')||l.includes('/tk-')));
delete process.env.JAVA_TOOL_OPTIONS;delete process.env._JAVA_OPTIONS;
const own=fs.mkdtempSync(require('os').tmpdir()+'/tj-');process.env.TMPDIR=own;
go('jdebug',d=>{fs.mkdirSync(d+'/src/app',{recursive:true});fs.writeFileSync(d+'/src/app/Main.java',main);fs.writeFileSync(d+'/src/app/Dog.java',dog);fs.writeFileSync(d+'/Crash.java',crash);fs.writeFileSync(d+'/Loop.java',loop);fs.writeFileSync(d+'/Bad.java','public class Bad {\n    public static void main(String[] a) {\n        int x = "no";\n    }\n}\n')},async h=>{const {p,ok}=h;
const at=()=>p.locator('.cm-stopped').innerText({timeout:300}).catch(()=>''),stops=re=>h.until(async()=>re.test(await at())),bar=()=>p.locator('#dbg').isVisible(),gone=t=>h.until(async()=>!await bar(),t);
const val=n=>p.locator('.vp-tree .vp-row',{has:p.locator(`.vp-name b:text-is("${n}")`)}).first().locator('.vp-value').innerText({timeout:300}).catch(()=>null),is=(n,v)=>h.until(async()=>await val(n)===v,5000);
const dot=async n=>{await h.cmd('goLine');await p.fill('#p-input',''+n);await p.keyboard.press('Enter');const y=await p.locator('.cm-lineNumbers .cm-gutterElement',{hasText:new RegExp('^'+n+'$')}).last().boundingBox(),x=await p.locator('.cm-bp').boundingBox();await p.mouse.click(x.x+7,y.y+y.height/2)},key=k=>p.click(`[data-d=${k}]`);
const openFile=async f=>{await h.cmd('quickOpen');await p.fill('#p-input',f);await h.until(async()=>(await p.locator('#p-list li').first().innerText()).startsWith(f));await p.keyboard.press('Enter');await h.until(async()=>(await p.locator('.tab.on .name').innerText())===f)};
await openFile('Main.java');await dot(13);await dot(14);
await h.cmd('debug');ok('a dot on a comment stops at the next line',await h.until(async()=>/Dog dog = new/.test(await at()),25000),[await at(),await h.term(),await h.msg()]);
ok('list',await is('nums','[3, 5, 8]'),await val('nums'));ok('map',await is('ages','{a=1}'),await val('ages'));ok('static',await is('Main.count','0'));ok('command is short',/javac -g -d \S+ -sourcepath src src\/app\/Main.java && java @\S+ app.Main/.test((await h.term()).replace(/\n/g,'')),await h.term());ok('no listening line',!/Listening/.test(await h.term()));
await h.shot('jdebug-retro');
await key('s');ok('step in opens the other file',await stops(/^\s*(Dog\(String|Dog friend)/),await at());ok('call stack',await h.until(async()=>/new Dog[\s\S]*Main\.main/.test(await p.locator('.vp-stack').innerText())),await p.locator('.vp-stack').innerText());
ok('this is open',await h.until(async()=>await val('age')==='0'),await val('age'));
await p.locator('.vp-stack button').nth(1).click();ok('click a frame',await stops(/Dog dog/)&&await is('nums','[3, 5, 8]'),await at());
await key('r');ok('step out',await stops(/Dog dog/),await at());await key('n');ok('next line',await stops(/int\[\] big/),await at());ok('object by its fields, not toString',/^Dog \{name=Rex, age=3, friend=Dog/.test(await val('dog')||''),await val('dog'));ok('new variable is highlighted',await p.locator('.vp-row.changed',{hasText:'dog'}).count()===1);
await p.locator('.vp-row',{hasText:'dog'}).first().locator('.tw').click();ok('open an object',await is('age','3'));
await key('n');await stops(/for \(int/);ok('huge array is cut short',/^\[0, 0.*…\] +\(100000 items\)$/.test(await val('big')||''),await val('big'));
await dot(17);await key('c');ok('a dot added while running',await stops(/count \+= n/),await at());await key('n');ok('changed value highlighted',await h.until(async()=>await p.locator('.vp-row.changed',{hasText:'Main.count'}).count()===1&&await val('Main.count')==='3'),await val('Main.count'));
await h.cmd('themeDark');await h.sleep(300);await h.shot('jdebug-dark');await h.cmd('themeLight');await h.sleep(300);await h.shot('jdebug-light');await h.cmd('themeRetro');
await key('c');await stops(/count \+= n/);await is('Main.count','3');await dot(17);await dot(19);await key('c');ok('a dot taken away while running',await stops(/println\("total/),[await at(),await val('Main.count')]);
await key('s');ok('step in stays out of Java itself',await stops(/nums.forEach/),await at());await dot(21);await key('c');ok('inside a lambda',await stops(/int twice/),await at());await key('n');await stops(/println\(twice/);ok('lambda variables',await is('twice','6'),await val('twice'));await dot(21);await key('r');
ok('step out of a lambda',await stops(/in.nextLine/),await at());
await key('n');await h.until(async()=>await p.locator('#vars.busy').count()===1);ok('says it is running',/type in the terminal/.test(await p.locator('.vp-note').innerText()));await p.keyboard.type('Fido\n');ok('typing reaches Scanner',await stops(/dog.rename/)&&await h.until(async()=>/"Fido"/.test(await p.locator('.vp-tree').innerText())),[await at(),await val('name'),await h.term()]);
await key('c');ok('finishes',await gone(8000)&&await h.seen(/bye Fido/),await h.term());ok('panel gone',!await p.locator('#vars').isVisible());
await h.file('Crash.java');await openFile('Crash.java');await h.cmd('debug');ok('no dots: first line of main, other files’ dots don’t count',await stops(/println\("start/),[await at(),await h.term()]);
await key('c');ok('stops where the error was thrown',await stops(/divide\(4, 0\)|a \/ b/),await at());ok('error named',await h.until(async()=>/ArithmeticException: \/ by zero/.test(await p.locator('.vp-note').innerText())&&/ArithmeticException/.test(await h.msg())),[await p.locator('.vp-note').innerText(),await h.msg()]);await h.shot('jdebug-error');await key('c');ok('ends after an error',await gone(8000)&&await h.seen(/Exception in thread/),await h.term());
await openFile('Bad.java');await h.cmd('debug');ok('compiler message',await h.seen(/incompatible types/),await h.term());ok('no debug bar when it won’t compile',!await bar());
await openFile('Loop.java');for(let i=0;i<5;i++){await h.cmd('debug');ok('again '+i,await stops(/int x = 1/),[await at(),await h.term(),await h.msg()]);if(i%2){await key('c');await h.until(async()=>await p.locator('#vars.busy').count()===1)}await key('q');ok('ended '+i,await gone(),await h.term())}
ok('one Debug terminal',await p.locator('#term-tabs>div').count()===1,await p.locator('#term-tabs').innerText());
await h.cmd('debug');await stops(/int x/);await key('c');await h.until(async()=>await p.locator('#vars.busy').count()===1);await p.keyboard.type('x\n');ok('System.exit ends it',await gone(),await h.term());
ok('nothing left running',await h.until(async()=>left().length===0,5000),left());
await h.cmd('debug');ok('stopped once more',await stops(/int x/),await h.term());await h.cmd('closeFolder');ok('closing the folder ends it',await h.until(async()=>left().length===0,6000)&&await gone(),left());
}).finally(()=>{const l=left();console.log(l.length?'jdebug: FAIL processes left '+l:'jdebug: ok   clean');fs.rmSync(own,{recursive:true,force:true})});
