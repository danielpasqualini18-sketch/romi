import {sessionTransfer,weightedContext} from './weighted-feed.js';
import {EntryQueue} from './offline.js';
import {LocalTimer} from './local-timer.js';
const entryQueue=new EntryQueue(localStorage),localTimer=new LocalTimer(localStorage);
let refreshStarted=0,refreshApplied=0;
import {scaleName,scaleNames,scaleColor} from './scales.js';
let growthScale='*';
import {validateMedication,medicationStatus,doseWarning,doseInfo,doseDay,editedDoseDay,dosesOnDay,elapsed} from './medications.js';
let medications=[],doseMed=null,editingMedication=null,shownDoseWarning='';
import {feedWhen} from './feed-reminder.js';
import {openDialog,closeDialog,reveal,scrollToSection,installMotion} from './motion.js';
import {bindRefreshFeedback} from './refresh-ui.js';
import {localDateTime,parseLocal} from './dates.js';
import {deviceZone,rowZone,zoneLabel,dayKey} from './timezone.js';
import {icon} from './icons.js';
import {timerAmounts,timerRecord} from './timer.js';
import {stats,totals,daily,validate,periodTotals,weightTrend,weightWeek} from './model.js';
const $=s=>document.querySelector(s), el=id=>document.getElementById(id), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const labels={breast:'Breastfeed',bottle:'Bottle feed',pump:'Milk expression',nappy:'Nappy',weight:'Weigh-in',note:'Note',vomit:'Spit-up',medication:'Medication'};
let config={babyName:'Baby',timeZone:'UTC'};
const date=(t,timeZone=deviceZone())=>new Intl.DateTimeFormat('en-AU',{timeZone,day:'numeric',month:'short',year:'numeric'}).format(new Date(t));
const homeRow=e=>rowZone(e,deviceZone(),config.timeZone),rowDate=e=>date(e.at,homeRow(e));
const time=t=>new Intl.DateTimeFormat('en-AU',{timeZone:deviceZone(),hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date(t));
const newId=()=>crypto.randomUUID?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
const local=(t,timeZone=deviceZone())=>localDateTime(t,timeZone);
let feedMode='timer';
// timerReady is null until the first answer, then says whether the shared timer can be reached.
let feedTimer=localTimer.active||{status:'idle',revision:1},timerOffset=0,timerReady=null,finishingTimer=null;
let openedAt=null,draftId='',events=[],loaded=false,editing=null,type='breast',limit=60,filter='all',pendingImport=[],pendingMedications=[],busy=false,toastTimer;
function toast(text,duration=5000){const node=el('toast');node.textContent=text;node.style.display='block';node.classList.remove('toast-fading');clearTimeout(toastTimer);toastTimer=setTimeout(()=>{node.classList.add('toast-fading');toastTimer=setTimeout(()=>{node.style.display='none';node.classList.remove('toast-fading');},300);},duration);}
async function api(path,method='GET',data,signal){signal=signal||AbortSignal.timeout(12000);const r=await fetch('/api/'+path,{method,signal,credentials:'same-origin',headers:method==='GET'?{}:{'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});if(!r.ok){let msg;try{msg=(await r.json()).error;}catch{msg=r.status===401?'Please sign in or configure private access.':'Could not reach the tracker.';}throw Object.assign(Error(msg||'Request failed'),{status:r.status});}return r.json();}
// No status means the request never got an answer.
const unreachable=e=>!e.status||e.status>=500;
async function refresh(signal){const turn=++refreshStarted;try{await entryQueue.flush((path,method,data)=>api(path,method,data,signal));const [d,t,c,m]=await Promise.all([api('events','GET',undefined,signal),api('timer','GET',undefined,signal),api('config','GET',undefined,signal),api('medications','GET',undefined,signal)]);if(turn<refreshApplied)return;refreshApplied=turn;medications=m.medications;config=c;applyConfiguration();events=entryQueue.merge(d.events);try{localStorage.setItem('romi-record-cache',JSON.stringify({events:d.events,config:c,medications}));}catch{/* Out of space: online use continues without an offline copy. */}await applyTimer(t);loaded=true;el('connection').textContent=entryQueue.items.length?`${entryQueue.items.length} not saved · check the time`:'Shared · synced at '+time(Date.now());render();}catch(e){if(turn<refreshApplied)throw e;if(timerReady===null&&!localTimer.active)feedTimer=savedTimer()||feedTimer;timerReady=false;events=entryQueue.merge(events);if(loaded)render();renderTimer();el('connection').textContent=loaded?`Offline${entryQueue.items.length?` · ${entryQueue.items.length} waiting to sync`:' · logs will sync later'}`:'Not connected';if(!loaded)el('entries').innerHTML='<div class="empty">'+esc(e.message)+'</div>';throw e;}}
function savedRecords(){try{return JSON.parse(localStorage.getItem('romi-record-cache')||'null');}catch{return null;}}
const TIMER_COPY='romi-shared-timer';
function savedTimer(){try{return JSON.parse(localStorage.getItem(TIMER_COPY)||'null');}catch{return null;}}
function shareTimer(d){feedTimer=d.timer;timerOffset=d.serverNow-Date.now();try{localStorage.setItem(TIMER_COPY,JSON.stringify(d.timer));}catch{/* Out of space. */}}
// Show this phone's last copy straight away instead of waiting for the network.
function showSavedRecords(){const saved=savedRecords();if(!saved)return;events=entryQueue.merge(saved.events);medications=saved.medications||[];if(saved.config)config=saved.config;loaded=true;render();}
async function applyTimer(d){
 timerOffset=d.serverNow-Date.now();timerReady=true;
 if(localTimer.active){feedTimer=localTimer.active;return;}
 if(localTimer.hasEnded(d.timer)){feedTimer={status:'idle',revision:0};d=await api('timer','POST',{action:'discard',revision:d.timer.revision});}
 shareTimer(d);
}
function renderActivityStrip(){
 const row=events.filter(e=>!e.deleted&&Date.parse(e.at)<=Date.now()).sort((a,b)=>b.at.localeCompare(a.at))[0];
 if(!row){el('last-activities').hidden=true;return;}el('last-activities').hidden=false;
 const m=Math.max(0,Math.floor((Date.now()-Date.parse(row.at))/60000)),age=m<1?'Just now':m<60?`${m} min ago`:m<1440?`${Math.floor(m/60)}h ${m%60}m ago`:`${Math.floor(m/1440)}d ago`;
 el('last-activities').innerHTML=`<article><span class="last-activity-icon" aria-hidden="true">${icon(row.type)}</span><div class="last-activity-copy"><small>Last logged</small><strong>${esc(title(row))}</strong></div><time datetime="${esc(row.at)}">${age}</time></article>`;
}

function weightConditions(){
 const weighing=type==='weight',weighted=weighing&&el('weight-mode').value==='weighted-feed';
 el('weight-conditions').hidden=!weighing;el('weighted-after-field').hidden=!weighted;el('weight-clothing').hidden=!weighing||weighted;
 el('weight-before').required=weighted;el('weight-after').required=weighted;
 if(weighing){for(const id of ['when-field','date-only-field','amount-field','scale-field','notes-details'])el(id).hidden=weighted;el('amount').required=!weighted;el('editor-title').textContent=(editing?'Edit ':'Log ')+(weighted?'weighted feed':'weigh-in');el('save').textContent='Save '+(weighted?'weighted feed':'weigh-in');}
 document.querySelectorAll('[data-weight-mode]').forEach(b=>{const selected=b.dataset.weightMode===el('weight-mode').value;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));});
 const before=Number(el('weight-before').value),after=Number(el('weight-after').value);el('weighted-difference').textContent=before&&after?`Weight change: ${signed(after-before)} g${after>=before?` · ≈${Number((after-before).toFixed(1))} ml estimated`:''}`:'';
}

function renderLastBreastReminder(){
 const last=events.filter(e=>e.type==='breast'&&!e.deleted&&Date.parse(e.at)<=Date.now()).sort((a,b)=>b.at.localeCompare(a.at))[0];
 const side=last?({left:'Left',right:'Right',both:'Both sides'}[last.side]||'Side not recorded'):'';
 el('timer-last-breast').innerHTML=last?`<span class="timer-last-label">Last breastfeed</span><strong>${esc(side)}</strong><span class="timer-last-time">${esc(feedWhen(last.at,deviceZone()))}</span>`:'<strong>No feeds yet</strong><span class="timer-last-time">Your last breastfeed will appear here.</span>';
}
function windowRows(days=1,end=Date.now()){return events.filter(e=>!e.deleted&&Date.parse(e.at)>end-days*86400000&&Date.parse(e.at)<=end);}
const known=(n,unknown)=>`${unknown?'≥ ':''}${n} ml${unknown?' + '+unknown+' unknown':''}`;
const signed=(n,digits=0)=>`${n>0?'+':''}${Number(n).toFixed(digits)}`;
function metric(label,value,detail,average,unit=''){
 return `<div class="recap-metric"><span class="metric-label">${label}</span><strong class="metric-number">${value}${unit?`<span class="unit">${unit}</span>`:''}</strong><span class="metric-detail">${detail}</span><span class="metric-average">${average||'&nbsp;'}</span></div>`;
}
function recap(days,end){
 const t=periodTotals(events,days,end),avg=(n,u='')=>days===7?`${(n/7).toFixed(1)}${u} / day`:'';
 const recapMetric=(label,value,detail,average,unit='')=>days===7?metric(label,(String(value).startsWith('≥')?'≥ ':'')+(Number(String(value).replace('≥','').trim())/7).toFixed(1),detail,`7-day total: ${value}${unit?' '+unit:''}`,unit?unit+'/day':'/day'):metric(label,value,detail,average,unit);
 const milkBreakdown=`${t.bottles} bottles · ${t.ebmMl} EBM / ${t.formulaMl} formula${t.unspecifiedMl?' / '+t.unspecifiedMl+' unknown type':''}`;
 const milkUnknown=t.unknownBottles?` · ${t.unknownBottles} amount unknown`:'';
 return `<article class="recap-column" aria-label="Last ${days===1?'24 hours':'7 days'}"><h3>${days===1?'24 hours':'7 days'}<small>${days===1?'Live totals':'Daily averages · spit-up total'}</small></h3>`+
  recapMetric('Breastfeeds',t.breast,t.timedBreast?`${minutes(t.breastSeconds)} min logged · ${t.timedBreast}/${t.breast} timed · avg ${minutes(t.breastSeconds/t.timedBreast)} min/feed`:'Duration unrecorded',avg(t.breast))+
  recapMetric('Bottle milk',`${t.unknownBottles?'≥ ':''}${t.bottleMl}`,milkBreakdown+milkUnknown,avg(t.bottleMl,' ml known'),'ml')+
  recapMetric('Wet nappies',t.wet,`${t.wetSmall} light · ${t.wetMedium} medium · ${t.wetHeavy} heavy${t.wetUnspecified?' · '+t.wetUnspecified+' size unrecorded':''}`,avg(t.wet))+
  recapMetric('Dirty nappies',t.poo,`${t.pooSmall} small · ${t.pooMedium} medium · ${t.pooBig} large${t.pooUnspecified?' · '+t.pooUnspecified+' size unknown':''}`,avg(t.poo))+
  recapMetric('Milk expressed',`${t.unknownPumps?'≥ ':''}${t.pumpMl}`,`${t.pumps} sessions${t.unknownPumps?' · '+t.unknownPumps+' amount unknown':''}`,avg(t.pumpMl,' ml known'),'ml')+
  metric('Spit-up',t.vomit,`${t.vomitSmall} small · ${t.vomitBig} large`,days===7?'Total over 7 days':'')+
  `<button class="summary-copy" data-summary="${days}">${icon('copy')} Copy nurse summary</button></article>`;
}
function render(){applyConfiguration();renderActivityStrip();
 const end=Date.now();
 el('today').textContent=new Intl.DateTimeFormat('en-AU',{timeZone:deviceZone(),weekday:'short',day:'numeric',month:'short'}).format(new Date(end));
 el('recaps').innerHTML=recap(1,end)+recap(7,end);
 const last=events.filter(e=>e.type==='breast'&&Date.parse(e.at)<=end).sort((a,b)=>b.at.localeCompare(a.at))[0];
 el('lastfeed').textContent=last?`Last breastfeed · ${date(last.at)}, ${time(last.at)}${last.side?' · '+last.side:''}`:'No breastfeeds recorded';
 timeline();renderWeights();renderTimer();renderMedications();renderLastBreastReminder();
 const days=daily(events,deviceZone(),config.timeZone);el('daily').innerHTML=table(['Date','Breastfeeds','Bottle milk · ml','Wet nappies','Heavy wet nappies','Dirty nappies','Milk expressed · ml','Spit-ups'],days.map(d=>[d.day,d.breast,known(d.bottleMl,d.unknownBottles),d.wet,d.wetHeavy,d.poo,known(d.pumpMl,d.unknownPumps),d.vomit]));
}
function weightCoverage(w){return `${w.recordedDays} ${w.recordedDays===1?'day':'days'} recorded · ${w.readingCount} readings${w.mixedScales?' · mixed scales':''}${w.unknownScales?' · scale unrecorded':''}`;}
function renderWeights(){
 const rows=weightTrend(events,Date.now(),deviceZone(),config.timeZone),week=weightWeek(events,Date.now(),deviceZone(),config.timeZone),last=week.latest;
 if(!last){
  el('weight-glance').innerHTML='<div class="weight-glance-card"><div><h2>Weight tracker</h2><p class="subtle">Start with a weigh-in.</p></div><button data-add="weight"><svg class="data-icon" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M16 7v18M7 16h18"/></svg> Add weight</button></div>';
  el('weight-summary').innerHTML='';el('weight-chart').innerHTML='';el('weights').innerHTML='<div class="empty">Weigh-ins on two different days are needed to calculate the trend.</div>';return;
 }
 const rate=week.gramsPerDay==null?'—':signed(week.gramsPerDay,1)+' g/day';
 el('weight-glance').innerHTML=`<div class="weight-glance-card"><div><h2>Latest weight · ${rowDate(last)}</h2><strong>${last.value.toLocaleString('en-AU')} g</strong><p class="subtle">${week.gramsPerDay==null?'7-day trend: more days needed':'7-day trend: '+rate}</p><p class="subtle">${weightCoverage(week)}</p></div><button data-view="growth">View growth</button></div>`;
 const scaleRows=growthScale==='*'?events:events.filter(e=>scaleName(e).toLocaleLowerCase()===growthScale.toLocaleLowerCase());
 const comparison=weightWeek(scaleRows,Date.now(),deviceZone(),config.timeZone);
 const names=scaleNames(events);el('weight-scale-filter').innerHTML='<option value="*">All scales</option><option value="">Scale not recorded</option>'+names.map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('');el('weight-scale-filter').value=growthScale;
 el('scale-comparison-note').textContent=growthScale==='*'?'All scales included. Each recorded day contributes one average to the 7-day trend.':`${growthScale||'Scale not recorded'} · 7-day trend: ${comparison.gramsPerDay==null?'more readings needed':signed(comparison.gramsPerDay,1)+' g/day'}`;
 const shown=comparison.latest;
 el('weight-summary').innerHTML=shown?`<div class="weight-stat"><small>Latest weight${growthScale==='*'?' · all scales':''}</small><strong>${shown.value.toLocaleString('en-AU')} g</strong><small>${rowDate(shown)} · ${esc(scaleName(shown)||'Scale not recorded')}</small></div><div class="weight-stat"><small>7-day trend · g/day</small><strong>${comparison.gramsPerDay==null?'—':signed(comparison.gramsPerDay,1)+' g/day'}</strong><small>${comparison.gramsPerDay==null?'Readings on two different days needed · ':''}${weightCoverage(comparison)}</small></div>`:'';
 el('weight-chart').innerHTML=weightChart(weightTrend(scaleRows,Date.now(),deviceZone(),config.timeZone));
 el('weights').innerHTML=[...weightTrend(scaleRows,Date.now(),deviceZone(),config.timeZone)].reverse().map(r=>`<article class="weight-record"><div class="weight-record-top"><div><strong>${r.value.toLocaleString('en-AU')} g</strong><div class="subtle">${rowDate(r)}${r.date_only?' · time unrecorded':' · '+time(r.at)}</div></div><button data-edit="${esc(r.id)}">Edit</button></div><p class="weight-change">${r.gain==null?'First recorded weigh-in':r.gramsPerDay==null?`${signed(r.gain)} g · same recorded date/time, rate unavailable`:`${signed(r.gain)} g since previous weigh-in`}</p><p class="subtle">Scale: ${esc(scaleName(r)||'Not recorded')}</p>${r.notes?'<p class="subtle">'+esc(r.notes)+'</p>':''}</article>`).join('');
}
function weightChart(rows){
 if(!rows.length)return '<div class="empty">No weigh-ins recorded for this scale.</div>';
 const width=640,height=230,left=55,right=22,top=26,bottom=48;
 const minT=Date.parse(rows[0].at),maxT=Date.parse(rows.at(-1).at),values=rows.map(r=>Number(r.value));
 const minV=Math.min(...values)-20,maxV=Math.max(...values)+20;
 const x=t=>left+(Date.parse(t)-minT)/(maxT-minT||1)*(width-left-right),y=v=>height-bottom-(v-minV)/(maxV-minV)*(height-top-bottom);
 const path=rows.map((r,i)=>`${i?'L':'M'}${x(r.at).toFixed(2)},${y(r.value).toFixed(2)}`).join(' ');
 const ticks=[minV,(minV+maxV)/2,maxV].map(v=>`<line x1="${left}" x2="${width-right}" y1="${y(v)}" y2="${y(v)}" stroke="#f4eadc20"/><text x="${left-8}" y="${y(v)+4}" text-anchor="end">${Math.round(v)}</text>`).join('');
 return `<svg class="weight-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="Recorded weight in grams from ${rowDate(rows[0])} to ${rowDate(rows.at(-1))}. Exact measurements and daily gains are listed below."><text x="12" y="16">grams</text>${ticks}<path d="${path}" fill="none" stroke="#b4b0a8" stroke-opacity=".55" stroke-width="2" stroke-dasharray="5 5"/>${rows.map(r=>`<circle cx="${x(r.at)}" cy="${y(r.value)}" r="6" fill="${scaleColor(scaleName(r))}"><title>${esc(rowDate(r))}: ${r.value} g · ${esc(scaleName(r)||'Scale not recorded')}</title></circle>`).join('')}<text x="${left}" y="${height-17}">${rowDate(rows[0])}</text><text x="${width-right}" y="${height-17}" text-anchor="end">${rowDate(rows.at(-1))}</text></svg><div class="scale-legend">${[...new Set(rows.map(scaleName))].map(n=>`<span><svg width="12" height="12" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="${scaleColor(n)}"/></svg>${esc(n||'Scale not recorded')}</span>`).join('')}</div>`;
}
function table(head,rows){return '<div class="table-scroll"><table><thead><tr>'+head.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
function transferLabel(result){return result.estimatedMl==null?'Transfer estimate unavailable · negative weight change':`Estimated transfer: ≈${Number(result.estimatedMl.toFixed(1))} ml`;}
function title(e){if(e.type==='medication'){const d=doseInfo(e);return `${d.skipped?'Skipped · ':''}${d.name} · ${d.dose}`;}if(e.type==='vomit')return 'Spit-up · '+(e.vomit_size==='big'?'large':'small');if(e.type==='bottle')return `Bottle feed · ${e.value==null?'unknown ml':e.value+' ml'} · ${e.milk==='ebm'?'EBM':e.milk==='formula'?'Formula':'milk type unrecorded'}`;if(e.type==='pump')return `Milk expressed · ${e.value==null?'unknown ml':e.value+' ml'}`;if(e.type==='weight'&&e.weight_context){const c=JSON.parse(e.weight_context);if(c.mode==='weighted-feed')return `Weighted feed · before ${e.value} g, after ${c.after} g · ${signed(c.after-e.value)} g${c.session_id?' · linked to breastfeed':''}${c.clothing?' · '+c.clothing:''}`;}if(e.type==='weight')return 'Weigh-in · '+e.value+' g'+(e.weight_context&&JSON.parse(e.weight_context).clothing?' · '+JSON.parse(e.weight_context).clothing:'')+(scaleName(e)?' · '+scaleName(e):'');if(e.type==='breast')return 'Breastfeed'+(e.side?' · '+e.side:'')+(e.duration_seconds==null?'':` · ${minutes(e.duration_seconds)} min`)+(e.left_seconds!=null||e.right_seconds!=null?` (L ${minutes(e.left_seconds||0)} / R ${minutes(e.right_seconds||0)})`:'')+(sessionTransfer(events,e.id)?' · '+transferLabel(sessionTransfer(events,e.id)):'');if(e.type==='nappy')return [e.wet?'Wet'+(e.wet_size?' ('+(e.wet_size==='small'?'light':e.wet_size)+')':''):'',e.poo?'Dirty'+(e.poo_size?' ('+(e.poo_size==='big'?'large':e.poo_size)+')':''):''].filter(Boolean).join(' + ');return 'Note';}
function timeline(){const rows=events.filter(e=>filter==='all'||filter===e.type).sort((a,b)=>b.at.localeCompare(a.at));let previous='';el('entries').innerHTML=rows.slice(0,limit).map(e=>{const day=rowDate(e),heading=previous===day?'':`<div class="day-label">${day}</div>`;previous=day;return `${heading}<div class="entry"><time>${e.date_only?'—':time(e.at)}</time><span class="entry-icon">${icon(e.type)}</span><div><div class="entry-title">${esc(title(e))}</div>${e.notes?'<div class="entry-note">'+esc(e.notes)+'</div>':''}</div><button ${e.pending?'data-undo-pending':'data-edit'}="${esc(e.id)}">${e.pending?'Cancel pending':'Edit'}</button></div>`;}).join('')||'<div class="empty">The little things start here.<br>Tap an activity to add your first entry.</div>';el('more').hidden=rows.length<=limit;}
function syncChoices(){document.querySelectorAll('[data-choice]').forEach(input=>{input.checked=input.value===el(input.dataset.choice).value;});document.querySelectorAll('[data-amount]').forEach(b=>b.classList.toggle('selected',Number(b.dataset.amount)===Number(el('amount').value)&&el('amount').value!==''));}
function updateSizes(){el('wet-size-field').hidden=!el('wet').checked;el('poo-size-field').hidden=!el('poo').checked;}
function openEditor(t,e){
 if(!loaded){toast('Connect to your tracker before logging.');return;}
 if(e?.pending){toast('This entry is waiting to sync. Use Cancel pending in the timeline to remove it.');return;}finishingTimer=null;type=t;editing=e||null;draftId=e?.id||newId();el('entry-form').reset();
 el('editor-title').textContent=(e?'Edit ':'Log ')+labels[t].toLowerCase();el('at').type='datetime-local';el('at').value=local(e?.at||Date.now(),e?homeRow(e):undefined);
 el('amount-field').hidden=!['bottle','pump','weight'].includes(t);el('amount-label').textContent=t==='weight'?'Weight · grams':'Amount · ml';
 el('amount').value=e?.value??'';el('amount').max=t==='weight'?30000:2000;el('amount').required=t==='weight'||(t==='bottle'&&!e);
 el('date-only-field').hidden=t!=='weight';el('date-only').checked=!!e?.date_only;el('amount-presets').hidden=t==='weight';el('amount-help').textContent=t==='weight'?'Enter the scale reading in grams. Choose the scale below. Add clothing details in a note.':t==='bottle'&&!e?'Enter the amount offered in ml.':'Leave blank if the quantity is unknown.';
 el('weight-conditions').hidden=t!=='weight';const wc=weightedContext(e||{});el('weighted-session').innerHTML='<option value="">No linked session</option>'+events.filter(row=>!row.deleted&&row.type==='breast'&&Date.parse(row.at)<=Date.now()).sort((a,b)=>b.at.localeCompare(a.at)).map(row=>`<option value="${esc(row.id)}">${esc(date(row.at)+' · '+time(row.at)+' · '+(row.side||'side unrecorded')+(row.duration_seconds!=null?' · '+minutes(row.duration_seconds)+' min':''))}</option>`).join('');if(wc.session_id&&!events.some(row=>row.type==='breast'&&row.id===wc.session_id))el('weighted-session').insertAdjacentHTML('beforeend',`<option value="${esc(wc.session_id)}">Previously linked session (unavailable)</option>`);el('weighted-session').value=wc.session_id||'';el('weight-mode').value=wc.mode||'weight';el('clothing').value=wc.clothing||'';el('weight-before').value=e?.value??'';el('weight-after').value=wc.after||'';weightConditions();
 el('scale-field').hidden=t!=='weight';el('scale').value=e?scaleName(e):'';el('scale-choices').innerHTML=scaleNames(events).map(n=>`<button type="button" data-scale="${esc(n)}">${esc(n)}</button>`).join('');
 el('minus').setAttribute('aria-label',t==='weight'?'Decrease weight by 10 grams':'Decrease amount by 10 ml');el('plus').setAttribute('aria-label',t==='weight'?'Increase weight by 10 grams':'Increase amount by 10 ml');
 el('side-field').hidden=t!=='breast';el('milk-field').hidden=t!=='bottle';el('side').value=e?.side??'';el('milk').value=e?.milk??'ebm';
 const linked=t==='breast'&&e?sessionTransfer(events,e.id):null;el('session-transfer').hidden=!linked;el('session-transfer').textContent=linked?transferLabel(linked)+' · from linked weighted feed':'';
 el('duration-field').hidden=t!=='breast';el('feed-mode').hidden=t!=='breast'||!!e||feedTimer.status!=='idle';el('timer-review-note').hidden=true;
 el('feed-minutes').value=e?.duration_seconds==null?'':(e.duration_seconds/60).toFixed(3).replace(/\.?0+$/,'');
 for(const side of ['left','right'])el(side+'-minutes').value=e?.[side+'_seconds']==null?'':(e[side+'_seconds']/60).toFixed(3).replace(/\.?0+$/,'');
 el('feed-split').open=false;
 el('nappy-field').hidden=t!=='nappy';el('sizes-field').hidden=t!=='nappy';el('wet').checked=!!e?.wet;el('poo').checked=!!e?.poo;
 el('wet-size').value=e?.wet_size||'';el('poo-size').value=e?.poo_size||'';el('vomit-field').hidden=t!=='vomit';el('vomit-size').value=e?.vomit_size||'small';
 document.querySelectorAll('.unknown-choice').forEach(choice=>choice.hidden=!e);
 el('notes').value=e?.notes||'';el('notes-details').open=!!e?.notes||t==='note';el('form-error').textContent='';el('delete').hidden=!e;el('save').disabled=false;el('save').textContent='Save '+labels[t].toLowerCase();
 el('dose-field').hidden=t!=='medication';if(t==='medication'){if(e){const d=doseInfo(e);doseMed={...(medications.find(m=>m.id===d.id)||{times_per_day:Infinity,min_hours:0}),...d};}el('dose-name').textContent=`${doseMed.skipped?'Skipped · ':''}${doseMed.name} · ${doseMed.dose}`;el('save').textContent='Save dose';}
 setFeedMode(t==='breast'&&!e&&feedTimer.status==='idle'?'timer':'manual');
 syncTimePrecision();openedAt=e?el('at').value:null;syncChoices();updateSizes();weightConditions();renderDoseWarning();openDialog(el('editor'));el('editor').querySelector('.sheet-body').scrollTop=0;
}
function setView(name){const target=el(name);if(!target)return;const changed=target.hidden;document.querySelectorAll('.view').forEach(x=>x.hidden=x.id!==name);document.querySelectorAll('[data-view]').forEach(x=>{if(x.closest('nav')){x.classList.toggle('active',x.dataset.view===name);x.setAttribute('aria-pressed',x.dataset.view===name?'true':'false');}});if(changed)reveal(target,{stagger:true});}
el('wet').onchange=()=>{updateSizes();if(el('wet').checked)reveal(el('wet-size-field'));};el('poo').onchange=()=>{updateSizes();if(el('poo').checked)reveal(el('poo-size-field'));};
el('weight-before').oninput=weightConditions;el('weight-after').oninput=weightConditions;
document.addEventListener('change',e=>{if(e.target.matches('[data-choice]')){el(e.target.dataset.choice).value=e.target.value;syncChoices();weightConditions();}});
el('weight-scale-filter').onchange=e=>{growthScale=e.target.value;renderWeights();};
document.addEventListener('click',e=>{
 const cancelPending=e.target.closest('[data-undo-pending]');if(cancelPending){const row=events.find(x=>x.id===cancelPending.dataset.undoPending);if(row){entryQueue.cancel(row);events=entryQueue.merge(events);render();refresh().catch(()=>{});}}

 const weightMode=e.target.closest('[data-weight-mode]');if(weightMode){el('weight-mode').value=weightMode.dataset.weightMode;weightConditions();reveal(el('weighted-after-field').hidden?el('amount-field'):el('weighted-after-field'));}
 const scaleButton=e.target.closest('[data-scale]');if(scaleButton){el('scale').value=scaleButton.dataset.scale;el('scale-choices').querySelectorAll('button').forEach(b=>b.classList.toggle('selected',b===scaleButton));}
 const add=e.target.closest('[data-add]'),edit=e.target.closest('[data-edit]'),view=e.target.closest('[data-view]'),f=e.target.closest('[data-filter]'),preset=e.target.closest('[data-amount]'),summary=e.target.closest('[data-summary]'),startFeed=e.target.closest('[data-start-feed]'),timerAction=e.target.closest('[data-timer-action]'),duration=e.target.closest('[data-minutes]');
 const mode=e.target.closest('[data-feed-mode]');if(mode){setFeedMode(mode.dataset.feedMode);reveal(el('editor').querySelector('.sheet-body'));}
 if(startFeed)timerCommand('start',startFeed.dataset.startFeed);
 if(timerAction)timerCommand(timerAction.dataset.timerAction,timerAction.dataset.side);
 if(duration){el('feed-minutes').value=duration.dataset.minutes;el('left-minutes').value='';el('right-minutes').value='';}
 if(add)openEditor(add.dataset.add);if(edit){const row=events.find(x=>x.id===edit.dataset.edit);if(row)openEditor(row.type,row);}
 if(view){setView(view.dataset.view);scrollToSection(document.querySelector('nav'));}
 if(f){filter=f.dataset.filter;limit=60;document.querySelectorAll('[data-filter]').forEach(b=>{b.classList.toggle('selected',b===f);b.setAttribute('aria-pressed',b===f?'true':'false');});timeline();reveal(el('entries'),{stagger:true});}
 if(preset){el('amount').value=preset.dataset.amount;syncChoices();}
 if(summary)copySummary(Number(summary.dataset.summary));
});
const enteredAt=()=>el('at').type==='date'?parseLocal(el('at').value+'T00:00',config.timeZone):parseLocal(el('at').value,deviceZone());
function syncTimePrecision(){const input=el('at'),current=input.value,dateOnly=type==='weight'&&el('date-only').checked;input.type=dateOnly?'date':'datetime-local';input.value=dateOnly?current.slice(0,10):current.length===10?current+'T12:00':current;}
el('date-only').onchange=syncTimePrecision;
el('now').onclick=()=>{el('at').value=el('at').type==='date'?local(Date.now()).slice(0,10):local(Date.now());renderDoseWarning();};el('at').oninput=renderDoseWarning;
function stepAmount(delta){el('amount').value=Math.max(0,Math.min(Number(el('amount').max),Number(el('amount').value||0)+delta));syncChoices();}
el('minus').onclick=()=>stepAmount(-10);el('plus').onclick=()=>stepAmount(10);el('amount').oninput=()=>{syncChoices();weightConditions();};
el('close').onclick=()=>closeDialog(el('editor'));el('more').onclick=()=>{limit+=60;timeline();reveal(el('entries'));};bindRefreshFeedback({button:el('refresh'),dialog:el('refresh-feedback'),refresh,notify:message=>toast(message,message==='Tracker refreshed.'?1000:5000)});
el('entry-form').onsubmit=async e=>{e.preventDefault();if(busy)return;try{if(!editing){if(type==='bottle'&&(!['ebm','formula'].includes(el('milk').value)||el('amount').value===''))throw Error('Choose the milk type and enter ml.');if(type==='nappy'&&el('wet').checked&&!el('wet-size').value)throw Error('Choose light, medium or heavy for the wet nappy.');if(type==='nappy'&&el('poo').checked&&!el('poo-size').value)throw Error('Choose small, medium or large for the stool.');}if(type==='breast'&&!editing&&!['left','right','both'].includes(el('side').value))throw Error('Choose left, right or both.');if(type==='medication'&&!editing){busy=true;el('save').disabled=true;const seen=shownDoseWarning;try{await refresh(AbortSignal.timeout(5000));}catch{}renderDoseWarning();if(shownDoseWarning&&!seen)throw Error('Another dose was just found. Check the time, then save again if it’s right.');}const record=validate({id:draftId,medication:type==='medication'?JSON.stringify({id:doseMed.id,name:doseMed.name,dose:doseMed.dose,day:enteredDoseDay(),skipped:doseMed.skipped}):'',at:editing&&el('at').value===openedAt?editing.at:enteredAt(),type,weight_context:type==='weight'?JSON.stringify({mode:el('weight-mode').value,clothing:el('weight-mode').value==='weighted-feed'?'':el('clothing').value,...(el('weight-mode').value==='weighted-feed'?{after:Number(el('weight-after').value),session_id:el('weighted-session').value}:{})}):'',scale:type==='weight'&&el('weight-mode').value!=='weighted-feed'?el('scale').value:'',value:type==='weight'&&el('weight-mode').value==='weighted-feed'?Number(el('weight-before').value):el('amount').value===''?null:Number(el('amount').value),side:el('side').value,milk:el('milk').value,wet:el('wet').checked,poo:el('poo').checked,wet_size:el('wet-size').value,poo_size:el('poo-size').value,vomit_size:el('vomit-size').value,notes:el('notes').value,date_only:el('weight-mode').value!=='weighted-feed'&&el('date-only').checked,duration_seconds:durationInput('feed-minutes'),left_seconds:durationInput('left-minutes'),right_seconds:durationInput('right-minutes'),revision:editing?.revision||0},config.timeZone);busy=true;el('save').disabled=true;if(finishingTimer)await finishFeed(record);else if(editing)await api('events/'+editing.id,'PUT',record).catch(needsConnection);else{entryQueue.add(record);events=entryQueue.merge(events);render();}await closeDialog(el('editor'));refresh().catch(()=>toast('Saved on this phone · waiting to sync.'));}catch(err){el('form-error').textContent=err.message;reveal(el('form-error'));scrollToSection(el('form-error'));if(finishingTimer)refresh().catch(()=>{});}finally{busy=false;el('save').disabled=false;}};
el('delete').onclick=async()=>{if(!editing||busy||!confirm('Delete this entry?'))return;busy=true;try{await api('events/'+editing.id,'DELETE',{revision:editing.revision}).catch(needsConnection);await closeDialog(el('editor'));refresh().catch(()=>{});toast('Entry deleted.');}catch(e){el('form-error').textContent=e.message;}finally{busy=false;}};
function download(name,body,mime){const a=document.createElement('a'),u=URL.createObjectURL(new Blob([body],{type:mime}));a.href=u;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(u),1000);}
el('export').onclick=()=>{if(!loaded)return toast('Connect first.');download('romi-backup-'+new Date().toISOString().slice(0,10)+'.json',JSON.stringify({version:1,timeZone:deviceZone(),exportedAt:new Date().toISOString(),medications,events},null,2),'application/json');};
el('csv').onclick=()=>{if(!loaded)return toast('Connect first.');const keys=['id','at','type','value','milk','side','wet','wet_size','poo','poo_size','vomit_size','date_only','duration_seconds','left_seconds','right_seconds','scale','weight_context','medication','notes'];const cell=x=>'"'+String(x??'').replace(/^[=+@-]/,'\t$&').replace(/"/g,'""')+'"';download('romi-records.csv',[keys,...events.map(e=>keys.map(k=>e[k]))].map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv');};
function reviewImport(data){if(!loaded)return toast('Connect first.');const rows=data.events||data;if(!Array.isArray(rows)||!rows.length||rows.length>500)throw Error('Choose a backup with 1–500 entries.');pendingImport=rows.map(e=>validate(e,config.timeZone));pendingMedications=(data.medications||[]).map(validateMedication);const t=totals(pendingImport);el('import-details').innerHTML=`<p>${pendingImport.length} entries · ${t.breast} breastfeeds · ${t.wet} wet nappies · ${t.poo} dirty nappies · ${known(t.bottleMl,t.unknownBottles)} in bottles · ${t.vomit} spit-ups.</p><p class="warning">${esc(data.assumptions||'Matching IDs are skipped. Existing entries are never overwritten by a restore. Review the source backup before proceeding.')}</p>`;openDialog(el('import-dialog'));}

el('restore').onchange=async e=>{try{const f=e.target.files[0];if(!f)return;if(f.size>2000000)throw Error('Backup is too large');reviewImport(JSON.parse(await f.text()));}catch(err){toast(err.message);}finally{e.target.value='';}};
el('cancel-import').onclick=()=>closeDialog(el('import-dialog'));el('confirm-import').onclick=async()=>{if(busy)return;busy=true;el('confirm-import').disabled=true;try{if(pendingMedications.length)await api('medications','POST',pendingMedications);await api('events','POST',pendingImport);await closeDialog(el('import-dialog'));await refresh();toast('Backup restored.');}catch(e){toast(e.message);}finally{busy=false;el('confirm-import').disabled=false;}};
// Medications: the sheet lists current ones to tick off, or adds a new one.
function doseMoment(t){return dayKey({at:t})===dayKey({at:Date.now()})?time(t):`${date(t)}, ${time(t)}`;}
const dayName=day=>new Intl.DateTimeFormat('en-AU',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short'}).format(new Date(day));
function medicationCard(m){
 const s=medicationStatus(m,events),count=s.doses.length,slots=Math.max(m.times_per_day,count),done=count>=m.times_per_day,waiting=s.waitMs>0,left=m.times_per_day-count;
 const ticks=Array.from({length:slots},(_,i)=>{const e=s.doses[i],skipped=e&&doseInfo(e).skipped;return `<li class="${skipped?'skipped':e?'done':''}"><span aria-hidden="true">${skipped?'–':e?'✓':''}</span><small>${skipped?'Skipped':e?time(e.at):`Dose ${i+1}`}</small></li>`;}).join('');
 const next=waiting?`<p class="dose-wait">Wait until ${doseMoment(s.readyAt)} · ${elapsed(Math.ceil(s.waitMs/60000)*60000)} to go</p>`:done?`<p class="dose-ok">${s.doses.some(e=>doseInfo(e).skipped)?'All doses ticked or skipped today':`All ${m.times_per_day} logged today`}</p>`:s.readyAt?`<p class="dose-ok">${m.min_hours}h gap has passed</p>`:'';
 return `<article class="medication-card"><div class="medication-top"><div><h3>${esc(m.name)}</h3><p class="subtle">${esc(m.dose)} · ${m.times_per_day}× a day${m.min_hours?` · at least ${m.min_hours}h apart`:''}</p></div><button type="button" data-medication-edit="${esc(m.id)}">Edit</button></div>`+
  (s.late?`<p class="dose-late"><strong>Still on ${s.yesterday?'yesterday, ':''}${dayName(s.day)}</strong>Tick or skip ${left===1?'the last dose':`the last ${left} doses`} to start today.</p>`:'')+
  `<p class="dose-since">${s.last?`<strong>${elapsed(s.sinceMs)}</strong> since last dose <small>${esc(feedWhen(s.last.at,deviceZone()))}</small>`:'No doses logged yet'}</p>${next}`+
  `<ul class="dose-ticks" aria-label="${count} of ${m.times_per_day} doses ticked or skipped for ${dayName(s.day)}">${ticks}</ul><button type="button" class="full-button${waiting||done?'':' primary'}" data-dose="${esc(m.id)}">${done?'Tick off a dose':`Tick off dose ${count+1} of ${m.times_per_day}`}</button>${done?'':`<button type="button" class="full-button dose-skip" data-dose-skip="${esc(m.id)}">Skip dose ${count+1}</button>`}</article>`;
}
function renderMedications(){
 if(!el('medication-dialog').open)return;
 const open=el('medication-list').querySelector('details')?.open,active=medications.filter(m=>m.active),stopped=medications.filter(m=>!m.active);
 el('medication-list').innerHTML=(timerReady!==false?'':'<p class="warning">Offline. A dose logged on another phone may be missing here.</p>')+(active.map(medicationCard).join('')||'<div class="empty">No current medications.<br>Tap New medication to add one.</div>')+
  (stopped.length?`<details${open?' open':''}><summary>Stopped medications</summary>${stopped.map(m=>`<div class="medication-stopped"><span>${esc(m.name)} · ${esc(m.dose)}</span><button type="button" data-medication-restart="${esc(m.id)}">Restart</button></div>`).join('')}</details>`:'');
}
function setMedicationMode(mode,med=null){
 editingMedication=med;const form=mode==='form';
 el('medication-title').textContent=med?'Edit medication':'Medication';el('medication-mode').hidden=!!med;
 el('medication-list').hidden=form;el('medication-fields').hidden=!form;el('medication-footer').hidden=!form;el('medication-stop').hidden=!med;el('medication-error').textContent='';
 if(form)for(const [id,key] of [['name','name'],['dose','dose'],['times','times_per_day'],['hours','min_hours']])el('medication-'+id).value=med?.[key]||'';
 document.querySelectorAll('[data-medication-mode]').forEach(b=>{const on=b.dataset.medicationMode===mode;b.classList.toggle('selected',on);b.setAttribute('aria-pressed',String(on));});
 syncFills();renderMedications();
}
function syncFills(){document.querySelectorAll('[data-fill]').forEach(b=>b.classList.toggle('selected',el(b.dataset.fill).value===b.dataset.value));}
async function saveMedication(m,isNew){
 if(busy)return;busy=true;el('medication-save').disabled=true;
 try{const record=validateMedication(m);await api('medications'+(isNew?'':'/'+record.id),isNew?'POST':'PUT',record).catch(needsConnection);await refresh().catch(()=>{});setMedicationMode('list');}
 catch(e){el('medication-error').textContent=e.message;scrollToSection(el('medication-error'));}
 finally{busy=false;el('medication-save').disabled=false;}
}
const enteredDoseTime=()=>editing&&el('at').value===openedAt?editing.at:enteredAt();
const enteredDoseDay=()=>editing?editedDoseDay(doseMed,events,editing,enteredDoseTime()):doseDay(doseMed,events,enteredDoseTime());
async function skipDose(m){
 if(busy)return;
 const before=medicationStatus(m,events),slot=before.doses.length+1;
 if(!confirm(`Skip dose ${slot} of ${m.times_per_day} for ${dayName(before.day)}? It won’t count as given.`))return;
 busy=true;
 try{
  // Another phone may have ticked this dose in the meantime.
  try{await refresh(AbortSignal.timeout(5000));}catch{}
  const now=medicationStatus(m,events);
  if(now.day!==before.day||now.doses.length!==before.doses.length)return toast('This dose was just updated on another phone. Check the list.');
  entryQueue.add(validate({id:newId(),type:'medication',at:new Date().toISOString(),value:null,notes:'',medication:JSON.stringify({id:m.id,name:m.name,dose:m.dose,day:now.day,skipped:true})}));
  events=entryQueue.merge(events);render();refresh().catch(()=>toast('Saved on this phone · waiting to sync.'));
 }catch(e){toast(e.message);}finally{busy=false;}
}
function renderDoseWarning(){
 let warning='',position='';
 if(type==='medication'&&el('at').value){try{
  const day=enteredDoseDay(),others=dosesOnDay(doseMed,events,day,draftId).filter(e=>e.at<=enteredDoseTime());
  if(!doseMed.skipped)warning=doseWarning(doseMed,events,enteredDoseTime(),draftId,undefined,day);
  position=Number.isFinite(doseMed.times_per_day)?`Dose ${others.length+1} of ${doseMed.times_per_day} for ${dayName(day)}`:`Counts for ${dayName(day)}`;
 }catch{/* The time is incomplete while it is being typed. */}}
 el('dose-day').textContent=position;
 shownDoseWarning=warning;el('dose-warning').hidden=!warning;el('dose-warning').textContent=warning;
 if(type==='medication')el('save').textContent=warning?'Save anyway':'Save dose';
}
el('open-medications').onclick=()=>{
 if(!loaded){toast('Connect to your tracker before logging.');return;}
 openDialog(el('medication-dialog'));setMedicationMode(medications.some(m=>m.active)?'list':'form');el('medication-dialog').querySelector('.sheet-body').scrollTop=0;
 if(!busy)refresh().catch(()=>{});
};
el('medication-close').onclick=()=>closeDialog(el('medication-dialog'));
el('medication-form').onsubmit=e=>{e.preventDefault();const old=editingMedication;saveMedication({id:old?.id||newId(),revision:old?.revision,active:1,name:el('medication-name').value,dose:el('medication-dose').value,times_per_day:el('medication-times').value,min_hours:el('medication-hours').value},!old);};
el('medication-stop').onclick=()=>saveMedication({...editingMedication,active:0},false);
el('medication-fields').oninput=()=>{el('medication-error').textContent='';syncFills();};
el('medication-dialog').addEventListener('click',async e=>{
 const mode=e.target.closest('[data-medication-mode]'),edit=e.target.closest('[data-medication-edit]'),restart=e.target.closest('[data-medication-restart]'),dose=e.target.closest('[data-dose]'),skip=e.target.closest('[data-dose-skip]'),fill=e.target.closest('[data-fill]');
 const find=id=>medications.find(m=>m.id===id);
 if(mode)setMedicationMode(mode.dataset.medicationMode);
 if(edit)setMedicationMode('form',find(edit.dataset.medicationEdit));
 if(restart)saveMedication({...find(restart.dataset.medicationRestart),active:1},false);
 if(fill){el(fill.dataset.fill).value=fill.dataset.value;syncFills();}
 if(skip)skipDose(find(skip.dataset.doseSkip));
 if(dose){doseMed=find(dose.dataset.dose);await closeDialog(el('medication-dialog'));openEditor('medication');}
});
function medicationSummary(rows){
 const groups=new Map();for(const e of rows.filter(e=>e.type==='medication').sort((a,b)=>a.at.localeCompare(b.at))){const key=title(e);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(e);}
 return [...groups].map(([name,doses])=>doses.every(e=>doseInfo(e).skipped)?`${name}: ${doses.length}`:`${name}: ${doses.length} ${doses.length===1?'dose':'doses'}, last ${date(doses.at(-1).at)} ${time(doses.at(-1).at)}`).join('\n')||'None recorded';
}
async function copySummary(days=1){if(!loaded)return toast('Connect first.');const end=Date.now(),t=periodTotals(events,days,end);const weights=events.filter(e=>e.type==='weight'&&!e.weight_context?.includes('weighted-feed')&&Date.parse(e.at)<=end).sort((a,b)=>b.at.localeCompare(a.at)).slice(0,3);const summary=`${config.babyName} — recorded activity\n${date(end-days*86400000)} ${time(end-days*86400000)} to ${date(end)} ${time(end)} (${zoneLabel()})\n\nBreastfeeds: ${t.breast}\nActive feeding: ${minutes(t.breastSeconds)} minutes recorded (${t.timedBreast}/${t.breast} feeds timed); average ${t.timedBreast?minutes(t.breastSeconds/t.timedBreast):'unknown'} minutes per timed feed\nBottle top-ups: ${t.bottles}; ${known(t.bottleMl,t.unknownBottles)} offered\nEBM: ${t.ebmMl} ml; formula: ${t.formulaMl} ml; type unrecorded: ${t.unspecifiedMl} ml\nHeavy wet nappies: ${t.wetHeavy}\nAll wet nappies: ${t.wet} (${t.wetSmall} light, ${t.wetMedium} medium, ${t.wetHeavy} heavy, ${t.wetUnspecified} size unrecorded)\nDirty nappies: ${t.poo} (${t.pooSmall} small, ${t.pooMedium} medium, ${t.pooBig} large, ${t.pooUnspecified} size unrecorded)\nMilk expressed: ${t.pumps} sessions; ${known(t.pumpMl,t.unknownPumps)}\nSpit-up: ${t.vomit} (${t.vomitSmall} small, ${t.vomitBig} large)\n\nMedication given:\n${medicationSummary(windowRows(days,end))}\n\nLatest recorded weights:\n${weights.map(e=>`${rowDate(e)}: ${e.value} g · Scale: ${scaleName(e)||'not recorded'} — ${e.notes}`).join('\n')||'None recorded'}\n${(()=>{const w=weightWeek(events,end,deviceZone(),config.timeZone);return w.gramsPerDay!=null?'7-day weight trend: '+signed(w.gramsPerDay,1)+' g/day · '+weightCoverage(w)+'. Based on a straight-line fit to daily average weights over the seven calendar dates ending at the latest weigh-in. Different scales or clothing can affect this.':'7-day weight trend: readings on two different days in the latest seven-date window needed.';})()}\n\nBottle volumes are offered, not retained. Counts reflect logged entries only.\n\nNotes in this period:\n${windowRows(days,end).filter(e=>e.notes).sort((a,b)=>a.at.localeCompare(b.at)).map(e=>`${rowDate(e)} ${e.date_only?'(time unrecorded)':time(e.at)} ${title(e)}: ${e.notes}`).join('\n')||'None'}`;try{await navigator.clipboard.writeText(summary);toast('Nurse summary copied.');}catch{el('copy-text').value=summary;openDialog(el('copy-dialog'));}}
el('close-copy').onclick=()=>closeDialog(el('copy-dialog'));
setInterval(()=>{if(!el('editor').open&&!el('import-dialog').open&&!busy&&document.visibilityState==='visible')refresh().catch(()=>{});},20000);document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!busy)refresh().catch(()=>{});});

function minutes(seconds){return (Number(seconds)/60).toFixed(1).replace(/\.0$/,'');}
function durationInput(id){if(type==='breast'&&['left-minutes','right-minutes'].includes(id)&&el('left-minutes').value===''&&el('right-minutes').value===''&&el('feed-minutes').value!==''&&el('side').value===id.split('-')[0])return Math.round(Number(el('feed-minutes').value)*60);return type!=='breast'||el(id).value===''?null:Math.round(Number(el(id).value)*60);}
function clock(ms){const seconds=Math.floor(ms/1000);return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;}
let timerRenderKey='';
function renderTimer(){
 const card=el('feed-timer');card.hidden=feedTimer.status==='idle';if(card.hidden){timerRenderKey='';return;}
 const a=timerAmounts(feedTimer,Date.now()+timerOffset),total=a.left+a.right+a.generic;
 const key=[feedTimer.id,feedTimer.revision,feedTimer.status,busy,timerReady].join(':');
 const breakdown=`Left ${clock(a.left)} · Right ${clock(a.right)}${a.generic?' · Generic '+clock(a.generic):''}`;
 if(key===timerRenderKey){card.querySelector('.timer-clock').textContent=clock(total);el('timer-breakdown').textContent=breakdown;el('long-feed-warning').hidden=total<2*3600000;return;}timerRenderKey=key;
 card.innerHTML=`<div class="timer-card"><div class="section-title"><h2>${feedTimer.status==='running'?(feedTimer.side==='generic'?'Feeding':'Feeding · '+feedTimer.side):'Feed paused'}</h2></div><strong class="timer-clock">${clock(total)}</strong><p class="subtle"><span id="timer-breakdown">${breakdown}</span></p><p id="long-feed-warning" class="warning" ${total<2*3600000?'hidden':''}>This feed has been running a while. Review its duration before saving.</p><div class="timer-buttons"><button data-timer-action="switch" data-side="${feedTimer.side==='left'?'right':'left'}">Switch to ${feedTimer.side==='left'?'right':'left'}</button><button data-timer-action="${feedTimer.status==='paused'?'resume':'pause'}">${feedTimer.status==='paused'?'Resume':'Pause'}</button><button class="primary timer-finish" data-timer-action="review">Finish</button></div><details class="timer-options"><summary>More options</summary><p class="subtle">Started ${date(feedTimer.at)} at ${time(feedTimer.at)} · pauses excluded</p><button class="timer-discard" data-timer-action="discard">Discard timer</button></details>${localTimer.active||timerReady===false?'<p class="subtle">Timing on this phone. The feed will sync once it’s saved and you’re back online.</p>':''}</div>`;
 card.querySelectorAll('button').forEach(b=>b.disabled=busy);
}
function needsConnection(e){throw unreachable(e)?Error('Changing something already synced needs a connection. Try again when you’re online.'):e;}
async function finishFeed(record){
 if(!localTimer.active)try{await api('timer','POST',{action:'finish',revision:finishingTimer.revision,record});return;}catch(e){if(!unreachable(e))throw e;}
 entryQueue.add(record);feedTimer=localTimer.end(record.id);events=entryQueue.merge(events);render();
}
async function timerCommand(action,side){
 if(busy)return;
 if(action==='discard'&&!confirm('Discard this active timer without logging a feed?'))return;
 busy=true;renderTimer();
 try{
  const change=action==='review'?'pause':action,id=action==='start'?'timer-'+newId():undefined;
  if(!localTimer.active&&!timerReady)await api('timer','GET',undefined,AbortSignal.timeout(4000)).then(applyTimer).catch(()=>{timerReady=false;});
  let local=!!localTimer.active||!timerReady;
  if(!local)try{const d=await api('timer','POST',{action:change,side,id,revision:feedTimer.revision},AbortSignal.timeout(6000));shareTimer(d);}catch(e){if(!unreachable(e))throw e;local=true;timerReady=false;}
  // The same ID is used either way, so a request whose answer was lost can't create a second feed.
  if(local)feedTimer=localTimer.apply(feedTimer,change,side,Date.now()+timerOffset,id);
  if(action==='start'&&el('editor').open){await closeDialog(el('editor'));reveal(el('feed-timer'));scrollToSection(el('feed-timer'));}
  if(action==='review'){
   const snapshot={...feedTimer};openEditor('breast',timerRecord(snapshot,Date.now()+timerOffset));editing=null;finishingTimer=snapshot;el('delete').hidden=true;el('timer-review-note').hidden=false;el('editor-title').textContent='Review breastfeed';el('save').textContent='Save feed';
  }
 }catch(e){toast(e.message);try{await refresh();}catch{}}
 finally{busy=false;renderTimer();}
}
setInterval(()=>{if(feedTimer.status!=='idle')renderTimer();},1000);
setInterval(()=>{if(!busy&&document.visibilityState==='visible')api('timer').then(applyTimer).then(renderTimer).catch(()=>{timerReady=false;renderTimer();});},5000);

// Reuse the same drawings in log buttons, filters and timeline entries.
document.querySelectorAll('[data-icon]').forEach(node=>node.innerHTML=icon(node.dataset.icon));
document.querySelectorAll('[data-filter]').forEach(button=>{if(button.dataset.filter!=='all')button.insertAdjacentHTML('afterbegin',icon(button.dataset.filter));});

function setFeedMode(mode){
 renderLastBreastReminder();
 feedMode=mode;const timing=type==='breast'&&mode==='timer';
 el('timer-start-options').hidden=!timing;
 el('when-field').hidden=timing;el('side-field').hidden=type!=='breast'||timing;
 el('duration-field').hidden=type!=='breast'||timing;el('notes-details').hidden=timing;
 el('editor').querySelector('.sheet-footer').hidden=timing;
 document.querySelectorAll('[data-feed-mode]').forEach(b=>{b.classList.toggle('selected',b.dataset.feedMode===mode);b.setAttribute('aria-pressed',b.dataset.feedMode===mode?'true':'false');});
}

function applyConfiguration(){
 el('baby-greeting').textContent=`Hello, ${config.babyName}.`;
 el('time-zone-label').textContent=`When · ${zoneLabel()}`;
 el('trends-zone').textContent=`Calendar days in ${zoneLabel()}. First and last days may be incomplete.`;
 el('data-zone').textContent=`Times follow this phone’s clock, currently ${zoneLabel()}. When you travel, every entry is shown in the new local time.`;
}

installMotion();

window.addEventListener('online',()=>refresh().catch(()=>{}));
async function showOfflineStatus(){
 const ready='caches' in window&&!!await caches.match('/').catch(()=>null)&&!!navigator.serviceWorker?.controller;
 el('offline-status').textContent=ready?'✓ Ready to use offline on this phone.':'Not ready for offline use yet. Open Romi with a connection and wait a few seconds.';
}
if('serviceWorker' in navigator){navigator.serviceWorker.addEventListener('controllerchange',showOfflineStatus);navigator.serviceWorker.register('/sw.js').catch(()=>{});navigator.storage?.persist?.().catch(()=>{});}
showOfflineStatus();
setInterval(()=>{if(loaded){renderActivityStrip();renderMedications();}},60000);
// Last, so everything the first render uses is already defined.
try{showSavedRecords();}catch{/* An unreadable copy must not stop the app opening. */}
refresh().catch(()=>{});
