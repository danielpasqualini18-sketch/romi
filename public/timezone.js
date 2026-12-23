import {localDateTime} from './dates.js';
// Records are stored as UTC instants; they are shown and entered in the phone's current time zone.
// Date-only weigh-ins are anchored in the installation's home zone (TIME_ZONE), so they are always read back there.
export const deviceZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
export const rowZone=(row,timeZone=deviceZone(),homeZone=timeZone)=>row.date_only?homeZone:timeZone;
export const dayKey=(row,timeZone=deviceZone(),homeZone=timeZone)=>localDateTime(row.at,rowZone(row,timeZone,homeZone)).slice(0,10);
export const zoneLabel=(timeZone=deviceZone())=>timeZone.split('/').pop().replaceAll('_',' ')+' time';
