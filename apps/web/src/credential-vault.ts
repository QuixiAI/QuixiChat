import type { HostClient, ProviderBinding, SecretHandle } from '@quixi/core/contracts';
const storageKey = 'quixi.credentials.encrypted.v1';
const deviceStorageKey = 'quixi.credentials.device.v1';
const deviceDbName = 'quixi-device-keystore';
const deviceStoreName = 'keys';
const deviceKeyId = 'device-aes-gcm-v1';
const bindingKey = (b: ProviderBinding) => JSON.stringify([b.providerId,b.accountId,b.destinationId,b.transportId]);
const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const decode = (text: string) => Uint8Array.from(atob(text), c=>c.charCodeAt(0));
const encoder=new TextEncoder();
type Entry = { binding:ProviderBinding; value:string };
type Envelope = {version:1;salt:string;iv:string;ciphertext:string};
type DeviceEnvelope = {version:1;iv:string;ciphertext:string};

async function openDeviceKeyDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(deviceDbName, 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains(deviceStoreName)) req.result.createObjectStore(deviceStoreName);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function getDeviceKey(createIfMissing: boolean): Promise<CryptoKey | null> {
  const db = await openDeviceKeyDb();
  if (!db) return null;
  try {
    const existing = await new Promise<CryptoKey | null>((resolve) => {
      try {
        const tx = db.transaction(deviceStoreName, 'readonly');
        const req = tx.objectStore(deviceStoreName).get(deviceKeyId);
        req.onsuccess = () => resolve(req.result instanceof CryptoKey ? req.result : null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (existing || !createIfMissing) return existing;
    const generated = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(deviceStoreName, 'readwrite');
        tx.objectStore(deviceStoreName).put(generated, deviceKeyId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
    return generated;
  } finally {
    db.close();
  }
}

function parseEntries(raw: unknown): Record<string, Entry> | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, Entry>;
  if (Object.keys(record).length > 64) return null;
  for (const [id, entry] of Object.entries(record)) {
    if (!entry || !entry.binding || bindingKey(entry.binding) !== id || typeof entry.value !== 'string' || entry.value.length > 24000) return null;
  }
  return record;
}

/** Browser credential persistence: automatically remembers connections using a non-extractable
 * device key in IndexedDB, with optional passphrase-locked vault encryption. */
export function withCredentialVault<T extends HostClient>(base:T) {
  let revision=localStorage.getItem(storageKey);
  let key:CryptoKey|null=null, salt:Uint8Array<ArrayBuffer>|null=null;
  let entries:Record<string,Entry>={}; const handles=new Map<string,SecretHandle>();
  let deviceRestored=false;
  let queue=Promise.resolve();
  const serialized=<R>(fn:()=>Promise<R>):Promise<R>=>{const task=queue.then(()=>typeof navigator!=='undefined'&&navigator.locks?navigator.locks.request(storageKey,fn):fn());queue=task.then(()=>{},()=>{});return task;};
  const status=()=>({enabled:localStorage.getItem(storageKey)!==null,locked:localStorage.getItem(storageKey)!==null&&!key});
  const derive=async(password:string,bytes:Uint8Array<ArrayBuffer>)=>{
    const material=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveKey']);
    return crypto.subtle.deriveKey({name:'PBKDF2',salt:bytes,iterations:600000,hash:'SHA-256'},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  };
  const ensureDeviceRestored=async()=>{
    if(deviceRestored||status().enabled)return;
    deviceRestored=true;
    const text=localStorage.getItem(deviceStorageKey);
    if(!text||text.length>2_000_000)return;
    try {
      const envelope=JSON.parse(text) as DeviceEnvelope;
      if(envelope.version!==1)return;
      const iv=decode(envelope.iv);
      if(iv.length!==12)return;
      const deviceKey=await getDeviceKey(false);
      if(!deviceKey)return;
      const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:encoder.encode(deviceStorageKey)},deviceKey,decode(envelope.ciphertext));
      let parsed:Record<string,Entry>|null=null;
      try {parsed=parseEntries(JSON.parse(new TextDecoder().decode(bytes)));} finally {new Uint8Array(bytes).fill(0);}
      if(parsed)entries={...parsed,...entries};
    } catch {
      /* Ignore unreadable device cache; user can reconnect cleanly. */
    }
  };
  const persistDevice=async(next:Record<string,Entry>)=>{
    if(status().enabled)return;
    if(Object.keys(next).length===0){localStorage.removeItem(deviceStorageKey);return;}
    if(Object.keys(next).length>64)return;
    const deviceKey=await getDeviceKey(true);
    if(!deviceKey)return;
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const bytes=encoder.encode(JSON.stringify(next));
    try {
      const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(deviceStorageKey)},deviceKey,bytes);
      const encoded=JSON.stringify({version:1,iv:encode(iv),ciphertext:encode(new Uint8Array(ciphertext))});
      localStorage.setItem(deviceStorageKey,encoded);
    } catch {
      /* Ignore storage quota errors; credentials remain active for this session. */
    } finally {bytes.fill(0);}
  };
  const persist=async(next:Record<string,Entry>,targetKey=key,targetSalt=salt)=>{
    if(!targetKey||!targetSalt){await persistDevice(next);return;}
    if(localStorage.getItem(storageKey)!==revision){key=null;salt=null;throw new Error('Saved connections changed in another tab. Unlock them again.');}
    if(Object.keys(next).length>64)throw new Error('Saved credential limit reached.');
    const iv=crypto.getRandomValues(new Uint8Array(12));
    const bytes=encoder.encode(JSON.stringify(next));
    try {const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encoder.encode(storageKey)},targetKey,bytes);const encoded=JSON.stringify({version:1,salt:encode(targetSalt),iv:encode(iv),ciphertext:encode(new Uint8Array(ciphertext))});localStorage.setItem(storageKey,encoded);revision=encoded;} finally {bytes.fill(0);}
  };
  const vault={status,
    enable:(password:string)=>serialized(async()=>{await ensureDeviceRestored();if(status().enabled)throw new Error('Unlock the existing saved credentials first.');if(password.length<12||password.length>1024)throw new Error('Use a passphrase of 12–1024 characters.');const nextSalt=crypto.getRandomValues(new Uint8Array(16)),nextKey=await derive(password,nextSalt);await persist(entries,nextKey,nextSalt);localStorage.removeItem(deviceStorageKey);salt=nextSalt;key=nextKey;}),
    unlock:(password:string)=>serialized(async()=>{
      const text=localStorage.getItem(storageKey);if(!text||text.length>2_000_000)throw new Error('Saved credentials are unavailable.');
      let next:Record<string,Entry>,nextKey:CryptoKey,nextSalt:Uint8Array<ArrayBuffer>;
      try {const envelope=JSON.parse(text) as Envelope;if(envelope.version!==1)throw new Error();nextSalt=decode(envelope.salt);if(nextSalt.length!==16||decode(envelope.iv).length!==12)throw new Error();nextKey=await derive(password,nextSalt);const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(envelope.iv),additionalData:encoder.encode(storageKey)},nextKey,decode(envelope.ciphertext));let parsed:Record<string,Entry>|null=null;try{parsed=parseEntries(JSON.parse(new TextDecoder().decode(bytes)));}finally{new Uint8Array(bytes).fill(0);}if(!parsed)throw new Error();next=parsed;} catch {throw new Error('Could not unlock saved credentials. Check the passphrase.');}
      entries=next;key=nextKey;salt=nextSalt;revision=text;
    }),
    lock:()=>serialized(async()=>{for(const handle of handles.values())await base.deleteSecret(crypto.randomUUID(),handle);handles.clear();entries={};key=null;salt=null;}),
    forget:()=>serialized(async()=>{localStorage.removeItem(storageKey);localStorage.removeItem(deviceStorageKey);revision=null;key=null;salt=null;}),
  };
  const host:T={...base,
    async storeSecret(requestId,binding,value,replace){return serialized(async()=>{await ensureDeviceRestored();if(status().locked)throw new Error('Unlock saved credentials before connecting.');const next={...entries,[bindingKey(binding)]:{binding:structuredClone(binding),value:encode(value)}};await persist(next);let handle:SecretHandle;try{handle=await base.storeSecret(requestId,binding,value,replace);}catch(error){await persist(entries);throw error;}entries=next;handles.set(bindingKey(binding),handle);return handle;});},
    async openSecret(requestId,binding){return serialized(async()=>{await ensureDeviceRestored();if(status().locked)return null;const existing=await base.openSecret(requestId,binding);if(existing){handles.set(bindingKey(binding),existing);return existing;}const entry=entries[bindingKey(binding)];if(!entry)return null;const bytes=decode(entry.value);try{const handle=await base.storeSecret(requestId,binding,bytes,null);handles.set(bindingKey(binding),handle);return handle;}finally{bytes.fill(0);}});},
    async deleteSecret(requestId,handle){return serialized(async()=>{await ensureDeviceRestored();const next={...entries};delete next[bindingKey(handle.binding)];await persist(next);try{await base.deleteSecret(requestId,handle);}catch(error){await persist(entries);throw error;}entries=next;handles.delete(bindingKey(handle.binding));});},
  };
  if(typeof window!=='undefined')window.addEventListener('pagehide',()=>{entries={};key=null;salt=null;handles.clear();});
  const credentialScope=async(binding:ProviderBinding)=>{await ensureDeviceRestored();const value=entries[bindingKey(binding)]?.value;if(!value)return null;const bytes=encoder.encode(bindingKey(binding)+':'+value);try{return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');}finally{bytes.fill(0);}};
  return {host,vault,credentialScope};
}
