import {jsonEvents} from './json/tokens.ts';
import {ScalarCollector,jsonPointer} from './json/metadata.ts';
import type {ImportByteSource} from './types.ts';
import type {ChatgptScanAction} from './chatgpt-scan.ts';
import type {JsonObject,JsonValue} from '@quixi/core/model';

const end=(kind:string)=>['objectEnd','arrayEnd','stringEnd','number','boolean','null'].includes(kind);
const wrapperArrayKeys=new Set(['conversations','chats']);
const messageArrayKeys=new Set(['responses','messages']);

function parseDateSeconds(value:JsonValue|undefined):number|null{
 if(typeof value==='number'&&Number.isFinite(value)&&value>=0)return value>1e11?value/1000:value;
 if(typeof value==='string'){
  const trimmed=value.trim();
  if(/^\d+(\.\d+)?$/.test(trimmed)){const n=Number(trimmed);if(Number.isFinite(n)&&n>=0)return n>1e11?n/1000:n;}
  const parsed=Date.parse(trimmed);
  if(Number.isFinite(parsed))return parsed/1000;
 }
 return null;
}

function normalizeGrokRole(raw:JsonValue|undefined):string|null{
 if(typeof raw!=='string')return null;
 const lower=raw.trim().toLowerCase();
 if(lower==='human'||lower==='user')return 'user';
 if(lower==='assistant'||lower==='grok'||lower==='model')return 'assistant';
 if(lower==='system')return 'system';
 if(lower==='tool'||lower==='function')return 'tool';
 return raw;
}

/**
 * Streaming scanner for xAI Grok exports:
 * - Official `prod-grok-backend.json`: `{ conversations: [{ conversation: { id, title, create_time, starred }, responses: [{ response: { _id, message, sender, create_time, parent_response_id, model, file_attachments } }] }] }`
 * - Flat Grok conversation arrays: `[{ id, title, create_time, responses/messages: [{ id/_id, message/text/content, sender/role, create_time/created_at, parent_response_id }] }]`
 */
export async function* scanGrok(source:ImportByteSource,sourceSha256:string,cancelled:()=>boolean=()=>false):AsyncGenerator<ChatgptScanAction>{
 let rootMode:'none'|'array'|'object'='none';
 let wrapperKey:string|null=null;
 let baseDepth=0;
 let conversation:number|null=null,groupKey='',threadStart=0,messagesSeen=false,fields:JsonObject={},threadTruncated:string[]=[];
 let activeMessageArrayKey:string|null=null;
 let index:number|null=null,start=0,metadata:JsonObject={},truncated:string[]=[],parts=0,attachments=0,previous:string|null=null;

 const threadFields=new Set(['id','conversation_id','uuid','title','name','create_time','created_at','modify_time','updated_at','starred','is_starred']);
 const messageFields=new Set(['_id','id','uuid','sender','role','author','create_time','created_at','timestamp','parent_response_id','parent_id','model']);

 const collector=new ScalarCollector(path=>{
  if(conversation===null)return false;
  const rel=baseDepth===0?path:path.slice(baseDepth);
  if(rel[0]!==conversation)return false;
  // Flat thread metadata
  if(rel.length===2&&threadFields.has(String(rel[1])))return true;
  // Wrapped thread metadata: conversation.{field}
  if(rel.length===3&&rel[1]==='conversation'&&threadFields.has(String(rel[2])))return true;
  // MongoDB Extended JSON dates for thread create_time: [..., 'create_time', '$date'] or [..., 'create_time', '$date', '$numberLong']
  if(rel[1]==='conversation'&&rel[2]==='create_time'&&rel[3]==='$date'&&(rel.length===4||(rel.length===5&&rel[4]==='$numberLong')))return true;
  if(rel[1]==='create_time'&&rel[2]==='$date'&&(rel.length===3||(rel.length===4&&rel[3]==='$numberLong')))return true;
  // Message metadata (flat or wrapped under `.response`)
  if(index!==null&&activeMessageArrayKey!==null&&rel[1]===activeMessageArrayKey&&rel[2]===index){
   if(rel.length===4&&messageFields.has(String(rel[3])))return true;
   if(rel.length===5&&rel[3]==='response'&&messageFields.has(String(rel[4])))return true;
   // MongoDB Extended JSON dates for message create_time
   if(rel[3]==='create_time'&&rel[4]==='$date'&&(rel.length===5||(rel.length===6&&rel[5]==='$numberLong')))return true;
   if(rel[3]==='response'&&rel[4]==='create_time'&&rel[5]==='$date'&&(rel.length===6||(rel.length===7&&rel[6]==='$numberLong')))return true;
  }
  return false;
 },(path,value,cut)=>{
  const rel=baseDepth===0?path:path.slice(baseDepth);
  if(index!==null&&activeMessageArrayKey!==null&&rel[1]===activeMessageArrayKey&&rel[2]===index){
   const key=rel[3]==='response'?String(rel[4]):String(rel[3]);
   metadata[key]=value;
   if(cut&&truncated.length<32)truncated.push(key);
  }else{
   const key=rel[1]==='conversation'?String(rel[2]):String(rel[1]);
   fields[key]=value;
   if(cut&&threadTruncated.length<32)threadTruncated.push(key);
  }
 });

 for await(const event of jsonEvents(source.open(),{cancelled})){
  const path=event.path;
  if(rootMode==='none'){
   if(path.length===0&&event.kind==='arrayStart'){rootMode='array';baseDepth=0;continue;}
   if(path.length===0&&event.kind==='objectStart'){rootMode='object';baseDepth=1;continue;}
   throw new Error('Supported Grok profile requires a conversations object or array');
  }
  if(rootMode==='object'&&wrapperKey===null){
   if(path.length===1&&event.kind==='arrayStart'&&wrapperArrayKeys.has(String(path[0]))){
    wrapperKey=String(path[0]);
   }
   continue;
  }
  if(rootMode==='object'&&(path.length===0||path[0]!==wrapperKey))continue;

  const rel=baseDepth===0?path:path.slice(baseDepth);

  if(event.kind==='objectStart'&&rel.length===1&&typeof rel[0]==='number'){
   conversation=rel[0];
   groupKey=JSON.stringify([sourceSha256,conversation]);
   threadStart=event.offset;
   fields={};
   threadTruncated=[];
   messagesSeen=false;
   activeMessageArrayKey=null;
   previous=null;
  }
  if(conversation===null){
   if(rel.length>0)throw new Error('Grok conversation entries must be objects');
   continue;
  }

  if(rel.length===2&&event.kind==='arrayStart'&&messageArrayKeys.has(String(rel[1]))){
   messagesSeen=true;
   activeMessageArrayKey=String(rel[1]);
  }
  if(rel.length===2&&event.kind==='arrayEnd'&&activeMessageArrayKey!==null&&String(rel[1])===activeMessageArrayKey){
   activeMessageArrayKey=null;
  }

  if(activeMessageArrayKey!==null&&rel.length===3&&rel[1]===activeMessageArrayKey&&event.kind==='objectStart'){
   index=Number(rel[2]);
   start=event.offset;
   metadata={};
   truncated=[];
   parts=0;
   attachments=0;
  }
  if(activeMessageArrayKey!==null&&rel.length===3&&rel[1]===activeMessageArrayKey&&(event.kind==='arrayStart'||(end(event.kind)&&event.kind!=='objectEnd'))){
   throw new Error('Grok response entries must be objects');
  }

  collector.accept(event);

  if(index!==null&&activeMessageArrayKey!==null&&rel[1]===activeMessageArrayKey&&rel[2]===index){
   // Check flat or wrapped `.response` field path
   const msgRel=rel[3]==='response'?rel.slice(4):rel.slice(3);
   // Array parts or attachments
   if(end(event.kind)&&msgRel.length===2&&typeof msgRel[1]==='number'){
    const field=String(msgRel[0]);
    if(field==='parts'||field==='content'){
     const order=parts++;
     yield{kind:'work',groupKey,record:{key:JSON.stringify(['part',index,order]),parentKey:JSON.stringify(['index',index]),byteStart:event.offset,byteEnd:event.end,payload:{kind:'part',index:order,locator:jsonPointer(path),providerShape:'gemini-part'}}};
    }else if(field==='file_attachments'||field==='attachments'||field==='files'){
     const order=attachments++;
     yield{kind:'work',groupKey,record:{key:JSON.stringify(['attachment',index,order]),parentKey:JSON.stringify(['index',index]),byteStart:event.offset,byteEnd:event.end,payload:{kind:'attachment',index:order,locator:jsonPointer(path),providerShape:'grok'}}};
    }
   }
   // Scalar message/text/content string
   if(event.kind==='stringEnd'&&msgRel.length===1&&(msgRel[0]==='message'||msgRel[0]==='text'||msgRel[0]==='content')){
    if(metadata.textStart===undefined){
     metadata.textStart=event.offset;
     metadata.textEnd=event.end;
     metadata.textLocator=jsonPointer(path);
    }
   }
  }

  // Response/message object end
  if(index!==null&&activeMessageArrayKey!==null&&event.kind==='objectEnd'&&rel.length===3&&rel[1]===activeMessageArrayKey&&rel[2]===index){
   const rawId=metadata._id??metadata.id??metadata.uuid;
   const nativeId=typeof rawId==='string'&&rawId.length&&!truncated.includes('_id')&&!truncated.includes('id')&&!truncated.includes('uuid')?rawId:`grok-msg-${index}`;
   const hasExplicitParent=Object.hasOwn(metadata,'parent_response_id')||Object.hasOwn(metadata,'parent_id');
   const explicitParent=Object.hasOwn(metadata,'parent_response_id')?metadata.parent_response_id:metadata.parent_id;
   const parent=hasExplicitParent?(explicitParent===''?null:explicitParent):previous;
   if(!(parent===null||typeof parent==='string'))throw new Error('Grok parent response ID must be a string or null');
   const role=normalizeGrokRole(metadata.sender??metadata.role??metadata.author);
   if(parts===0&&typeof metadata.textStart==='number'&&typeof metadata.textEnd==='number'){
    yield{kind:'work',groupKey,record:{key:JSON.stringify(['part',index,0]),parentKey:JSON.stringify(['index',index]),byteStart:metadata.textStart,byteEnd:metadata.textEnd,payload:{kind:'part',index:0,locator:String(metadata.textLocator??jsonPointer(path)),providerShape:'grok-text'}}};
    parts=1;
   }
   const rawDate=metadata.create_time??metadata.created_at??metadata.timestamp;
   const nodeFields:JsonObject={
    'message/id':nativeId,
    'message/author/role':role,
    'message/create_time':parseDateSeconds(rawDate),
    'message/source_created_at':rawDate??null,
    'message/content/content_type':'grok-content',
   };
   yield{kind:'work',groupKey,record:{key:JSON.stringify(['index',index]),parentKey:parent===null?null:JSON.stringify(['native',parent]),byteStart:start,byteEnd:event.end,payload:{kind:'node',nodeKey:nativeId,messageObject:true,fields:nodeFields,partCount:parts,attachmentCount:attachments,messageStart:start,messageEnd:event.end,truncated:truncated as JsonValue,locator:jsonPointer(path),messageLocator:jsonPointer(path),parentInferred:!hasExplicitParent}}};
   yield{kind:'work',groupKey,record:{key:JSON.stringify(['native',nativeId]),parentKey:JSON.stringify(['index',index]),byteStart:start,byteEnd:event.end,payload:{kind:'node',messageObject:false,alias:true}}};
   previous=nativeId;
   index=null;
  }

  // Conversation object end
  if(event.kind==='objectEnd'&&rel.length===1&&rel[0]===conversation){
   if(!messagesSeen)throw new Error('Grok conversation requires responses or messages array');
   if(threadTruncated.includes('id')||threadTruncated.includes('conversation_id')||threadTruncated.includes('uuid')){
    throw new Error('Grok conversation identity exceeds supported bounds');
   }
   const rawDate=fields.create_time??fields.created_at;
   const convId=fields.conversation_id??fields.id??fields.uuid??null;
   const title=typeof fields.title==='string'&&fields.title.length?fields.title:typeof fields.name==='string'&&fields.name.length?fields.name:'Grok conversation';
   yield{kind:'seal',groupKey,metadata:{sourceSha256,sourceName:source.name,sourceBytes:source.byteLength,sourceIndex:conversation,byteStart:threadStart,byteEnd:event.end,fields:{conversation_id:convId,title,create_time:parseDateSeconds(rawDate),current_node:null,is_starred:fields.starred===true||fields.is_starred===true,source_created_at:rawDate??null},truncated:threadTruncated as JsonValue,locator:jsonPointer(path)}};
   conversation=null;
  }
 }
 if(rootMode==='object'&&wrapperKey===null){
  throw new Error('Grok export object lacks a supported conversations array');
 }
}
