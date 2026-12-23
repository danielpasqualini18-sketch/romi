import test from 'node:test';
import assert from 'node:assert/strict';
import {validateMedication,medicationStatus,doseWarning,elapsed} from '../public/medications.js';
const med={id:'m',name:'Test medicine',dose:'2.5 ml',times_per_day:3,min_hours:6};
const dose=(id,at,extra={})=>({id,at,type:'medication',medication:JSON.stringify({id:'m',name:'Test medicine',dose:'2.5 ml'}),...extra});
const zone='Europe/Paris',rows=[dose('a','2025-01-15T07:00:00Z'),dose('b','2025-01-15T13:00:00Z'),dose('gone','2025-01-15T14:00:00Z',{deleted:1}),dose('y','2025-01-14T19:00:00Z')];

test('status shows time since last dose, remaining wait and today’s ticks',()=>{
 let s=medicationStatus(med,rows,Date.parse('2025-01-15T17:12:00Z'),zone);
 assert.equal(s.last.id,'b');assert.equal(elapsed(s.sinceMs),'4h 12m');assert.equal(elapsed(s.waitMs),'1h 48m');assert.equal(s.today.length,2);
 s=medicationStatus(med,rows,Date.parse('2025-01-15T19:00:00Z'),zone);assert.equal(s.waitMs,0);
 assert.equal(medicationStatus({...med,id:'other'},rows,undefined,zone).last,null);
});
test('early, backdated and extra doses warn; the exact gap does not',()=>{
 assert.match(doseWarning(med,rows,'2025-01-15T16:00:00Z',null,zone),/Only 3h 0m since the last dose/);
 assert.equal(doseWarning(med,rows,'2025-01-15T19:00:00Z',null,zone),'');
 assert.match(doseWarning(med,rows,'2025-01-15T05:00:00Z',null,zone),/before the next logged dose/);
 assert.equal(doseWarning(med,rows,'2025-01-15T13:00:00Z','b',zone),'');
 assert.match(doseWarning({...med,min_hours:0},[...rows,dose('c','2025-01-15T19:00:00Z')],'2025-01-15T20:00:00Z',null,zone),/3 of 3 doses/);
});
test('medication details are checked before saving',()=>{
 assert.equal(validateMedication({...med,min_hours:''}).min_hours,0);
 for(const bad of [{name:' '},{dose:''},{times_per_day:''},{times_per_day:0},{min_hours:-1},{times_per_day:4,min_hours:8}])assert.throws(()=>validateMedication({...med,...bad}));
});
