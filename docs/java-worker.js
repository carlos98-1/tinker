var Q=new Map,Se=/.+:wasm-function\[[0-9]+]:0x([0-9a-f]+).*/;function G(n){let e=Q.get(n);return typeof e>"u"&&(e=new Function("return "+n+";"),Q.set(n,e)),e()}function Ae(n,e){new Function("value",n+" = value;")(e)}function X(n,e,o){let a={exports:null,userExports:e,stackDeobfuscator:null};return o||ke(n),je(n),Ie(n),_e(n,a),Ee(n),Oe(n,a,o),n.teavmMath=Math,{supplyExports(r){a.exports=r},supplyStackDeobfuscator(r){a.stackDeobfuscator=r}}}var M=Symbol("javaException"),ee=class extends Error{#e;[M];constructor(n,e){super(),this.#e=n,this[M]=e,n.exports["teavm.setJsException"](e,this)}get message(){let n=this.#e.exports["teavm.exceptionMessage"],e=this.#e.exports["teavm.stringToJs"],o=this.#e.exports["teavm.exceptionToString"];if(typeof e=="function"){if(typeof n=="function"){let a=n(this[M]);if(a!=null)return e(a)}if(typeof o=="function"){let a=o(this[M]);if(a!=null)return e(a)}}return"(could not fetch message)"}};function ke(n){n["wasm:js-string"]={fromCharCode:e=>String.fromCharCode(e),fromCharCodeArray:()=>{throw new Error("Not supported")},intoCharCodeArray:()=>{throw new Error("Not supported")},concat:(e,o)=>e+o,charCodeAt:(e,o)=>e.charCodeAt(o),length:e=>e.length,substring:(e,o,a)=>e.substring(o,a)}}function je(n){n.teavmDate={currentTimeMillis:()=>new Date().getTime(),dateToString:e=>new Date(e).toString(),getYear:e=>new Date(e).getFullYear(),setYear(e,o){let a=new Date(e);return a.setFullYear(o),a.getTime()},getMonth:e=>new Date(e).getMonth(),setMonth(e,o){let a=new Date(e);return a.setMonth(o),a.getTime()},getDate:e=>new Date(e).getDate(),setDate(e,o){let a=new Date(e);return a.setDate(o),a.getTime()},create:(e,o,a,r,s,l)=>new Date(e,o,a,r,s,l).getTime(),createFromUTC:(e,o,a,r,s,l)=>Date.UTC(e,o,a,r,s,l)}}function Ie(n){let e="",o="";n.teavmConsole={readStdin(){return-1},putcharStderr(a){a===10?(console.error(e),e=""):e+=String.fromCharCode(a)},putcharStdout(a){a===10?(console.log(o),o=""):o+=String.fromCharCode(a)}}}function N(n,e){return(n-1>>e)+1<<e}async function te(n,e,o,a){let r=e.memory??{},s=o?Ce(o):{},l=r.external,f=e.stack??2*(1<<20),c=s.dataSize??0,h=0;for(let x of a){let b=Te(x.wasmModule),v=b.memorySize??0,_=b.memoryAlignment??1,F=b.tableSize??0,$=b.tableAlignment??1;v>0&&(c=N(c,_),x.memoryOffset=c,c+=v),F>0&&(h=N(h,$),x.tableOffset=h,h+=F)}let u=-1,d=-1,y=-1;a.length>0&&(c=N(c,4),u=c,d=c,c+=f,c=N(c,4),y=c);let j=r.maxSize;c=N(c,8);let A=c;if(!l){let x=s.min??0;c+=x,c=Math.max(c,r.minSize??0);let b=r.shared??s.shared??!1;j??=(1<<31)-1|0;let v=Math.max(x,a.length===0?1:256),_=b?v:(j-1>>16)+1;l=new WebAssembly.Memory({shared:b,initial:v,maximum:_})}let I=h>0?new WebAssembly.Table({initial:h,element:"anyfunc"}):null;n.env={memory:l},n.teavmMemory={linearMemory(){return l.buffer},notifyHeapResized:r.onResize??function(){},heapOffset:new WebAssembly.Global({value:"i32",mutable:!1},A),maxSize:new WebAssembly.Global({value:"i32",mutable:!1},j)};let k={malloc:null,free:null,realloc:null};return await Promise.all(a.map(async({name:x,wasmModule:b,jsLoader:v,tableOffset:_,memoryOffset:F})=>{let $=await v({wasmMemory:l,instantiateWasm(J,D){J.env={memory:l,malloc:C=>k.malloc(C),free:C=>k.free(C),realloc:(C,H)=>k.realloc(C,H),__indirect_function_table:I,__memory_base:new WebAssembly.Global({value:"i32",mutable:!1},F??0),__table_base:new WebAssembly.Global({value:"i32",mutable:!1},_??0),__stack_pointer:new WebAssembly.Global({value:"i32",mutable:!0},u)},J["GOT.mem"]={__stack_low:new WebAssembly.Global({value:"i32",mutable:!0},d),__stack_high:new WebAssembly.Global({value:"i32",mutable:!0},y)},WebAssembly.instantiate(b,J).then(D)}}),E={};for(let{name:J,kind:D}of WebAssembly.Module.exports(b))if(D==="function"){let C=$["_"+J];typeof C=="function"&&(E[J]=C)}n[x]=E})),k}var Fe=class{ptr=0;array;constructor(n){this.array=n}readVarInt(){let n=0,e=0;for(;;){let o=this.array[this.ptr++];if(n|=(o&127)<<e,(o&128)===0)return n;e+=7}}};function Te(n){let e=WebAssembly.Module.customSections(n,"dylink.0");if(e.length!==1)return{};let o=new Fe(new Int8Array(e[0])),a={};for(;o.ptr<o.array.length;){let r=o.array[o.ptr++],s=o.ptr+o.readVarInt();r===1&&(a.memorySize=o.readVarInt(),a.memoryAlignment=o.readVarInt(),a.tableSize=o.readVarInt(),a.tableAlignment=o.readVarInt()),o.ptr=s}return a}function _e(n,e){let o=new FinalizationRegistry(r=>{let s=e.exports["teavm.reportGarbageCollectedValue"];typeof s<"u"&&s(r.queue,r.ref)}),a=new FinalizationRegistry(r=>{let s=e.exports?.["teavm.reportGarbageCollectedString"];typeof s=="function"&&s(r)});n.teavm={createWeakRef(r,s,l){return l!==null&&o.register(r,{ref:s,queue:l}),new WeakRef(r)},deref:r=>{let s=r.deref();return s!==void 0?s:null},createStringWeakRef(r,s){return a.register(r,s),new WeakRef(r)},stringDeref:r=>r.deref(),takeStackTrace(r){let s=new Error().stack??"",l=[];for(let f of s.split(`
`)){let c=Se.exec(f);c!==null&&c.length>=2&&l.push(parseInt(c[1],16))}return{getStack(){let f;if(e.stackDeobfuscator)try{f=e.stackDeobfuscator(l)}catch(c){console.warn("Could not deobfuscate stack",c)}if(!f)f=l.map(c=>({className:"java.lang.Throwable$FakeClass",method:"fakeMethod",file:"Throwable.java",line:c}));else if(r!==null){f.length>0&&f[0].className==="java.lang.Throwable"&&f[0].method==="fillInStackTrace"&&f.shift();let c=-1;for(let h=0;h<f.length&&f[h].method==="<init>";++h)if(f[h].className===r){c=h+1;break}c>=0&&f.splice(0,c)}return f}}},decorateException(r){new ee(e,r)}}}function Ee(n){n.teavmAsync={offer(e,o,a){let r=Math.max(0,a-Date.now());return setTimeout(()=>{o(e)},r)},kill(e){clearTimeout(e)}}}function Ce(n){let e=WebAssembly.Module.customSections(n,"teavm.memoryRequirements");return e.length!==1?{}:JSON.parse(new TextDecoder().decode(e[0]))}function Oe(n,e,o){let a=Symbol("javaObject"),r=Symbol("functions"),s=Symbol("functionOrigin"),l=Symbol("wrapperCallMarker"),f=new WeakMap,c=new WeakMap,h=new Map,u=new FinalizationRegistry(t=>h.delete(t)),d=new WeakMap,y=2463534242,j=()=>{let t=y;return t^=t<<13,t^=t>>>17,t^=t<<5,y=t,t};function A(t){return t}function I(t){let i="",p=t.charAt(0);i+=k(p)?p:"_";for(let m=1;m<t.length;++m){let w=t.charAt(m);i+=x(w)?w:"_"}return i}function k(t){return t>="A"&&t<="Z"||t>="a"&&t<="z"||t==="_"||t==="$"}function x(t){return k(t)||t>="0"&&t<="9"}function b(t,i,p){t===null?Ae(i,p):t[i]=p}function v(t){if(t instanceof WebAssembly.Exception){let i=e.exports["teavm.javaException"],p=e.exports["teavm.getJsException"];if(t.is(i)){let m=t.getArg(i,0),w=$(m);if(w!==null)return w;let g=p(m);return typeof g>"u"&&(g=new ee(e,m)),g}}return t}function _(t){return M in t?t[M]:e.exports["teavm.js.wrapException"](t)}function F(t){throw e.exports["teavm.js.throwException"](_(t)),t}function $(t){return e.exports["teavm.js.extractException"](t)}function E(t){throw v(t)}function J(t,i){try{return t!==null?t[i]:G(i)}catch(p){F(p)}}function D(t,i){let p=[],m=[];for(let g=0;g<t.length;++g){let S="p"+g;p.push(S),m.push(S)}if(i){let g=m.length-1;m[g]="..."+m[g]}let w=m.join(", ");return new Function("rethrowJavaAsJs","fn",`return function(${w}) {
    try {
        return fn(${p.join(", ")});
    } catch (e) {
        rethrowJavaAsJs(e);
    }
};`)(E,t)}function C(t,i){return new Function("constructor",`return function ${t}(marker, javaObject) {
    return constructor.call(this, marker, javaObject);
}
`)(i)}n.teavmJso={stringBuiltinsSupported:()=>o,isUndefined:t=>typeof t>"u",emptyArray:()=>[],appendToArray:(t,i)=>t.push(i),unwrapBoolean:t=>t?1:0,wrapBoolean:t=>!!t,getProperty:J,setProperty:b,setPropertyPure:b,global(t){try{return G(t)}catch(i){F(i)}},createClass(t,i,p){t=I(t??"JavaObject");let m,w=C(t,function(S,W){if(S===l)m.call(this,W);else{if(p===null)throw new Error("This class can't be instantiated directly");try{return p.apply(null,arguments)}catch(z){E(z)}}});i===null?m=function(S){this[a]=S,this[r]=null}:m=function(S){i.call(this,S)},w.prototype=Object.create(i?i.prototype:Object.prototype),w.prototype.constructor=w;let g=C(t,function(S){return w.call(this,l,S)});return g[l]=w,g.prototype=w.prototype,g},exportClass(t){return t[l]},defineMethod(t,i,p,m){let w=[],g=[];for(let W=1;W<p.length;++W){let z="p"+W;w.push(z),g.push(z)}if(m){let W=g.length-1;g[W]="..."+g[W]}let S=g.join(", ");t.prototype[i]=new Function("rethrowJavaAsJs","fn",`return function(${S}) {
    try {
        return fn(${["this",...w].join(", ")});
    } catch (e) {
        rethrowJavaAsJs(e);
    }
};`)(E,p)},defineStaticMethod(t,i,p,m){t[i]=D(p,m)},defineFunction:D,defineProperty(t,i,p,m){let w={get(){try{return p(this)}catch(g){E(g)}}};m!==null&&(w.set=function(g){try{m(this,g)}catch(S){E(S)}}),Object.defineProperty(t.prototype,i,w)},defineStaticProperty(t,i,p,m){let w={get(){try{return p()}catch(g){E(g)}}};m!==null&&(w.set=function(g){try{m(g)}catch(S){E(S)}}),Object.defineProperty(t,i,w)},javaObjectToJS(t,i){if(t===null)return null;let p=f.get(t);if(typeof p<"u"){let w=p.deref();if(typeof w<"u")return w}let m=new i(t);return f.set(t,new WeakRef(m)),m},unwrapJavaObject(t){return t[a]},asFunction(t,i){if(t==null)return null;let p=t[r];p===null&&(p=Object.create(null),t[r]=p);let m=p[i];return typeof m!="function"&&(m=function(){return t[i].apply(t,arguments)},m[s]=t,p[i]=m),m},functionAsObject(t,i){if(t==null)return null;let p=t[s];if(typeof p<"u"){let m=p[r];if(m!==void 0&&m[i]===t)return p}return{[i]:function(...m){try{return t(...m)}catch(w){E(w)}}}},wrapObject(t){if(t===null)return null;if(typeof t=="object"||typeof t=="function"||typeof t=="symbol"){let p=t[a];return typeof p=="object"||(p=c.get(t)?.deref(),p!==void 0)||(p=e.exports["teavm.jso.createWrapper"](t),c.set(t,new WeakRef(p))),p}else{let i=h.get(t)?.deref();return i!==void 0||(i=e.exports["teavm.jso.createWrapper"](t),h.set(t,new WeakRef(i)),u.register(i,t)),i}},isPrimitive:(t,i)=>typeof t===i||t===null,instanceOf:(t,i)=>t instanceof i,instanceOfOrNull:(t,i)=>t===null||t instanceof i,sameRef:(t,i)=>t===i,hashCode:t=>{if(typeof t=="object"||typeof t=="function"||typeof t=="symbol"){let i=d.get(t);return typeof i=="number"||(i=j(),d.set(t,i)),i}else return typeof t=="number"?t|0:typeof t=="bigint"?Number(BigInt.asIntN(32,t)):typeof t=="boolean"&&t?1:0},apply:(t,i,p)=>{try{return t===null?G(i)(...p):t[i](...p)}catch(m){F(m)}},concatArray:(t,i)=>[...t,...i],getJavaException:t=>t[M],getJSException:t=>{let i=e.exports["teavm.getJsException"];return i(t)},jsExports:()=>e.userExports};for(let t of["wrapByte","wrapShort","wrapChar","wrapInt","wrapLong","wrapFloat","wrapDouble","unwrapByte","unwrapShort","unwrapChar","unwrapInt","unwrapLong","unwrapFloat","unwrapDouble"])n.teavmJso[t]=A;function H(t){try{return t()}catch(i){F(i)}}let O=[];for(let t=0;t<32;++t){let i=O.length===0?"":O.join(", "),p=[...O,"body"].join(", ");n.teavmJso["createFunction"+t]=new Function("wrapCallFromJavaToJs",...O,"body",`return new Function('wrapCallFromJavaToJs', ${p}).bind(this, wrapCallFromJavaToJs);`).bind(null,H),n.teavmJso["bindFunction"+t]=(m,...w)=>m.bind(null,...w),n.teavmJso["callFunction"+t]=new Function("rethrowJsAsJava","fn",...O,`try {
    return fn(${i});
} catch (e) {
    rethrowJsAsJava(e);
}`).bind(null,F),n.teavmJso["callMethod"+t]=new Function("rethrowJsAsJava","getGlobalName","instance","method",...O,`try {
    return instance !== null
        ? instance[method](${i})
        : getGlobalName(method)(${i});
} catch (e) {
    rethrowJsAsJava(e);
}`).bind(null,F,G),n.teavmJso["construct"+t]=new Function("rethrowJsAsJava","constructor",...O,`try {
    return new constructor(${i});
} catch (e) {
    rethrowJsAsJava(e);
}`).bind(null,F),n.teavmJso["arrayOf"+t]=new Function(...O,"return ["+i+"]"),O.push("p"+(t+1))}}async function Je(n,e){let o=[],a={};for(let{module:r,name:s}of We(n)){if(r in e)continue;let l=a[r];if(l===void 0){let f=[];l=f,a[r]=l,o.push((async()=>{let c=await import(r),h={};for(let u of f){let d=u==="__self__"?c:c[u];h[u]=new WebAssembly.Global({value:"externref",mutable:!1},d)}e[r]=h})())}l.push(s)}o.length!==0&&await Promise.all(o)}function We(n){let e=WebAssembly.Module.customSections(n,"teavm.imports");return e.length!==1?WebAssembly.Module.imports(n).filter(o=>o.kind==="global"):JSON.parse(new TextDecoder().decode(e[0]))}async function P(n,e){e||(e={});let o=e.nodejs||typeof process<"u",a=e.emscriptenModules??{},r=e.stackDeobfuscator??{},s=r.infoLocation??"auto",l=ne(n,o),[f,c,h,u]=await Promise.all([r.enabled?Me(n,r,o):Promise.resolve(null),l,$e(n,s,r,o),Ne(a,o)]),d={},y={},j=X(d,y,await re()),A=await te(d,e,c,u);typeof e.installImports<"u"&&e.installImports(d),typeof globalThis<"u"&&typeof globalThis.__teavmInstallFileImports=="function"&&globalThis.__teavmInstallFileImports(d),e.noAutoImports||await Je(c,d);let I=await WebAssembly.instantiate(c,d);if(A.malloc=I.exports["teavm.malloc"],A.free=I.exports["teavm.free"],A.realloc=I.exports["teavm.realloc"],j.supplyExports(I.exports),f){let b=De(s==="auto"||s==="embedded"?c:null,h,f);b!==null&&j.supplyStackDeobfuscator(b)}let k={exports:y,instance:I,module:c};typeof globalThis<"u"&&(globalThis.__teavmActiveProgram=k);for(let x in I.exports){let b=I.exports[x];b instanceof WebAssembly.Global&&Object.defineProperty(y,x,{get:()=>b.value})}return k}async function ne(n,e){if(typeof n!="string")return await WebAssembly.compile(n,{builtins:["js-string"]});let[o,a]=await oe(n,e),r=await WebAssembly.compileStreaming(o,{builtins:["js-string"]});return a(),r}var q=null;function re(){return q===null&&(q=(async()=>{let n=new Int8Array([0,97,115,109,1,0,0,0,1,7,1,96,1,127,1,100,111,2,31,1,14,119,97,115,109,58,106,115,45,115,116,114,105,110,103,12,102,114,111,109,67,104,97,114,67,111,100,101,0,0,3,1,0,5,4,1,1,0,0,7,10,1,6,109,101,109,111,114,121,2,0,10,-127,-128,-128,0,0]);try{let e=new Response(n,{headers:{"Content-Type":"application/wasm"}}),o=await WebAssembly.compileStreaming(e,{builtins:["js-string"]});return await WebAssembly.instantiate(o,{}),!0}catch{return!1}})()),q}async function Me(n,e,o){if(typeof n!="string"&&!e.path)return null;try{let a={},r=await ne(e.path??`${n}-deobfuscator.wasm`,o),s=X(a,{},await re());await te(a,{},r,[]);let l=await WebAssembly.instantiate(r,a);return s.supplyExports(l.exports),l}catch(a){return console.warn("Could not load deobfuscator",a),null}}async function oe(n,e){if(e){let a=await(await ae()).open(n,"r"),r=await a.readableWebStream();return[new Response(r,{headers:{"Content-Type":"application/wasm"}}),()=>a.close()]}else return[await fetch(n),()=>{}]}var Y;async function ae(){return Y||(Y=import("node:fs/promises")),await Y}function De(n,e,o){let a=null,r=!1;function s(){if(!r){if(r=!0,e!==null)try{a=o.exports.createFromExternalFile.value(e)}catch(l){console.warn("Could not load create deobfuscator",l)}if(a==null&&n!==null)try{a=o.exports.createForModule.value(n)}catch(l){console.warn("Could not create deobfuscator from module data",l)}}}return l=>(s(),a!==null?a.deobfuscate(l):[])}async function $e(n,e,o,a){if(!o.enabled||typeof n!="string"&&!o.externalInfoPath||e!=="auto"&&e!=="external")return null;if(typeof o.externalInfoPath=="object"&&o.externalInfoPath instanceof Int8Array)return o.externalInfoPath;let r=o.externalInfoPath??n+".teadbg",s;if(a)s=(await(await ae()).readFile(r)).buffer;else{let l=await fetch(r);if(!l.ok)return null;s=await l.arrayBuffer()}return new Int8Array(s)}async function Ne(n,e){let o=Object.entries(n);return Promise.all(o.map(async([a,{pathToJs:r,pathToWasm:s}])=>{let[l,f]=await oe(s,e),[c,h]=await Promise.all([import(r),WebAssembly.compileStreaming(l)]),u={name:a,jsLoader:c.default,wasmModule:h};return f(),u}))}function se(n){let e=new TextDecoder,o=(a,r)=>self.postMessage({type:a,...r});return{post:o,write(a,r){let s=n();if(s){for(;Atomics.load(s.ctl,2)>100;)Atomics.wait(s.ctl,2,Atomics.load(s.ctl,2),50);Atomics.add(s.ctl,2,1)}o("out",{stream:a,text:r})},readLine(){let a=n();if(!a)throw new Error("Input is not available yet. Reload the page once and try again.");Atomics.store(a.ctl,0,0),o("ask"),Atomics.wait(a.ctl,0,0);let r=a.ctl[1];return r<0?null:e.decode(a.data.slice(0,r))}}}var B="TinkerLaunch__",ie=n=>`${n?`package ${n};`:""}
class Stdin__ extends java.io.InputStream {
  static final java.io.InputStream I = new Stdin__();
  static void xit(int code) { throw new Error("TinkerExit:" + code); }
  @Override public int read() throws java.io.IOException { return System.in.read(); }
  @Override public int read(byte[] b, int off, int len) throws java.io.IOException {
    int n = 0;
    while (n < len) {
      int c = System.in.read();
      if (c < 0) return n == 0 ? -1 : n;
      b[off + n++] = (byte) c;
      if (c == 10) break;
    }
    return n;
  }
}
`,le=(n,e)=>`${n?`package ${n};`:""}
public class ${B} {
  public static void main(String[] args) {
    try { ${e}.main(args); }
    catch (Throwable t) {
      String m = t.getMessage();
      if (m != null && m.startsWith("TinkerExit:")) { if (!m.equals("TinkerExit:0")) System.err.print((char) 1); return; }
      System.err.print((char) 1);
      System.err.print("Exception in thread \\"main\\" ");
      t.printStackTrace();
    }
  }
}
`,ce=(n,e)=>{let o=!e&&/\bScanner\b/.test(n);return n.replace(/"""[\s\S]*?"""|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\/\/.*|\/\*[\s\S]*?\*\/|(?<![\w$.])(?:System\.(in|exit)(?![\w$])|(java\.util\.Scanner)\b|(import\s+java\.util\.\*\s*;))/g,(a,r,s,l)=>r==="in"?"Stdin__.I":r==="exit"?"Stdin__.xit":o&&s?"tinker.io.Scanner":o&&l?l+" import tinker.io.Scanner;":a)},ue=n=>n.replace(/Stdin__\.I\b/g,"System.in").replace(/Stdin__\.xit\b/g,"System.exit").replace(/tinker\.io\.Scanner/g,"java.util.Scanner"),fe=/^\tat (?:org\.teavm\.|tinker\.io\.|.*TinkerLaunch__).*\n?/gm,Pe=[[/call stack|recursion/i,"java.lang.StackOverflowError"],[/null/i,"java.lang.NullPointerException"],[/cast/i,"java.lang.ClassCastException"],[/bounds|out of range/i,"java.lang.ArrayIndexOutOfBoundsException"]],Z=null;async function pe(n,e,o){let r=`Exception in thread "main" ${Pe.find(([s])=>s.test(n?.message||""))?.[1]||n?.message||n}
`;try{let s=[...String(n.stack).matchAll(/wasm-function\[\d+\]:0x([0-9a-f]+)/g)].map(f=>parseInt(f[1],16));Z??=(await P(o+"compiler.wasm-deobfuscator.wasm")).instance.exports;let l=Z.createForModule.value??Z.createForModule;return r+[...l(e).deobfuscate(s)].filter(f=>f.file&&!/^(java|org\.teavm|tinker\.io)\./.test(f.className)&&!f.className.includes(B)).slice(0,12).map(f=>`	at ${f.className}.${f.method}(${f.file}:${f.line})
`).join("")}catch(s){return console.warn("No line number for this crash",s),r}}var me=`package tinker.io;

import java.io.*;
import java.util.*;

/** Stands in for java.util.Scanner, because the engine's own one reads past the line you just typed. */
public class Scanner implements Iterator<String>, Closeable {
    private final Reader in;
    private final StringBuilder buf = new StringBuilder();
    private int pos = 0;
    private boolean ended = false, closed = false;
    private java.util.regex.Pattern delimiter = null;

    public Scanner(InputStream s) { in = new BufferedReader(new InputStreamReader(s)); }
    public Scanner(InputStream s, String charset) { this(s); }
    public Scanner(Reader r) { in = r; }
    public Scanner(String s) { in = new StringReader(s); }
    public Scanner(File f) throws FileNotFoundException { this(new FileInputStream(f)); }

    private void open() { if (closed) throw new IllegalStateException("Scanner closed"); }

    /** Reads up to the end of the next line. */
    private boolean fill() {
        if (ended) return false;
        if (pos > 4096) { buf.delete(0, pos); pos = 0; }
        try {
            int c, n = 0;
            while ((c = in.read()) >= 0) { buf.append((char) c); n++; if (c == '\\n') return true; }
            ended = true;
            return n > 0;
        } catch (IOException e) { ended = true; return false; }
    }

    /** Finds the next token as {start, end}, or null at the end of the input. */
    private int[] token() {
        open();
        if (delimiter != null) return delimited();
        int i = pos;
        while (true) {
            while (i < buf.length() && Character.isWhitespace(buf.charAt(i))) i++;
            if (i < buf.length()) break;
            int left = i - pos;
            if (!fill()) return null;
            i = pos + left;
        }
        int e = i;
        while (true) {
            while (e < buf.length() && !Character.isWhitespace(buf.charAt(e))) e++;
            if (e < buf.length()) break;
            int s = i - pos, left = e - pos;
            if (!fill()) break;
            i = pos + s; e = pos + left;
        }
        return new int[] { i, e };
    }

    private int[] delimited() {
        while (true) {
            java.util.regex.Matcher m = delimiter.matcher(buf.substring(pos));
            int s = 0;
            if (m.lookingAt()) s = m.end();
            int from = s;
            boolean found = false;
            while (m.find(from)) { if (m.end() > m.start() && m.start() >= s) { found = true; break; } from = m.end() + 1; if (from > buf.length() - pos) break; }
            if (found && (m.end() < buf.length() - pos || ended)) return new int[] { pos + s, pos + m.start() };
            if (!fill()) return found ? new int[] { pos + s, pos + m.start() } : pos + s < buf.length() ? new int[] { pos + s, buf.length() } : null;
        }
    }

    private String peek() { int[] t = token(); return t == null ? null : buf.substring(t[0], t[1]); }

    public boolean hasNext() { return token() != null; }
    public String next() {
        int[] t = token();
        if (t == null) throw new NoSuchElementException();
        String s = buf.substring(t[0], t[1]);
        pos = t[1];
        return s;
    }

    public boolean hasNextLine() { open(); return pos < buf.length() || fill(); }
    public String nextLine() {
        open();
        if (pos >= buf.length() && !fill()) throw new NoSuchElementException("No line found");
        int e = buf.indexOf("\\n", pos);
        while (e < 0) { if (!fill()) break; e = buf.indexOf("\\n", pos); }
        int stop = e < 0 ? buf.length() : e;
        String s = buf.substring(pos, stop > pos && buf.charAt(stop - 1) == '\\r' ? stop - 1 : stop);
        pos = e < 0 ? stop : e + 1;
        return s;
    }

    private interface Parse<T> { T of(String s); }
    private <T> T read(Parse<T> p) {
        String s = peek();
        if (s == null) throw new NoSuchElementException();
        T v;
        try { v = p.of(s); } catch (NumberFormatException e) { throw new InputMismatchException("For input string: \\"" + s + "\\""); }
        next();
        return v;
    }
    private <T> boolean can(Parse<T> p) {
        String s = peek();
        if (s == null) return false;
        try { p.of(s); return true; } catch (NumberFormatException e) { return false; }
    }
    private static Boolean bool(String s) {
        if (s.equalsIgnoreCase("true")) return true;
        if (s.equalsIgnoreCase("false")) return false;
        throw new NumberFormatException(s);
    }

    public int nextInt() { return read(s -> Integer.parseInt(s)); }
    public int nextInt(int radix) { return read(s -> Integer.parseInt(s, radix)); }
    public long nextLong() { return read(s -> Long.parseLong(s)); }
    public short nextShort() { return read(s -> Short.parseShort(s)); }
    public byte nextByte() { return read(s -> Byte.parseByte(s)); }
    public double nextDouble() { return read(s -> Double.parseDouble(s)); }
    public float nextFloat() { return read(s -> Float.parseFloat(s)); }
    public boolean nextBoolean() { return read(Scanner::bool); }
    public java.math.BigInteger nextBigInteger() { return read(s -> new java.math.BigInteger(s)); }
    public java.math.BigDecimal nextBigDecimal() { return read(s -> new java.math.BigDecimal(s)); }
    public boolean hasNextInt() { return can(s -> Integer.parseInt(s)); }
    public boolean hasNextLong() { return can(s -> Long.parseLong(s)); }
    public boolean hasNextDouble() { return can(s -> Double.parseDouble(s)); }
    public boolean hasNextFloat() { return can(s -> Float.parseFloat(s)); }
    public boolean hasNextBoolean() { return can(Scanner::bool); }

    public Scanner useDelimiter(String d) { delimiter = java.util.regex.Pattern.compile(d); return this; }
    public Scanner useDelimiter(java.util.regex.Pattern d) { delimiter = d; return this; }
    public Scanner useLocale(Locale l) { return this; }
    public void close() { if (!closed) { closed = true; try { in.close(); } catch (IOException e) { } } }
}
`;Error.stackTraceLimit=100;var ge=null,U=[],T=se(()=>ge),V=new URL("java/",self.location.href).href,ye=(async()=>{let n=async s=>{let l=await fetch(V+s);if(!l.ok)throw new Error(`Could not load ${s}.`);return l.arrayBuffer()},[e,o,a]=await Promise.all([P(V+"compiler.wasm"),n("compile-classlib-teavm.bin"),n("runtime-classlib-teavm.bin")]),r=e.exports.createCompiler();return r.setSdk(new Int8Array(o)),r.setTeaVMClasslib(new Int8Array(a)),r.onDiagnostic(s=>U.push({severity:s.severity,file:s.fileName,line:s.lineNumber,column:s.columnNumber,message:s.message})),T.post("ready"),r})().catch(n=>{throw T.post("broken",{text:String(n.message||n)}),n});ye.catch(()=>{});var Le=n=>n.includes("/")?n.slice(0,n.lastIndexOf("/")):"",R=n=>n.slice(n.lastIndexOf("/")+1);function K(n){return(n.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g,"").match(/^\s*package\s+([\w.]+)\s*;/)||[,""])[1]}function de(n,e){let o=Le(n),a=K(e).replaceAll(".","/");return a&&(o===a||o.endsWith("/"+a))?o.slice(0,-a.length).replace(/\/$/,""):o}function Re(n,e){let o=de(e,n[e]),a=new Map;for(let[r,s]of Object.entries(n))!r.endsWith(".java")||de(r,s)!==o||a.set(a.has(R(r))?r:R(r),r);return a}function be(n,e){let o=new Set,a=0;for(let r of U){if(r.severity!=="error")continue;let s=n.get(String(r.file||"").replace(/^\//,""))||[...n].find(([c])=>R(c)===R(String(r.file||"")))?.[1],l=s&&r.line>0?e[s].split(`
`)[r.line-1]:void 0,f=(s&&r.line>0?`${s}:${r.line}: `:"")+"error: "+ue(r.message||"");l!==void 0&&(f+=`
    ${l.trim()}`+(r.column>0?`
    ${" ".repeat(Math.max(0,r.column-1-(l.length-l.trimStart().length)))}^`:"")),!o.has(f)&&(o.add(f),a++,T.write("err",f+`
`))}T.write("err",a?`${a} error${a===1?"":"s"}
`:`Java could not build this program.
`)}function he(n,e,o){n.clearSourceFiles(),n.clearOutputFiles();let a=e.has("Scanner.java")||[...e.values()].some(r=>/\b(class|record|interface)\s+Scanner\b/.test(o[r]));!a&&[...e.values()].some(r=>/\bScanner\b/.test(o[r]))&&n.addSourceFile("Scanner.java",me);for(let[r,s]of e)n.addSourceFile(r,ce(o[s],a));[...new Set([...e.values()].map(r=>K(o[r])))].forEach((r,s)=>n.addSourceFile(`Stdin__${s}.java`,ie(r)))}function ze(){let n={out:"",err:""},e=!1,o=0,a=new Uint8Array,r=0,s=!1,l=()=>{clearTimeout(o),o=0;for(let c of["out","err"])n[c]&&(T.write(c,n[c].replace(fe,"")),n[c]="")},f=c=>h=>{if(h===1&&c==="err"){e=!0;return}n[c==="out"?"err":"out"]&&l(),n[c]+=String.fromCharCode(h&65535),h===10||n[c].length>4e3?l():o||=setTimeout(l,0)};return{flush:l,failed:()=>e,hooks:{putcharStdout:f("out"),putcharStderr:f("err"),readStdin(){if(r>=a.length){if(s)return-1;l();let c=T.readLine();if(c===null)return s=!0,-1;a=new TextEncoder().encode(c+`
`),r=0}return a[r++]}}}}var ve=new TextEncoder,xe=new TextDecoder,L=n=>n==null?new Uint8Array:n instanceof ArrayBuffer?new Uint8Array(n):ArrayBuffer.isView(n)?new Uint8Array(n.buffer,n.byteOffset,n.byteLength):new Uint8Array,we=n=>xe.decode(L(n)).replace(/^(\.?\/)+/,"");function Ge(n){let e=new Map,o=0,a=(u,d)=>{let y=new Int8Array(d.length+1);return y[0]=u,y.set(d,1),y},r=(u=new Uint8Array)=>a(0,u),s=u=>a(1,ve.encode(u)),l=u=>(e.set(++o,u),o),f=(u,d)=>{let y=we(u),j=xe.decode(L(d))||"read",A=n.get(y);return A?r(A):j==="write"||j==="append"?r():s("File not found: "+y)},c=(u,d)=>{n.set(we(u),L(d).slice())},h=(u,d)=>self.__teavmActiveProgram?.instance?.exports.teavm_file_open_complete?.(u|0,l(d)|0);return{loadFileSystem:()=>null,saveFileSystem(){},setActiveProgram(u){self.__teavmActiveProgram=u},errorResult:u=>s(String(u?.message??u)),storeOperationBytes:u=>l(L(u)),operationBytes:u=>typeof u=="number"?e.get(u)??s("Released"):L(u),operationByteLength:u=>(e.get(u)??[]).length|0,operationByteAt:(u,d)=>(e.get(u)??[])[d]|0,releaseOperationBytes:u=>{e.delete(u|0)},open:f,openAsyncStart:(u,d,y)=>h(u,f(d,y)),write:(u,d)=>(c(u,d),r()),writeSync:(u,d)=>(c(u,d),l(r())),close:(u,d,y)=>(y!=null&&c(u,y),r()),closeSync:(u,d,y)=>(y!=null&&c(u,y),l(r())),loadImageAsyncStart:u=>h(u,s("Images are not supported")),loadFontAsyncStart:u=>h(u,s("Fonts are not supported"))}}self.onmessage=async({data:n})=>{ge=n.shared;let{files:e,path:o,args:a}=n,r=await ye,s=1,l={};try{T.post("status",{text:"Compiling\u2026"});let f=Re(e,o);if(U=[],he(r,f,e),!r.compile())return be(f,e);let c=[...r.detectMainClasses()].map(b=>b.replaceAll("/",".")),h=[K(e[o]),R(o).slice(0,-5)].filter(Boolean).join("."),u=c.includes(h)?h:c.length===1?c[0]:null;if(!u){T.write("err",c.length?`${o} has no main method. Open one that does and press Run: ${c.join(", ")}.
`:`There is no main method to run. Add this to one of your classes:
    public static void main(String[] args) { }
`);return}let d=u.includes(".")?u.slice(0,u.lastIndexOf(".")):"";r.addSourceFile(B+".java",le(d,u.slice(d?d.length+1:0).replaceAll("$","."))),r.clearOutputFiles();let y=(d?d+".":"")+B;if(r.compile()||(U=[],y=u,he(r,f,e),r.compile()),!await r.generateWebAssembly({outputName:"app",mainClass:y,optimizationLevel:"SIMPLE"}))return be(f,e);let j=new Map(Object.entries(e).map(([b,v])=>[b,ve.encode(v)])),A=ze(),I=Ge(j);self.teavmFile=I;let k=await P(r.getWebAssemblyOutputFile("app.wasm"),{stackDeobfuscator:{enabled:!0,infoLocation:"embedded",path:V+"compiler.wasm-deobfuscator.wasm"},installImports(b){Object.assign(b.teavmConsole??={},A.hooks),b.teavmFile=I}});self.__teavmActiveProgram=k;let x=k.instance.exports;T.post("running");try{let b=!1;for(k.exports.main(a,v=>{if(b=!0,v)throw v});!b&&!x.teavm_stopped?.();)await new Promise(v=>setTimeout(v,4));s=A.failed()?1:0}catch(b){A.flush(),T.write("err",await pe(b,k.module,V))}try{x.teavm_fs_snapshot?.()}catch{}A.flush();for(let[b,v]of j)try{let _=new TextDecoder("utf-8",{fatal:!0}).decode(v);b&&!_.includes("\0")&&e[b]!==_&&(l[b]=_)}catch{}}catch(f){T.write("err",`Java stopped unexpectedly. ${f?.message||f}
`)}finally{T.post("done",{code:s,changed:l,missing:[]})}};
