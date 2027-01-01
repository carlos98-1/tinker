const {go}=require('./lib.cjs'),fs=require('fs');
go('watch',d=>{fs.writeFileSync(d+'/deep.py','def deep(n):\n    return deep(n + 1)\ndeep(0)\n');fs.writeFileSync(d+'/find.py',`def find(nums, want):
    lo, hi = 0, len(nums) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if nums[mid] == want:
            return mid
        if nums[mid] < want:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1


class Dog:
    def __init__(self, name):
        self.name = name


ages = {"Tom": 3}
grid = [[1, 2], [3, 4]]
rex = Dog("Rex")
numbers = [2, 5, 8, 12]
same = numbers
same.append(20)
who = input("Who? ")
print("hi", who)
print(find(numbers, 12))
print(numbers[9])
`);fs.writeFileSync(d+'/Main.java',`public class Main {
    static int fact(int n) {
        if (n <= 1) return 1;
        return n * fact(n - 1);
    }
    public static void main(String[] args) {
        int[] nums = {5, 2, 9};
        for (int i = 0; i < nums.length; i++) {
            nums[i] = nums[i] + 1;
        }
        System.out.println(fact(3));
    }
}
`);fs.writeFileSync(d+'/long.py','n = 0\nwhile n < 100000:\n    n += 1\nprint("end")\n');fs.writeFileSync(d+'/typo.py','def f(:\n')},async h=>{const {p,ok}=h;
const note=()=>p.locator('.w-note').innerText(),vars=async()=>(await p.locator('.w-vars').innerText()).replace(/\s+/g,' '),count=()=>p.locator('.w-count').innerText(),step=n=>p.locator('.w-bar input').evaluate((e,n)=>{e.value=n;e.dispatchEvent(new Event('input'))},n);
await h.file('find.py');await h.until(async()=>/def find/.test(await h.text()));ok('a button for it',await p.locator('#watch').isVisible());await p.locator('#watch').click();
ok('input still works',await h.seen(/Who\?/,20000));await h.sleep(300);await p.keyboard.type('Sam\n');ok('opens when it is done',await h.until(async()=>await p.locator('.watch').isVisible(),15000),await h.term());
const total=+(await count()).match(/of (\d+)/)[1];ok('starts at the first line',/^Step 1 of/.test(await count())&&/Line 19 is about to run/.test(await note()),[await count(),await note()]);
await p.keyboard.press('ArrowRight');ok('a dictionary',/ages dict, 1 entry 'Tom' 3/.test(await vars()),await vars());await p.keyboard.press('ArrowRight');await p.keyboard.press('ArrowRight');ok('goes into calls',/Dog\.__init__/.test(await vars())&&/waiting at line 21/.test(await vars()),await vars());
let found=-1;for(let i=0;i<total;i++){await step(i);if(/mid 2 /.test(await vars()+' ')){found=i;break}}ok('draws the search',found>0&&await p.locator('.w-cell.here em').allInnerTexts().then(t=>t.some(x=>/mid/.test(x))&&t.some(x=>/lo/.test(x))),[found,await vars()]);ok('marks what changed',/^2$/.test(await p.locator('.w-val.new').first().innerText()));ok('same list, not a copy',/same as numbers|same as nums/.test(await vars()),await vars());await h.shot('watch-retro');
ok('shows output so far',/Who\? Sam\nhi Sam/.test(await p.locator('.w-out').innerText())&&!/^3$/m.test(await p.locator('.w-out').innerText()),await p.locator('.w-out').innerText());
await p.locator('.watch').focus();await p.keyboard.press('End');ok('ends at the crash',/stopped here\. IndexError: list index out of range/.test(await note())&&await p.locator('.w-code .w-bad').innerText()==='print(numbers[9])',await note());ok('nothing after it',await p.getByRole('button',{name:'Next step (right arrow)'}).isDisabled());
await p.keyboard.press('ArrowLeft');ok('goes back',!/stopped here/.test(await note()));await p.keyboard.press('Home');ok('to the start',/^Step 1 /.test(await count()));
await p.locator('.w-bar select').selectOption('Fast');await p.keyboard.press('Home');await p.locator('.w-play').click();ok('plays',await h.until(async()=>+(await count()).match(/\d+/)[0]>4));await p.locator('.w-play').click();const c=await count();await h.sleep(600);ok('pauses',c===await count());
await h.cmd('themeDark');await step(found);await h.sleep(300);await h.shot('watch-dark');await h.cmd('closeTab');
await h.file('Main.java');await h.until(async()=>/class Main/.test(await h.text()));await h.cmd('watch');const j=await h.until(async()=>await p.locator('.watch').isVisible(),40000);ok('Java too',j,await h.term());
if(j){ok('from the start of main',/Line 7 is about to run/.test(await note()),await note());await p.locator('.watch').focus();for(let i=0;i<3;i++)await p.keyboard.press('ArrowRight');ok('an array with its place',/nums int\[\], 3 items 0 6 ▲ i 1 2 2 9/.test(await vars()),await vars());await p.keyboard.press('End');ok('runs to the end',/then the program is finished/.test(await note())&&/^6$/m.test(await p.locator('.w-out').innerText()),[await note(),await p.locator('.w-out').innerText()]);
const n=+(await count()).match(/of (\d+)/)[1];let back=false;for(let i=n-1;i>0&&!back;i--){await step(i);back=/fact gives back 2\./.test(await note())}ok('says what a method gives back',back)}
await h.cmd('closeTab');await h.file('long.py');await h.until(async()=>/while n/.test(await h.text()));await h.cmd('watch');ok('a long one',await h.until(async()=>await p.locator('.watch').isVisible(),25000));await p.locator('.watch').focus();await p.keyboard.press('End');ok('says it is only the start',/first 1,000 steps/.test(await note()),await note());ok('the program carried on',await h.seen(/^end$/m));
await h.cmd('closeTab');await h.file('deep.py');await h.until(async()=>/def deep/.test(await h.text()));await h.cmd('watch');ok('going round for ever',await h.until(async()=>await p.locator('.watch').isVisible(),25000)&&/RecursionError/.test(await h.term())&&!/tinker_watch\.py"/.test(await h.term()),await h.term());
await h.cmd('closeTab');await h.file('typo.py');await h.until(async()=>/def f/.test(await h.text()));await h.cmd('watch');ok('a typing mistake',await h.until(async()=>/nothing to watch/.test(await h.msg()),15000)&&/SyntaxError/.test(await h.term()),[await h.msg(),await h.term()]);
});
