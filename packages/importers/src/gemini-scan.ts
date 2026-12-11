import {jsonEvents} from './json/tokens.ts';
import {ScalarCollector,jsonPointer} from './json/metadata.ts';
import type {ImportByteSource} from './types.ts';
import type {ChatgptScanAction} from './chatgpt-scan.ts';
import type {JsonObject,JsonValue} from '@quixi/core/model';

const end=(kind:string)=>['objectEnd','arrayEnd','stringEnd','number','boolean','null'].includes(kind);
const messageArrayKeys=new Set(['messages','turns','contents','chat_messages','history']);
const wrapperArrayKeys=new Set(['conversations','chats','history','items','activities']);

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

function normalizeGeminiRole(raw:JsonValue|undefined):string|null{
 if(typeof raw!=='string')return null;
 const lower=raw.trim().toLowerCase();
 if(lower==='user'||lower==='human')return 'user';
 if(lower==='model'||lower==='assistant'||lower==='gemini')return 'assistant';
 if(lower==='system')return 'system';
 if(lower==='tool'||lower==='function')return 'tool';
 return raw;
}

/**
 * Streaming scanner for Gemini exports:
 * - Google Takeout `MyActivity.json` (array of prompt/response objects with `title`, `time`, `safeHtmlItem`)
 * - Generic Gemini conversation JSON arrays (`[{ id, title, messages/turns/contents }]`) or `{ conversations: [...] }`
 */
export async function* scanGemini(source:ImportByteSource,sourceSha256:string,cancelled:()=>boolean=()=>false):AsyncGenerator<ChatgptScanAction>{
 let rootMode:'none'|'array'|'object'='none';
 let wrapperKey:string|null=null;
 let baseDepth=0;
 let conversation:number|null=null,groupKey='',threadStart=0,messagesSeen=false,fields:JsonObject={},threadTruncated:string[]=[];
 let activeMessageArrayKey:string|null=null;
 let index:number|null=null,start=0,metadata:JsonObject={},truncated:string[]=[],parts=0,attachments=0,previous:string|null=null;
 // Takeout single-turn / prompt-response fields tracked as byte ranges (never buffered)
 let titleStart:number|null=null,titleEnd:number|null=null;
 let promptStart:number|null=null,promptEnd:number|null=null;
 let responseStart:number|null=null,responseEnd:number|null=null;
 let htmlPartCount=0;

 const threadFields=new Set(['id','conversation_id','uuid','title','name','create_time','created_at','createdAt','update_time','updated_at','time','header']);
 const messageFields=new Set(['id','uuid','role','author','sender','create_time','created_at','createdAt','timestamp','time','parent_id','parent_message_uuid']);

 const collector=new ScalarCollector(path=>{
  if(conversation===null)return false;
  const rel=baseDepth===0?path:path.slice(baseDepth);
  if(rel[0]!==conversation)return false;
  if(rel.length===2)return threadFields.has(String(rel[1]));
  if(index!==null&&activeMessageArrayKey!==null&&rel[1]===activeMessageArrayKey&&rel[2]===index&&rel.length===4){
   return messageFields.has(String(rel[3]));
  }
  return false;
 },(path,value,cut)=>{
  const rel=baseDepth===0?path:path.slice(baseDepth);
  if(rel.length===2){
   fields[String(rel[1])]=value;
   if(cut&&threadTruncated.length<32)threadTruncated.push(String(rel[1]));
  }else{
   metadata[String(rel[3])]=value;
   if(cut&&truncated.length<32)truncated.push(String(rel[3]));
  }
 });

 for await(const event of jsonEvents(source.open(),{cancelled})){
  const path=event.path;
  if(rootMode==='none'){
   if(path.length===0&&event.kind==='arrayStart'){rootMode='array';baseDepth=0;continue;}
   if(path.length===0&&event.kind==='objectStart'){rootMode='object';baseDepth=1;continue;}
   throw new Error('Supported Gemini profile requires a JSON array or conversations object');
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
   titleStart=null;titleEnd=null;
   promptStart=null;promptEnd=null;
   responseStart=null;responseEnd=null;
   htmlPartCount=0;
  }
  if(conversation===null){
   if(rel.length>0)throw new Error('Gemini conversation entries must be objects');
   continue;
  }

  // Detect structured messages array
  if(rel.length===2&&event.kind==='arrayStart'&&messageArrayKeys.has(String(rel[1]))){
   messagesSeen=true;
   activeMessageArrayKey=String(rel[1]);
  }
  if(rel.length===2&&event.kind==='arrayEnd'&&activeMessageArrayKey!==null&&String(rel[1])===activeMessageArrayKey){
   activeMessageArrayKey=null;
  }

  // Structured message object start
  if(activeMessageArrayKey!==null&&rel.length===3&&rel[1]===activeMessageArrayKey&&event.kind==='objectStart'){
   index=Number(rel[2]);
   start=event.offset;
   metadata={};
   truncated=[];
   parts=0;
   attachments=0;
  }
  if(activeMessageArrayKey!==null&&rel.length===3&&rel[1]===activeMessageArrayKey&&(event.kind==='arrayStart'||(end(event.kind)&&event.kind!=='objectEnd'))){
   throw new Error('Gemini message entries must be objects');
  }

  collector.accept(event);

  // Structured message parts & attachments
  if(index!==null&&activeMessageArrayKey!==null&&end(event.kind)&&rel.length===5&&rel[1]===activeMessageArrayKey&&rel[2]===index&&typeof rel[4]==='number'){
   const field=String(rel[3]);
   if(field==='parts'||field==='content'){
    const order=parts++;
    yield{kind:'work',groupKey,record:{key:JSON.stringify(['part',index,order]),parentKey:JSON.stringify(['index',index]),byteStart:event.offset,byteEnd:event.end,payload:{kind:'part',index:order,locator:jsonPointer(path),providerShape:'gemini-part'}}};
   }else if(field==='attachments'||field==='files'){
    const order=attachments++;
    yield{kind:'work',groupKey,record:{key:JSON.stringify(['attachment',index,order]),parentKey:JSON.stringify(['index',index]),byteStart:event.offset,byteEnd:event.end,payload:{kind:'attachment',index:order,locator:jsonPointer(path),providerShape:'gemini'}}};
   }
  }
  // Structured message scalar text fallback
  if(index!==null&&activeMessageArrayKey!==null&&event.kind==='stringEnd'&&rel.length===4&&rel[1]===activeMessageArrayKey&&rel[2]===index&&(rel[3]==='text'||rel[3]==='content'||rel[3]==='message')){
   if(metadata.textStart===undefined){
    metadata.textStart=event.offset;
    metadata.textEnd=event.end;
    metadata.textField=String(rel[3]);
   }
  }

  // Structured message object end
  if(index!==null&&activeMessageArrayKey!==null&&event.kind==='objectEnd'&&rel.length===3&&rel[1]===activeMessageArrayKey&&rel[2]===index){
   const rawId=metadata.id??metadata.uuid;
   const nativeId=typeof rawId==='string'&&rawId.length&&!truncated.includes('id')&&!truncated.includes('uuid')?rawId:`gemini-msg-${index}`;
   const hasExplicitParent=Object.hasOwn(metadata,'parent_id')||Object.hasOwn(metadata,'parent_message_uuid');
   const explicitParent=Object.hasOwn(metadata,'parent_id')?metadata.parent_id:metadata.parent_message_uuid;
   const parent=hasExplicitParent?(explicitParent===''?null:explicitParent):previous;
   if(!(parent===null||typeof parent==='string'))throw new Error('Gemini parent ID must be a string or null');
   const role=normalizeGeminiRole(metadata.role??metadata.author??metadata.sender);
   if(parts===0&&typeof metadata.textStart==='number'&&typeof metadata.textEnd==='number'){
    yield{kind:'work',groupKey,record:{key:JSON.stringify(['part',index,0]),parentKey:JSON.stringify(['index',index]),byteStart:metadata.textStart,byteEnd:metadata.textEnd,payload:{kind:'part',index:0,locator:jsonPointer([...path,String(metadata.textField??'text')]),providerShape:'gemini-part'}}};
    parts=1;
   }
   const rawDate=metadata.create_time??metadata.created_at??metadata.createdAt??metadata.timestamp??metadata.time;
   const nodeFields:JsonObject={
    'message/id':nativeId,
    'message/author/role':role,
    'message/create_time':parseDateSeconds(rawDate),
    'message/source_created_at':rawDate??null,
    'message/content/content_type':'gemini-content',
   };
   yield{kind:'work',groupKey,record:{key:JSON.stringify(['index',index]),parentKey:parent===null?null:JSON.stringify(['native',parent]),byteStart:start,byteEnd:event.end,payload:{kind:'node',nodeKey:nativeId,messageObject:true,fields:nodeFields,partCount:parts,attachmentCount:attachments,messageStart:start,messageEnd:event.end,truncated:truncated as JsonValue,locator:jsonPointer(path),messageLocator:jsonPointer(path),parentInferred:!hasExplicitParent}}};
   yield{kind:'work',groupKey,record:{key:JSON.stringify(['native',nativeId]),parentKey:JSON.stringify(['index',index]),byteStart:start,byteEnd:event.end,payload:{kind:'node',messageObject:false,alias:true}}};
   previous=nativeId;
   index=null;
  }

  // Takeout / prompt-response fields at conversation level
  if(!messagesSeen&&rel.length===2&&event.kind==='stringEnd'){
   if(rel[1]==='title'){titleStart=event.offset;titleEnd=event.end;}
   else if(rel[1]==='prompt'){promptStart=event.offset;promptEnd=event.end;}
   else if(rel[1]==='response'){responseStart=event.offset;responseEnd=event.end;}
  }
  if(!messagesSeen&&end(event.kind)&&rel.length===3&&rel[1]==='safeHtmlItem'&&typeof rel[2]==='number'){
   const order=htmlPartCount++;
   yield{kind:'work',groupKey,record:{key:JSON.stringify(['part',1,order]),parentKey:JSON.stringify(['index',1]),byteStart:event.offset,byteEnd:event.end,payload:{kind:'part',index:order,locator:jsonPointer(path),providerShape:'gemini-html'}}};
  }

  // Conversation object end
  if(event.kind==='objectEnd'&&rel.length===1&&rel[0]===conversation){
   if(threadTruncated.includes('id')||threadTruncated.includes('conversation_id')||threadTruncated.includes('uuid')){
    throw new Error('Gemini conversation identity exceeds supported bounds');
   }
   const rawDate=fields.create_time??fields.created_at??fields.createdAt??fields.time;
   const createTime=parseDateSeconds(rawDate);

   if(!messagesSeen){
    // Google Takeout MyActivity.json or single-turn prompt/response entry
    const hasPrompt=promptStart!==null||titleStart!==null;
    const hasResponse=htmlPartCount>0||responseStart!==null;
    if(!hasPrompt&&!hasResponse){
     throw new Error('Gemini conversation requires messages or Takeout prompt/response fields');
    }
    const basePointer=jsonPointer(path);
    if(hasPrompt){
     const pStart=promptStart??titleStart!;
     const pEnd=promptEnd??titleEnd!;
     const pShape=promptStart!==null?'gemini-part':'gemini-takeout-prompt';
     const pField=promptStart!==null?'prompt':'title';
     yield{kind:'work',groupKey,record:{key:JSON.stringify(['part',0,0]),parentKey:JSON.stringify(['index',0]),byteStart:pStart,byteEnd:pEnd,payload:{kind:'part',index:0,locator:`${basePointer}/${pField}`,providerShape:pShape}}};
     const userFields:JsonObject={
      'message/id':'prompt',
      'message/author/role':'user',
      'message/create_time':createTime,
      'message/source_created_at':rawDate??null,
      'message/content/content_type':'gemini-takeout',
     };
     yield{kind:'work',groupKey,record:{key:JSON.stringify(['index',0]),parentKey:null,byteStart:threadStart,byteEnd:event.end,payload:{kind:'node',nodeKey:'prompt',messageObject:true,fields:userFields,partCount:1,attachmentCount:0,messageStart:pStart,messageEnd:pEnd,truncated:[] as JsonValue,locator:`${basePointer}/${pField}`,messageLocator:`${basePointer}/${pField}`,parentInferred:false}}};
    }
    if(hasResponse){
     let respParts=htmlPartCount;
     if(respParts===0&&responseStart!==null&&responseEnd!==null){
      yield{kind:'work',groupKey,record:{key:JSON.stringify(['part',1,0]),parentKey:JSON.stringify(['index',1]),byteStart:responseStart,byteEnd:responseEnd,payload:{kind:'part',index:0,locator:`${basePointer}/response`,providerShape:'gemini-part'}}};
      respParts=1;
     }
     const assistantFields:JsonObject={
      'message/id':'response',
      'message/author/role':'assistant',
      'message/create_time':createTime,
      'message/source_created_at':rawDate??null,
      'message/content/content_type':'gemini-takeout',
     };
     yield{kind:'work',groupKey,record:{key:JSON.stringify(['index',1]),parentKey:hasPrompt?JSON.stringify(['index',0]):null,byteStart:threadStart,byteEnd:event.end,payload:{kind:'node',nodeKey:'response',messageObject:true,fields:assistantFields,partCount:respParts,attachmentCount:0,messageStart:responseStart??threadStart,messageEnd:responseEnd??event.end,truncated:[] as JsonValue,locator:basePointer,messageLocator:basePointer,parentInferred:false}}};
    }
   }

   let displayTitle=typeof fields.title==='string'?fields.title:typeof fields.name==='string'?fields.name:'';
   if(!messagesSeen&&displayTitle.startsWith('Prompted ')){
    displayTitle=displayTitle.slice('Prompted '.length).trim();
   }
   if(displayTitle.length>120)displayTitle=displayTitle.slice(0,119)+'…';
   const convId=fields.conversation_id??fields.id??fields.uuid??null;
   yield{kind:'seal',groupKey,metadata:{sourceSha256,sourceName:source.name,sourceBytes:source.byteLength,sourceIndex:conversation,byteStart:threadStart,byteEnd:event.end,fields:{conversation_id:convId,title:displayTitle||'Gemini conversation',create_time:createTime,current_node:null,source_created_at:rawDate??null},truncated:threadTruncated as JsonValue,locator:jsonPointer(path)}};
   conversation=null;
  }
 }
 if(rootMode==='object'&&wrapperKey===null){
  throw new Error('Gemini export object lacks a supported conversations array');
 }
}
