import { Component, isValidElement, type ReactNode, useState, useSyncExternalStore } from 'react';
import type { CapabilityState } from '@quixi/core/contracts';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeSanitize,{defaultSchema} from 'rehype-sanitize';
import rehypeKatex from 'rehype-katex';
import {markdownAdmission,remarkContentBudget,rehypeContentBudget,safeContentUrl} from './markdown-budget.ts';
import {highlightLanguage,tokenize} from './highlight.ts';
import 'katex/dist/katex.min.css';
class FormattingBoundary extends Component<{text:string;children:ReactNode},{failed:boolean}>{
  state={failed:false};static getDerivedStateFromError(){return {failed:true};}
  render(){return this.state.failed?<><p>Formatting could not be displayed. The source is shown below.</p><pre className="quixi-content-source">{this.props.text}</pre></>:this.props.children;}
}
const schema={...defaultSchema,attributes:{...defaultSchema.attributes,code:[...(defaultSchema.attributes?.code??[]),['className',/^language-[a-zA-Z0-9_-]{1,48}$/,'math-inline','math-display']]}};
/** Clipboard access supplied by the content access instance; absent for callers without a host. */
export interface MarkdownClipboard {state:{subscribe(listener:()=>void):()=>void;getSnapshot():CapabilityState|null};copy(text:string):Promise<void>}
const codeText=(children:ReactNode):string|null=>{if(typeof children==='string')return children;if(Array.isArray(children)&&children.every(child=>typeof child==='string'))return children.join('');if(isValidElement<{children?:ReactNode}>(children))return codeText(children.props.children);if(Array.isArray(children)&&children.length===1)return codeText(children[0]);return null;};
function CopyCode({text,clipboard}:{text:string;clipboard:MarkdownClipboard}){
  const state=useSyncExternalStore(clipboard.state.subscribe,clipboard.state.getSnapshot,clipboard.state.getSnapshot);
  const [outcome,setOutcome]=useState<{ok:boolean;message:string}|null>(null);
  if(!state?.available)return null;
  const copied=outcome?.ok===true;
  return <span className={`quixi-code-copy${copied?' is-copied':''}`}><button type="button" title={copied?'Copied':'Copy'} aria-label="Copy code" onClick={()=>{setOutcome(null);void clipboard.copy(text).then(()=>{setOutcome({ok:true,message:'Copied'});setTimeout(()=>setOutcome(cur=>cur?.ok?null:cur),1600);},error=>setOutcome({ok:false,message:error instanceof Error?error.message:String(error)}));}}>{copied?<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3.5 8.5l3 3 6-6.5"/></svg>:<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="5.5" y="5.5" width="8" height="8" rx="1.6"/><path d="M3.5 10.5H3a1.5 1.5 0 0 1-1.5-1.5V3A1.5 1.5 0 0 1 3 1.5h6A1.5 1.5 0 0 1 10.5 3v.5"/></svg>}</button>{outcome&&!outcome.ok&&<span role="alert">{outcome.message}</span>}{copied&&<span className="quixi-sr-only" role="status">{outcome.message}</span>}</span>;
}
function Formatted({text,clipboard}:{text:string;clipboard?:MarkdownClipboard|undefined}){return <ReactMarkdown skipHtml remarkPlugins={[remarkGfm,remarkMath,remarkContentBudget]} rehypePlugins={[[rehypeSanitize,schema],[rehypeKatex,{trust:false,maxExpand:100,maxSize:20,strict:'error',throwOnError:true}],rehypeContentBudget]} urlTransform={url=>safeContentUrl(url)??''} components={{
  a({href,children}){const url=safeContentUrl(href);return url?<a href={url} target="_blank" rel="noreferrer noopener">{children}</a>:<span>{children}</span>;},
  img({alt}){return <span className="quixi-content-remote">[Image reference: {alt||'remote image'} — not loaded]</span>;},
  code({className,children}){
    // Fenced code with a supported language is coloured from bounded, lossless
    // tokens; inline code, unknown languages and over-budget blocks stay plain.
    const language=highlightLanguage(className);
    const text=typeof children==='string'?children:Array.isArray(children)&&children.every(child=>typeof child==='string')?children.join(''):null;
    const tokens=language&&text!==null?tokenize(text,language):null;
    return <code className={className}>{tokens?tokens.map((token,index)=>token.kind==='text'?token.text:<span key={index} className={`quixi-token quixi-token-${token.kind}`}>{token.text}</span>):children}</code>;
  },
  input({checked}){return <input type="checkbox" checked={!!checked} readOnly disabled aria-label={checked?'Completed task':'Incomplete task'}/>;},
  pre({children}){
    // A fenced block keeps its exact text for copying; the control appears
    // only when the host reports the clipboard available.
    const text=codeText(children);
    return <div className="quixi-code">{clipboard&&text!==null&&<CopyCode text={text} clipboard={clipboard}/>}<pre>{children}</pre></div>;
  },
}}>{text}</ReactMarkdown>;}
export function MarkdownText({text,clipboard}:{text:string;clipboard?:MarkdownClipboard|undefined}) {
  const [source,setSource]=useState(false),[offset,setOffset]=useState(0);const admission=markdownAdmission(text);
  // Plain prose already is its source; don't repeat a source action beneath every short message.
  const sourceUseful = admission || /[\\`*_\[\]<>$~#]|(^|\n)\s*(?:[-+]|\d+\.)\s/.test(text);
  return <div className="quixi-markdown">{sourceUseful && <button className="quixi-content-toggle" onClick={()=>setSource(value=>!value)}>{source?'Formatted view':'View source'}</button>}{admission&&<p>{admission}</p>}{source||admission?<><pre className="quixi-content-source">{text.slice(offset,offset+16_384)}</pre>{text.length>16_384&&<div><button disabled={!offset} onClick={()=>setOffset(value=>Math.max(0,value-16_384))}>Previous source section</button><button disabled={offset+16_384>=text.length} onClick={()=>setOffset(value=>value+16_384)}>Next source section</button></div>}</>:<FormattingBoundary key={text} text={text}><Formatted text={text} clipboard={clipboard}/></FormattingBoundary>}</div>;
}
