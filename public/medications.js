import {localDateTime} from './dates.js';
import {dayKey,deviceZone} from './timezone.js';
const HOUR=3600000;
const text=(value,max,message)=>{if(typeof value!=='string'||!value.trim()||value.trim().length>max)throw Error(message);return value.trim();};
export function validateMedication(m){
 if(!m||typeof m.id!=='string'||!/^[\w-]{1,100}$/.test(m.id))throw Error('Invalid medication');
 const name=text(m.name,80,'Enter the medication name (up to 80 characters).'),dose=text(m.dose,60,'Enter how much to give each time, for example 2.5 ml.');
 const times_per_day=m.times_per_day===''?NaN:Number(m.times_per_day),min_hours=Number(m.min_hours||0);
 if(!Number.isInteger(times_per_day)||times_per_day<1||times_per_day>12)throw Error('Times a day must be between 1 and 12.');
 if(!Number.isFinite(min_hours)||min_hours<0||min_hours>72)throw Error('Hours between doses must be between 0 and 72.');
 if((times_per_day-1)*min_hours>=24)throw Error(`${times_per_day} doses at least ${min_hours} hours apart don’t fit in one day. Check the numbers.`);
 return {id:m.id,name,dose,times_per_day,min_hours,active:m.active===0||m.active===false?0:1,revision:Number.isInteger(m.revision)&&m.revision>0?m.revision:0};
}
// Each dose keeps the name and amount it was logged with, so later edits don't rewrite history.
export function validateDose(value){
 let d;try{d=typeof value==='string'?JSON.parse(value):value;}catch{throw Error('Invalid medication');}
 if(!d||typeof d.id!=='string'||!/^[\w-]{1,100}$/.test(d.id))throw Error('Choose a medication');
 if(d.day!=null&&(typeof d.day!=='string'||!/^\d{4}-\d\d-\d\d$/.test(d.day)||!Number.isFinite(Date.parse(d.day))))throw Error('Invalid medication day');
 return JSON.stringify({id:d.id,name:text(d.name,80,'Invalid medication'),dose:text(d.dose,60,'Invalid medication'),...(d.day?{day:d.day}:{}),...(d.skipped?{skipped:true}:{})});
}
export function doseInfo(e){try{return JSON.parse(e.medication||'{}');}catch{return {};}}
export function dosesOf(events,id){return events.filter(e=>!e.deleted&&e.type==='medication'&&doseInfo(e).id===id).sort((a,b)=>a.at.localeCompare(b.at));}
// A medication day stays open until all its doses are ticked or skipped, so a late dose can fall after midnight.
// Doses saved before days were recorded count for the unfinished day before when given up to this hour.
const LATE_HOUR=4;
const shiftDay=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
function doseDays(med,doses,timeZone){
 const counts=new Map(),days=new Map();
 for(const e of doses){
  let day=doseInfo(e).day;
  if(!day){day=dayKey(e,timeZone);const before=shiftDay(day,-1),open=counts.get(before);if(open&&open<med.times_per_day&&!counts.has(day)&&Number(localDateTime(e.at,timeZone).slice(11,13))<LATE_HOUR)day=before;}
  days.set(e.id,day);counts.set(day,(counts.get(day)||0)+1);
 }
 return {days,counts};
}
// The day that a dose given at this time belongs to.
export function doseDay(med,events,at=Date.now(),ignoreId,timeZone=deviceZone()){
 const time=new Date(at).getTime(),earlier=dosesOf(events,med.id).filter(e=>e.id!==ignoreId&&Date.parse(e.at)<=time),calendar=dayKey({at:time},timeZone);
 const {counts}=doseDays(med,earlier,timeZone),latest=[...counts.keys()].sort().at(-1);
 return latest&&(latest>calendar||counts.get(latest)<med.times_per_day)?latest:calendar;
}
// Correcting the time of a saved dose keeps its day, unless it moves to a different date altogether.
export function editedDoseDay(med,events,entry,at,timeZone=deviceZone()){
 const day=doseDays(med,dosesOf(events,med.id),timeZone).days.get(entry.id),calendar=dayKey({at},timeZone);
 return day&&(calendar===day||calendar===shiftDay(day,1))?day:doseDay(med,events,at,entry.id,timeZone);
}
export function dosesOnDay(med,events,day,ignoreId,timeZone=deviceZone()){
 const doses=dosesOf(events,med.id),{days}=doseDays(med,doses,timeZone);return doses.filter(e=>e.id!==ignoreId&&days.get(e.id)===day);
}
export function medicationStatus(med,events,now=Date.now(),timeZone=deviceZone()){
 const past=events.filter(e=>Date.parse(e.at)<=now),given=dosesOf(past,med.id).filter(e=>!doseInfo(e).skipped),last=given.at(-1)||null;
 const calendar=dayKey({at:now},timeZone),day=doseDay(med,past,now,undefined,timeZone);
 const readyAt=last&&med.min_hours?Date.parse(last.at)+med.min_hours*HOUR:null;
 return {last,sinceMs:last?now-Date.parse(last.at):null,day,late:day<calendar,yesterday:day===shiftDay(calendar,-1),doses:dosesOnDay(med,past,day,undefined,timeZone),readyAt,waitMs:readyAt?Math.max(0,readyAt-now):0};
}
export function elapsed(ms){const m=Math.floor(ms/60000),h=Math.floor(m/60);return h>=48?`${Math.floor(h/24)}d ${h%24}h`:h?`${h}h ${m%60}m`:`${m}m`;}
// Checks the doses on both sides, because an entry can be backdated.
export function doseWarning(med,events,at,ignoreId,timeZone=deviceZone(),day=doseDay(med,events,at,ignoreId,timeZone)){
 const t=Date.parse(at),others=dosesOf(events,med.id).filter(e=>e.id!==ignoreId&&!doseInfo(e).skipped),warnings=[];
 const nearest=others.map(e=>({e,gap:Math.abs(t-Date.parse(e.at))})).sort((a,b)=>a.gap-b.gap)[0];
 if(nearest&&nearest.gap<med.min_hours*HOUR)warnings.push(`Only ${elapsed(nearest.gap)} ${Date.parse(nearest.e.at)<=t?'since the last dose':'before the next logged dose'}. The gap is set to at least ${med.min_hours}h.`);
 const count=dosesOnDay(med,events,day,ignoreId,timeZone).length;
 if(count>=med.times_per_day)warnings.push(`${count} of ${med.times_per_day} doses are already ticked or skipped for this day.`);
 return warnings.join(' ');
}
