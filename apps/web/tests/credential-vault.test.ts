import test from 'node:test';
import assert from 'node:assert/strict';
import { withCredentialVault } from '../src/credential-vault.ts';
import type {HostClient,ProviderBinding,SecretHandle} from '@quixi/core/contracts';
const binding:ProviderBinding={providerId:'test',accountId:'a',destinationId:'d',transportId:'t'};
const password='long disposable passphrase';
function storage(){const map=new Map<string,string>();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>map.get(k)??null,setItem:(k:string,v:string)=>map.set(k,v),removeItem:(k:string)=>map.delete(k)}});return map;}
function host(){let handle:SecretHandle|null=null;return {async storeSecret(_id:string,b:ProviderBinding){handle={id:crypto.randomUUID(),binding:b,persistence:'session'};return handle;},async openSecret(){return handle;},async deleteSecret(){handle=null;}} as unknown as HostClient;}
test('encrypted vault reopens only with its passphrase and deleting a credential persists',async()=>{
 const disk=storage(),first=withCredentialVault(host());await first.host.storeSecret(crypto.randomUUID(),binding,new TextEncoder().encode('synthetic-api-secret'),null);await first.vault.enable(password);
 assert.ok(!JSON.stringify([...disk]).includes('synthetic-api-secret'));assert.ok(!JSON.stringify([...disk]).includes(password));
 const second=withCredentialVault(host());assert.equal(await second.host.openSecret(crypto.randomUUID(),binding),null);await assert.rejects(second.vault.unlock('wrong passphrase'),/Could not unlock/);await second.vault.unlock(password);
 const opened=await second.host.openSecret(crypto.randomUUID(),binding);assert.ok(opened);await second.host.deleteSecret(crypto.randomUUID(),opened);
 const third=withCredentialVault(host());await third.vault.unlock(password);assert.equal(await third.host.openSecret(crypto.randomUUID(),binding),null);
});
test('locking drops active credentials and stale tabs cannot overwrite a newer encrypted vault',async()=>{
 storage();const first=withCredentialVault(host());await first.vault.enable(password);const other=withCredentialVault(host());await other.vault.unlock(password);
 await first.host.storeSecret(crypto.randomUUID(),binding,new TextEncoder().encode('synthetic-api-secret'),null);
 await assert.rejects(other.host.storeSecret(crypto.randomUUID(),binding,new TextEncoder().encode('stale-value'),null),/another tab/);
 await first.vault.lock();assert.equal(await first.host.openSecret(crypto.randomUUID(),binding),null);await first.vault.unlock(password);assert.ok(await first.host.openSecret(crypto.randomUUID(),binding));
});
test('host mutation failure preserves the previously saved credential',async()=>{
 storage();let fail=false;const base=host();const original=base.storeSecret;
 base.storeSecret=async(...args)=>{if(fail)throw new Error('Host refused');return original(...args);};
 const vault=withCredentialVault(base);await vault.host.storeSecret(crypto.randomUUID(),binding,new TextEncoder().encode('original'),null);await vault.vault.enable(password);
 const scope=await vault.credentialScope(binding);fail=true;
 await assert.rejects(vault.host.storeSecret(crypto.randomUUID(),binding,new TextEncoder().encode('replacement'),null),/Host refused/);
 const reopened=withCredentialVault(host());await reopened.vault.unlock(password);assert.equal(await reopened.credentialScope(binding),scope);
});
