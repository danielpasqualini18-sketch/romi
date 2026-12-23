import test from 'node:test';
import assert from 'node:assert/strict';
import {localDateTime,parseLocal} from '../public/dates.js';
import {dayKey,rowZone,zoneLabel} from '../public/timezone.js';
import {daily,weightTrend} from '../public/model.js';

test('the same instant follows the phone between time zones',()=>{
 const at='2025-01-15T09:50:00.000Z';
 assert.equal(localDateTime(at,'Asia/Tokyo'),'2025-01-15T18:50');
 assert.equal(localDateTime(at,'America/New_York'),'2025-01-15T04:50');
 for(const zone of ['Asia/Tokyo','America/New_York','Asia/Kolkata'])assert.equal(parseLocal(localDateTime(at,zone),zone),at);
 assert.equal(zoneLabel('America/New_York'),'New York time');
});
test('date-only weigh-ins keep their day in the home zone wherever the phone is',()=>{
 const home='Asia/Tokyo',row={id:'w',type:'weight',value:3500,at:parseLocal('2025-01-10T00:00',home),date_only:1};
 for(const phone of ['Asia/Tokyo','America/New_York','Pacific/Honolulu']){assert.equal(rowZone(row,phone,home),home);assert.equal(dayKey(row,phone,home),'2025-01-10');}
 const next={id:'x',type:'weight',value:3540,at:'2025-01-12T15:00:00Z',date_only:0};
 assert.equal(weightTrend([row,next],Date.parse('2025-01-14'),'America/New_York',home)[1].elapsedDays,2);
});
test('daily totals use calendar days in the phone zone',()=>{
 const rows=[{id:'a',type:'breast',at:'2025-01-14T20:00:00Z'}];
 assert.equal(daily(rows,'Asia/Tokyo','UTC')[0].day,'2025-01-15');
 assert.equal(daily(rows,'America/New_York','UTC')[0].day,'2025-01-14');
});
