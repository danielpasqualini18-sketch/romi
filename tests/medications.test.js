import test from 'node:test';
import assert from 'node:assert/strict';
import {validateMedication,validateDose,medicationStatus,doseWarning,doseDay,editedDoseDay,elapsed} from '../public/medications.js';
const med={id:'m',name:'Test medicine',dose:'2.5 ml',times_per_day:3,min_hours:6};
const dose=(id,at,extra={})=>({id,at,type:'medication',medication:JSON.stringify({id:'m',name:'Test medicine',dose:'2.5 ml'}),...extra});
const zone='Europe/Paris',rows=[dose('a','2025-01-15T07:00:00Z'),dose('b','2025-01-15T13:00:00Z'),dose('gone','2025-01-15T14:00:00Z',{deleted:1}),dose('y','2025-01-14T19:00:00Z')];

test('status shows time since last dose, remaining wait and today’s ticks',()=>{
 let s=medicationStatus(med,rows,Date.parse('2025-01-15T17:12:00Z'),zone);
 assert.equal(s.last.id,'b');assert.equal(elapsed(s.sinceMs),'4h 12m');assert.equal(elapsed(s.waitMs),'1h 48m');assert.equal(s.doses.length,2);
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

const saved=(id,at,day,extra={})=>dose(id,at,{medication:JSON.stringify({id:'m',name:'Test medicine',dose:'2.5 ml',day,...extra})});
const two=[saved('a','2025-01-15T07:00:00Z','2025-01-15'),saved('b','2025-01-15T13:00:00Z','2025-01-15')];
test('a dose after midnight finishes the day before, then the new day starts',()=>{
 const late='2025-01-15T23:10:00Z';// 00:10 on the 16th in Paris
 let s=medicationStatus(med,two,Date.parse(late),zone);assert.equal(s.day,'2025-01-15');assert.equal(s.late,true);assert.equal(s.yesterday,true);assert.equal(s.doses.length,2);
 assert.equal(doseWarning(med,two,late,null,zone),'');
 const all=[...two,saved('c',late,doseDay(med,two,late,null,zone))];
 s=medicationStatus(med,all,Date.parse('2025-01-16T07:00:00Z'),zone);assert.equal(s.day,'2025-01-16');assert.equal(s.doses.length,0);assert.equal(s.late,false);assert.equal(s.last.id,'c');
 assert.equal(doseDay(med,all,'2025-01-16T07:00:00Z',null,zone),'2025-01-16');
});
test('an unfinished day stays open until its doses are skipped, and a skip is not a given dose',()=>{
 const morning=Date.parse('2025-01-16T07:00:00Z');assert.equal(medicationStatus(med,two,morning,zone).day,'2025-01-15');
 const skipped=[...two,saved('s','2025-01-16T06:59:00Z','2025-01-15',{skipped:true})],s=medicationStatus(med,skipped,morning,zone);
 assert.equal(s.day,'2025-01-16');assert.equal(s.last.id,'b');assert.equal(s.waitMs,0);assert.equal(doseWarning(med,skipped,'2025-01-16T07:00:00Z',null,zone),'');
});
test('a finished day stays finished until midnight and extra doses warn',()=>{
 const full=[...two,saved('c','2025-01-15T19:00:00Z','2025-01-15')],s=medicationStatus(med,full,Date.parse('2025-01-15T21:00:00Z'),zone);
 assert.equal(s.day,'2025-01-15');assert.equal(s.doses.length,3);assert.match(doseWarning({...med,min_hours:0},full,'2025-01-15T21:00:00Z',null,zone),/3 of 3 doses/);
});
test('doses saved without a day: just after midnight joins the unfinished day, morning does not',()=>{
 const old=[dose('a','2025-01-15T07:00:00Z'),dose('b','2025-01-15T13:00:00Z')];
 assert.equal(medicationStatus(med,[...old,dose('c','2025-01-15T23:05:00Z')],Date.parse('2025-01-16T03:33:00Z'),zone).doses.length,0);
 assert.equal(medicationStatus(med,[...old,dose('c','2025-01-16T07:00:00Z')],Date.parse('2025-01-16T07:30:00Z'),zone).day,'2025-01-16');
});
test('correcting a time keeps the day; backdating finds the right one; flying west keeps the open day',()=>{
 const all=[...two,saved('c','2025-01-15T23:10:00Z','2025-01-15')],c=all[2];
 assert.equal(editedDoseDay(med,all,c,'2025-01-15T22:30:00Z',zone),'2025-01-15');
 assert.equal(editedDoseDay(med,all,c,'2025-01-18T08:00:00Z',zone),'2025-01-15');
 assert.equal(doseDay(med,two,'2025-01-15T20:00:00Z',null,zone),'2025-01-15');
 assert.equal(doseDay(med,[saved('n','2025-01-16T00:30:00Z','2025-01-16')],'2025-01-16T01:00:00Z',null,'America/New_York'),'2025-01-16');
});
test('dose details accept a day and a skip, and reject a bad day',()=>{
 const base={id:'m',name:'Test medicine',dose:'2.5 ml'};
 assert.deepEqual(JSON.parse(validateDose({...base,day:'2025-01-15',skipped:true})),{...base,day:'2025-01-15',skipped:true});
 assert.deepEqual(JSON.parse(validateDose(base)),base);for(const day of ['yesterday','2025-13-40',5])assert.throws(()=>validateDose({...base,day}));
});
