import type { HostClient, ProviderBinding, SecretHandle } from '@quixi/core/contracts';
const storageKey = 'quixi.credentials.encrypted.v1';
const bindingKey = (b: ProviderBinding) => JSON.stringify([b.providerId,b.accountId,b.destinationId,b.transportId]);
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decode = (text: string) => Uint8Array.from(atob(text), c=>c.charCodeAt(0));
const encoder=new TextEncoder();
type Entry = { binding:ProviderBinding; value:string };
type Envelope = {version:1;salt:string;iv:string;ciphertext:string};
/** Opt-in password-encrypted browser persistence. The unlocking key never leaves memory. */
export function withCredentialVault<T extends HostClient>(base:T) {
  let revision=localStorage.getItem(storageKey);
  let key:CryptoKey|null=null, salt:Uint8Array<ArrayBuffer>|null=null;
  let entries:Record<string,Entry>={}; const handles=new Map<string,SecretHandle>();
  let queue=Promise.resolve();
  const serialized=<R>(fn:()=>Promise<R>):Promise<R>=>{const task=queue.then(()=>typeof navigator!=='undefined'&&navigator.locks?navigator.locks.request(storageKey,fn):fn());queue=task.then(()=>{},()=>{});return task;};
  const status=()=>({enabled:localStorage.getItem(storageKey)!==null,locked:localStorage.getItem(storageKey)!==null&&!key});
  const derive=async(password:string,bytes:Uint8Array<ArrayBuffer>)=>{
    const material=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt:bytes,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  };
  const persist=async(next:Record<string,Entry>,targetKey=key,targetSalt=salt)=>{
    if(!targetKey||!targetSalt)return;
    if(localStorage.getItem(storageKey)!==revision){key=null;salt=null;throw new Error('Saved connections changed in another tab. Unlock them again.');}
    if(Object.keys(next).length>64)throw new Error('Saved credential limit reached.');
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const bytes=encoder.encode(JSON.stringify(next));
    try {const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(storageKey)},targetKey,bytes);const encoded=JSON.stringify({version:1,salt:encode(targetSalt),iv:encode(iv),ciphertext:encode(new Uint8Array(ciphertext))});localStorage.setItem(storageKey,encoded);revision=encoded;} finally {bytes.fill(0);}
  };
  const vault={status,
    enable:(password:string)=>serialized(async()=>{if(status().enabled)throw new Error('Unlock the existing saved credentials first.');if(password.length<12||password.length>1024)throw new Error('Use a passphrase of 12–1024 characters.');const nextSalt=crypto.getRandomValues(new Uint8Array(16)),nextKey=await derive(password,nextSalt);await persist(entries,nextKey,nextSalt);salt=nextSalt;key=nextKey;}),
    unlock:(password:string)=>serialized(async()=>{
      const text=localStorage.getItem(storageKey);if(!text||text.length>2_000_000)throw new Error('Saved credentials are unavailable.');
      let next:Record<string,Entry>,nextKey:CryptoKey,nextSalt:Uint8Array<ArrayBuffer>;
      try {const envelope=JSON.parse(text) as Envelope;if(envelope.version!==1)throw new Error();nextSalt=decode(envelope.salt);if(nextSalt.length!==16||decode(envelope.iv).length!==12)throw new Error();nextKey=await derive(password,nextSalt);const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(envelope.iv),additionalData:encoder.encode(storageKey)},nextKey,decode(envelope.ciphertext));try{next=JSON.parse(new TextDecoder().decode(bytes));}finally{new Uint8Array(bytes).fill(0);}if(!next||typeof next!=='object'||Array.isArray(next)||Object.keys(next).length>64)throw new Error();for(const [id,entry] of Object.entries(next))if(!entry.binding||bindingKey(entry.binding)!==id||typeof entry.value!=='string'||entry.value.length>24000)throw new Error();} catch {throw new Error('Could not unlock saved credentials. Check the passphrase.');}
      entries=next;key=nextKey;salt=nextSalt;revision=text;
    }),
    lock:()=>serialized(async()=>{for(const handle of handles.values())await base.deleteSecret(crypto.randomUUID(),handle);handles.clear();entries={};key=null;salt=null;}),
    forget:()=>serialized(async()=>{localStorage.removeItem(storageKey);revision=null;key=null;salt=null;}),
  };
  const host:T={...base,
    async storeSecret(requestId,binding,value,replace){return serialized(async()=>{if(status().locked)throw new Error('Unlock saved credentials before connecting.');const next={...entries,[bindingKey(binding)]:{binding:structuredClone(binding),value:encode(value)}};await persist(next);let handle:SecretHandle;try{handle=await base.storeSecret(requestId,binding,value,replace);}catch(error){await persist(entries);throw error;}entries=next;handles.set(bindingKey(binding),handle);return handle;});},
    async openSecret(requestId,binding){return serialized(async()=>{if(status().locked)return null;const existing=await base.openSecret(requestId,binding);if(existing){handles.set(bindingKey(binding),existing);return existing;}const entry=entries[bindingKey(binding)];if(!entry)return null;const bytes=decode(entry.value);try{const handle=await base.storeSecret(requestId,binding,bytes,null);handles.set(bindingKey(binding),handle);return handle;}finally{bytes.fill(0);}});},
    async deleteSecret(requestId,handle){return serialized(async()=>{const next={...entries};delete next[bindingKey(handle.binding)];await persist(next);try{await base.deleteSecret(requestId,handle);}catch(error){await persist(entries);throw error;}entries=next;handles.delete(bindingKey(handle.binding));});},
  };
  if(typeof window!=='undefined')window.addEventListener('pagehide',()=>{entries={};key=null;salt=null;handles.clear();});
  const credentialScope=async(binding:ProviderBinding)=>{const value=entries[bindingKey(binding)]?.value;if(!value)return null;const bytes=encoder.encode(bindingKey(binding)+':'+value);try{return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');}finally{bytes.fill(0);}};
  return {host,vault,credentialScope};
}
