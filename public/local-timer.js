import {transition} from './timer.js';
// Keeps a feed timer on this phone while offline. It stays local until that feed is finished or discarded.
export class LocalTimer {
 constructor(storage,key='romi-local-timer'){this.storage=storage;this.key=key;const saved=JSON.parse(storage.getItem(key)||'{}');this.active=saved.active||null;this.ended=saved.ended||[];}
 persist(){this.storage.setItem(this.key,JSON.stringify({active:this.active,ended:this.ended}));}
 apply(timer,action,side,now,id){
  const next=transition(this.active||timer,action,side,now,id);
  if(next.status==='idle')return this.end((this.active||timer).id);
  this.active=next;this.persist();return next;
 }
 // The shared timer may still hold this feed; remembering its ID lets the next sync clear it.
 end(id){this.active=null;this.ended=[...this.ended.filter(x=>x!==id),id].slice(-20);this.persist();return {status:'idle',revision:0};}
 hasEnded(timer){return timer.status!=='idle'&&this.ended.includes(timer.id);}
}
