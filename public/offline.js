// Durable, idempotent queue for new entries. Edits to synced entries require a connection.
// An entry the server refuses stays in the queue without holding up the others.
export class EntryQueue {
 constructor(storage,key='romi-pending'){this.storage=storage;this.key=key;this.running=null;this.items=JSON.parse(storage.getItem(key)||'[]');}
 persist(){this.storage.setItem(this.key,JSON.stringify(this.items));}
 add(record){if(!this.items.some(x=>x.record.id===record.id))this.items.push({record});try{this.persist();}catch(e){this.items=this.items.filter(x=>x.record.id!==record.id);throw e;}}
 cancel(record){let item=this.items.find(x=>x.record.id===record.id);if(!item){item={record,sent:true};this.items.push(item);}item.cancelled=true;this.persist();}
 merge(rows){const map=new Map(rows.map(e=>[e.id,e]));for(const x of this.items){if(x.cancelled)map.delete(x.record.id);else map.set(x.record.id,{...x.record,pending:true});}return [...map.values()];}
 flush(api){if(this.running)return this.running;this.running=this.drain(api).finally(()=>this.running=null);return this.running;}
 async drain(api){const refused=new Set();for(let item;item=this.items.find(x=>!refused.has(x));){if(!item.cancelled){try{await api('events','POST',item.record);}catch(e){if(e.status!==400)throw e;refused.add(item);continue;}item.sent=true;this.persist();}if(item.cancelled){const rows=(await api('events')).events;const row=rows.find(e=>e.id===item.record.id);if(row)await api('events/'+row.id,'DELETE',{revision:row.revision});}this.items.splice(this.items.indexOf(item),1);this.persist();}}
}
