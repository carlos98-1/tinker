const {go}=require('./lib.cjs'),fs=require('fs');
go('classes',d=>{fs.mkdirSync(d+'/zoo');fs.writeFileSync(d+'/zoo/Animal.java',`package zoo;
import java.util.*;
public abstract class Animal implements Pet, Comparable<Animal> {
    private static int made = 0;
    protected String name;
    private List<Toy> toys = new ArrayList<>();
    public Animal(String name) { this.name = name; }
    public abstract String sound();
    public int compareTo(Animal o) { int local = 1; return local; }
    static class Tag { int id; }
}
`);fs.writeFileSync(d+'/zoo/Dog.java','package zoo;\n\npublic class Dog extends Animal {\n    Size size;\n    public Dog(String n) { super(n); }\n    public String sound() { return "Woof"; }\n}\nenum Size { SMALL, BIG }\n');fs.writeFileSync(d+'/zoo/Pet.java','package zoo;\ninterface Pet { String sound(); }\n');fs.writeFileSync(d+'/zoo/Toy.java','package zoo;\nrecord Toy(String label, int price) {}\n');
fs.writeFileSync(d+'/bank.py',`from abc import ABC, abstractmethod


class Account(ABC):
    rate = 0.1

    def __init__(self, owner: "Person", start=0):
        self.owner = owner
        self._balance = start
        self.log = []

    @abstractmethod
    def fee(self) -> float: ...

    @staticmethod
    def check(n: int): return n > 0


class Saver(Account):
    def fee(self): return 0


class Person:
    def __init__(self, name):
        self.name = "x"
`);fs.writeFileSync(d+'/plain.txt','x')},async h=>{const {p,ok}=h;
const words=n=>p.locator(`[data-box="${n}"]`).evaluate(g=>[...g.querySelectorAll('text')].map(t=>t.textContent).join(' | ')).catch(()=>''),count=()=>p.locator('[data-box]').count();
await h.cmd('classes');ok('draws every class',await h.until(async()=>await count()===9),await count());
ok('an abstract class',await words('zoo/Animal.java#Animal')==='«abstract» | Animal | - made: int | # name: String | - toys: List<Toy> | + Animal(name: String) | + sound(): String | + compareTo(o: Animal): int',await words('zoo/Animal.java#Animal'));ok('an interface',await words('zoo/Pet.java#Pet')==='«interface» | Pet | + sound(): String',await words('zoo/Pet.java#Pet'));ok('an enum',await words('zoo/Dog.java#Size')==='«enumeration» | Size | SMALL | BIG',await words('zoo/Dog.java#Size'));ok('a record',await words('zoo/Toy.java#Toy')==='«record» | Toy | - label: String | - price: int',await words('zoo/Toy.java#Toy'));ok('a class in a class',await words('zoo/Animal.java#Animal.Tag')==='Animal.Tag | ~ id: int',await words('zoo/Animal.java#Animal.Tag'));
ok('Python',await words('bank.py#Account')==='«abstract» | Account | + rate: float | + owner: Person | # _balance | + log: list | + __init__(owner: Person, start) | + fee(): float | + check(n: int)',await words('bank.py#Account'));
ok('links',await p.locator('.dg-view svg > path').count()===12,await p.locator('.dg-view svg > path').count());ok('dashed for implements',await p.locator('.dg-view svg > path[stroke-dasharray]').count()===1);ok('parents on top',(await p.locator('[data-box="zoo/Animal.java#Animal"]').boundingBox()).y<(await p.locator('[data-box="zoo/Dog.java#Dog"]').boundingBox()).y);await h.shot('classes');
{const w=()=>p.locator('.dg-view svg').evaluate(s=>s.clientWidth),a=await w();await p.getByTitle('Bigger',{exact:true}).click();const b=await w();await p.getByTitle('Fit the window').click();ok('zooms',b>a*1.2&&await w()===a,[a,b,await w()])}await p.getByLabel('Methods').uncheck();ok('methods can be hidden',await h.until(async()=>await words('zoo/Dog.java#Dog')==='Dog | ~ size: Size'),await words('zoo/Dog.java#Dog'));await p.getByLabel('Methods').check();
await p.locator('[data-box="zoo/Dog.java#Dog"]').dblclick({position:{x:30,y:12}});ok('double-click opens it',await h.until(async()=>/class Dog/.test(await h.text())),await h.text());
await p.locator('.cm-content').click();await p.keyboard.press('ControlOrMeta+End');await p.keyboard.insertText('class Puppy extends Dog {}\n');await h.cmd('save');await h.cmd('classes');ok('follows your changes',await h.until(async()=>await count()===10),await count());
await h.cmd('closeTab');await h.file('bank.py');await h.until(async()=>/class Person/.test(await h.text()));await h.cmd('classes');await p.locator('.dg-pane select').selectOption('bank.py');ok('only one file',await h.until(async()=>await count()===3));await h.cmd('themeDark');await h.sleep(200);await h.shot('classes-dark');
});
