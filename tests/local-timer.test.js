import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,readFileSync,readdirSync} from 'node:fs';
import {LocalTimer} from '../public/local-timer.js';
import {EntryQueue} from '../public/offline.js';
import {timerRecord} from '../public/timer.js';
const storage=()=>{const values=new Map();return {getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};};
const idle={status:'idle',revision:4},T=Date.parse('2025-01-15T10:00:00Z');

test('an offline feed survives a restart and records both sides',()=>{
 const s=storage();let t=new LocalTimer(s);t.apply(idle,'start','left',T,'timer-a');t.apply(null,'switch','right',T+600000);
 t=new LocalTimer(s);const paused=t.apply(null,'pause',undefined,T+900000),record=timerRecord(paused,T+999999);
 assert.equal(record.id,'timer-a');assert.equal(record.left_seconds,600);assert.equal(record.right_seconds,300);
 assert.equal(t.end('timer-a').status,'idle');assert.equal(new LocalTimer(s).active,null);
});
test('a shared timer finished offline is cleared later, but a newer one is not',()=>{
 const t=new LocalTimer(storage()),shared={id:'timer-b',at:new Date(T).toISOString(),status:'running',side:'left',since:new Date(T).toISOString(),revision:9};
 const paused=t.apply(shared,'pause',undefined,T+60000);assert.equal(paused.left_ms,60000);t.end('timer-b');
 assert.equal(t.hasEnded(shared),true);assert.equal(t.hasEnded({...shared,id:'timer-c'}),false);assert.equal(t.hasEnded(idle),false);
 t.apply(idle,'start','left',T,'timer-d');assert.equal(t.apply(null,'discard').status,'idle');assert.equal(t.active,null);
});
test('a refused entry is kept without blocking the others; a lost connection stops the sync',async()=>{
 const q=new EntryQueue(storage()),sent=[];for(const id of ['a','bad','c'])q.add({id});
 await q.flush(async(p,m,r)=>{if(r.id==='bad')throw Object.assign(Error('no'),{status:400});sent.push(r.id);});
 assert.deepEqual(sent,['a','c']);assert.deepEqual(q.items.map(x=>x.record.id),['bad']);
 q.add({id:'d'});await assert.rejects(q.flush(async()=>{throw Error('Offline');}));assert.equal(q.items.length,2);
});
test('the offline copy lists every script and no redirecting path',()=>{
 const root=new URL('../public/',import.meta.url),assets=JSON.parse(readFileSync(new URL('sw.js',root),'utf8').match(/ASSETS=(\[.*?\])/)[1]);
 for(const f of readdirSync(root).filter(f=>f.endsWith('.js')&&f!=='sw.js'))assert.ok(assets.includes('/'+f),f);
 for(const a of assets.filter(a=>a!=='/'))assert.ok(existsSync(new URL('.'+a,root)),a);
 assert.ok(assets.includes('/'));assert.ok(!assets.some(a=>a.endsWith('.html')));
});
