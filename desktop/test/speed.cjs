const {go}=require('./lib.cjs'),fs=require('fs');
go('speed',d=>fs.writeFileSync(d+'/algos.py',`name = input("Who? ")
def bubble(nums):
    for i in range(len(nums)):
        for j in range(len(nums) - 1 - i):
            if nums[j] > nums[j + 1]:
                nums[j], nums[j + 1] = nums[j + 1], nums[j]
    return nums

def unique(items):
    seen = []
    for v in items:
        if v not in seen:
            seen.append(v)
    return seen

def search(nums, target):
    lo, hi = 0, len(nums) - 1
    while lo <= hi:
        mid = (lo + hi) // 2
        if nums[mid] == target:
            return mid
        if nums[mid] < target:
            lo = mid + 1
        else:
            hi = mid - 1
    return -1

def broken(a):
    return a + nope

def stuck(n):
    while True:
        pass

def fib(n, memo={}):
    if n not in memo:
        memo[n] = n if n < 2 else fib(n - 1) + fib(n - 2)
    return memo[n]

def nothing():
    return 1

print("the program itself never runs here")
`)||fs.writeFileSync(d+'/bad.py','def f(:\n'),async h=>{const {p,ok}=h,out=()=>p.locator('.sp-out').innerText().catch(()=>''),pick=n=>p.getByLabel('Function').selectOption(n),measure=()=>p.getByRole('button',{name:'Measure'}).click(),big=re=>h.until(async()=>re.test(await out()),28000);
await h.file('algos.py');await h.until(async()=>/bubble/.test(await h.text()));await h.cmd('speed');ok('opens',await h.until(async()=>await p.locator('.sp').isVisible()),await h.msg());ok('guesses the input',await p.getByLabel('What nums is').inputValue()==='list');await pick('bubble');await measure();ok('bubble sort',await big(/O\(n²\)/),await out());ok('a chart',await p.locator('.sp-dot').count()>8&&await p.locator('.sp-fit').count()===1);
const b=await p.locator('.sp-chart').boundingBox();await p.mouse.move(b.x+b.width*.9,b.y+90);ok('says what a dot is',/n = \d+: [\d,]+ steps/.test(await p.locator('.sp-tip').innerText()));await h.shot('speed-retro');
await pick('search');ok('the thing to find',await p.getByLabel('What target is').inputValue()==='missing');await p.getByLabel('What nums is').selectOption('sorted');await measure();ok('binary search',await big(/O\(log n\)/),await out());
await pick('unique');await measure();ok('hidden work',await big(/O\(n²\)/)&&/Something built in/.test(await out())&&await p.locator('.sp-chart').count()===2,await out());await h.cmd('themeDark');await h.sleep(200);await h.shot('speed-dark');
await pick('broken');await measure();ok('an error, explained',await big(/broken stopped with TypeError|NameError/),await out());await p.getByRole('button',{name:/Go to line 29/}).click();ok('goes to it',await h.until(async()=>/^algos\.py/.test(await p.locator('.tab.on').innerText())));await h.cmd('speed');await h.until(async()=>await p.getByLabel('Function').inputValue()==='broken');ok('starts with the function I am in',await p.getByLabel('Function').inputValue()==='broken');
await pick('stuck');await measure();ok('a loop that never ends',await big(/never ends/),await out());await pick('fib');await measure();ok('forgets answers between runs',await big(/O\(n\)/),await out());await p.getByLabel('What n is').selectOption('fixed');await measure();ok('nothing gets bigger',await big(/stays the same size/),await out());await pick('search');await p.getByLabel('What target is').selectOption('fixed');await p.getByLabel('Value of target').fill('hello there');await measure();ok('a value with no quotes',await big(/isn’t a value Python can read/),await out());await pick('nothing');ok('no input',/takes no input/.test(await out())&&await p.getByRole('button',{name:'Measure'}).isDisabled());await pick('unique');await measure();await h.sleep(1500);await p.getByRole('button',{name:'Stop',exact:true}).click();ok('can be stopped',await h.until(async()=>/Stopped/.test(await out())),await out());
await h.file('bad.py');await h.until(async()=>/def f/.test(await h.text()));await h.cmd('speed');ok('a typing mistake',await h.until(async()=>/typing mistake on line 1/.test(await h.msg())),await h.msg());
});
