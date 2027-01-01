const {go}=require('./lib.cjs'),fs=require('fs'),cp=require('child_process');
const put=(d,o)=>{for(const[f,t]of Object.entries(o)){fs.mkdirSync(require('path').dirname(d+'/'+f),{recursive:true});fs.writeFileSync(d+'/'+f,t)}};
const calc='def add(a, b):\n    return a - b\n\ndef greet(n):\n    return "Hello, " + n + "!"\n\ndef broken():\n    return [][3]\n';
const pyt=`import unittest
from calc import add, greet, broken

class TestCalc(unittest.TestCase):
    def test_zero(self):
        print("printed by zero")
        self.assertEqual(add(0, 0), 0)

    def test_add(self):
        self.assertEqual(add(6, 2), 8)

    def test_greet(self):
        self.assertEqual(greet("Ana"), "Hello, Anna!")

    def test_broken(self):
        broken()

    @unittest.skip("not ready")
    def test_later(self):
        pass
`;
const java={'src/main/java/shop/Till.java':'package shop;\n\npublic class Till {\n    public static int total(int... xs) {\n        int t = 1;\n        for (int x : xs) t += x;\n        return t;\n    }\n}\n',
'src/test/java/shop/TillTest.java':`package shop;

import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class TillTest {
    @Test
    void adds() {
        System.out.println("in java");
        assertEquals(5, Till.total(2, 3));
    }

    @Test
    void positive() {
        assertTrue(Till.total(1) > 0);
    }
}
`};
const hasJava=()=>{if(process.env.JAVA_HOME&&fs.existsSync(process.env.JAVA_HOME+'/bin/javac'))return true;try{return /\d/.test(cp.execSync(process.platform==='darwin'?'/usr/libexec/java_home -F -v 11+ 2>/dev/null':'javac -version 2>&1').toString())}catch{return false}};
(async()=>{
await go('tests',d=>put(d,{'calc.py':calc,'test_calc.py':pyt,'my tests/test_loop.py':'import unittest\n\nclass TestLoop(unittest.TestCase):\n    def test_forever(self):\n        while True:\n            pass\n'}),async h=>{const {p,ok}=h;
const row=t=>p.locator('#t-tree .open',{hasText:t}).first(),label=t=>row(t).getAttribute('aria-label',{timeout:400}).catch(()=>''),sum=()=>p.locator('#t-sum').innerText(),is=(t,re,ms=15000)=>h.until(async()=>re.test(await label(t)),ms),info=()=>p.locator('#t-info').innerText({timeout:400}).catch(()=>'');
const doneRun=()=>h.until(async()=>!await p.locator('#t-head button',{hasText:'Stop'}).isVisible(),20000);
await h.file('test_calc.py');await p.waitForSelector('#editor .cm-line');
ok('marks beside the tests',await h.until(async()=>await p.locator('.cm-tests .t-sign').count()===6),await p.locator('.cm-tests .t-sign').count());
ok('no marks in other files',await(async()=>{await h.file('calc.py');await h.until(async()=>/def add/.test(await h.text()));return await p.locator('.cm-tests .t-sign').count()===0})());
await h.cmd('tests');ok('lists the tests',await h.until(async()=>/6 tests/.test(await sum())),await sum());ok('tree',await row('test_calc.py').isVisible()&&await row('TestCalc').isVisible()&&await row('test_add').isVisible());
await p.locator('#t-tree .node',{hasText:'TestCalc'}).first().hover();await p.locator('#t-tree button[aria-label="Run TestCalc"]').click();await h.until(async()=>/skipped/.test(await sum()),20000);await doneRun();
ok('summary',/1 passed, 3 failed, 1 skipped/.test(await sum()),await sum());ok('passed',/passed/.test(await label('test_zero')),await label('test_zero'));ok('skipped',/skipped/.test(await label('test_later')));
await row('test_add').click();ok('says what was expected',await h.until(async()=>/Expected 8 but got 4/.test(await info())),await info());
ok('opens the failing line',await h.until(async()=>/assertEqual\(add\(6/.test(await p.locator('.cm-activeLine').innerText({timeout:300}).catch(()=>''))),await p.locator('.cm-activeLine').allInnerTexts());
ok('note on the line',await p.locator('.t-note',{hasText:'Expected 8 but got 4'}).count()===1,await p.locator('.t-note').allInnerTexts());
ok('marks coloured',await p.locator('.cm-tests .t-failed').count()===4&&await p.locator('.cm-tests .t-passed').count()===1,[await p.locator('.cm-tests .t-failed').count(),await p.locator('.cm-tests .t-passed').count()]);await h.shot('tests-retro');
await row('test_greet').click();ok('shows the difference',await h.until(async()=>await p.locator('#t-info mark').count()===2),await info());await h.shot('tests-diff');
await row('test_broken').click();ok('crash',await h.until(async()=>/IndexError[^]*calc\.py, line 8/.test(await info())),await info());await row('test_zero').click();ok('printed text',await h.until(async()=>/printed by zero/.test(await info())),await info());
await h.cmd('themeDark');await row('test_greet').click();await h.sleep(300);await h.shot('tests-dark');await h.cmd('themeLight');await h.sleep(300);await h.shot('tests-light');await h.cmd('themeRetro');
// Put the code right without saving it: running saves it first.
await h.cmd('files');await h.file('calc.py');await h.until(async()=>/def add/.test(await h.text()));await h.write(calc.replace('a - b','a + b'));await h.cmd('testsFailed');await h.until(async()=>/2 failed/.test(await sum()));await doneRun();ok('run failed, after saving',/passed/.test(await label('test_add')),[await label('test_add'),await sum()]);
await h.cmd('files');await h.file('test_calc.py');await p.locator('.cm-line',{hasText:'printed by zero'}).click();await h.cmd('testHere');await h.cmd('tests');ok('test at the cursor',await is('test_zero',/passed/),await label('test_zero'));await doneRun();ok('only counts that one',await h.until(async()=>/Tests: 1 passed\.$/.test(await h.msg())),await h.msg());
// An endless test
await p.locator('#t-tree .node',{hasText:'test_forever'}).first().hover();await p.locator('#t-tree button[aria-label="Run test_forever"]').click();ok('running',await is('test_forever',/running/),await label('test_forever'));
await p.locator('#t-head button',{hasText:'Stop'}).click();ok('stops',await doneRun()&&/not run/.test(await label('test_forever')),await label('test_forever'));
// A new test file
await h.cmd('files');await h.file('calc.py');await h.cmd('newTest');await p.waitForSelector('dialog[open] input');const name=await p.locator('dialog[open] input').first().inputValue();ok('suggested name taken is noticed',name==='test_calc.py',name);await p.locator('dialog[open] input').first().fill('test_more.py');await p.keyboard.press('Enter');
ok('new test file',await h.until(async()=>/class TestCalc[^]*Arrange/.test(await h.text())&&fs.existsSync(h.proj+'/test_more.py')),await h.text());
});
if(hasJava())await go('tests java',d=>put(d,java),async h=>{const {p,ok}=h;const label=t=>p.locator('#t-tree .open',{hasText:t}).first().getAttribute('aria-label',{timeout:400}).catch(()=>'');
await h.cmd('files');await h.cmd('tests');await p.locator('#t-tree .open',{hasText:'adds'}).first().waitFor();await p.evaluate(()=>0);await h.cmd('testsAll');ok('java runs',await h.until(async()=>/failed/.test(await label('adds')),45000),[await label('adds'),await h.msg()]);ok('java passes',await h.until(async()=>/passed/.test(await label('positive'))),await label('positive'));
ok('java words',await h.until(async()=>/Expected 5 but got 6[^]*TillTest\.java, line 10[^]*in java/.test(await p.locator('#t-info').innerText({timeout:300}).catch(()=>''))),await p.locator('#t-info').innerText({timeout:300}).catch(()=>''));
await p.locator('#t-tree .open',{hasText:'adds'}).first().click();await p.waitForSelector('#editor .cm-line');await h.sleep(300);await h.shot('tests-java');
ok('note in a file opened later',await p.locator('.t-note',{hasText:'Expected 5 but got 6'}).count()===1);
await h.write(java['src/test/java/shop/TillTest.java'].replace('assertEquals(5,','assertEquals(6,'));await h.cmd('run');ok('Run runs the tests of a JUnit file',await h.until(async()=>/passed/.test(await label('adds')),30000),[await label('adds'),await h.msg()]);
await h.write(java['src/test/java/shop/TillTest.java'].replace('Till.total(1) > 0','Till.sum(1) > 0'));await h.cmd('testsAll');
ok('compile error in words',await h.until(async()=>/couldn’t run/.test(await p.locator('#t-info').innerText({timeout:300}).catch(()=>'')),30000),[await p.locator('#t-info').innerText({timeout:300}).catch(()=>''),await h.msg()]);await h.shot('tests-compile');
ok('checking knows JUnit',await h.until(async()=>(await p.locator('.cm-lintRange-error').allInnerTexts()).join()==='Till.sum',30000),await p.locator('.cm-lintRange-error').allInnerTexts());
await p.locator('.cm-line',{hasText:'Till.sum'}).click();await p.keyboard.press('End');await p.keyboard.press('Enter');await p.keyboard.type('assertEq');ok('suggests assertEquals',await h.until(async()=>/assertEquals/.test((await p.locator('.cm-tooltip-autocomplete').allInnerTexts()).join()),15000));
});else console.log('tests java: '+(process.env.CI?'FAIL':'skipped,')+' no JDK here');
})();
