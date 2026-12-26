import {createContext,useContext} from 'react'
import type {Paper} from '../types'
import type {Material} from '../writing/document'
import {call} from '../bridge'

export type ProjectStyle='orbit'|'ridge'|'prism'|'tide'
export interface Project {
  id:string;title:string;focus:string;style:ProjectStyle
  repo:string;branch:string;prefix:string;head:string;previousHead?:string;synced:string;files:number
  papers:number;drafts:number;notes:number;tasks:number
}
export type ItemKind='note'|'task'|'decision'|'evidence'|'quote'|'question'|'answer'|'proposal'
export const labels:Record<ItemKind,string>={
  note:'写作素材',task:'待办',decision:'研究决定',evidence:'研究证据',quote:'原文摘录',question:'提问',answer:'回复',proposal:'修改建议'
}
export type WordingSource={paper:string;page:number;link:string;why:string}
export type Wording={label:string;text:string;chinese:string;strength:string;limit:string;sources:WordingSource[]}
export type ReviewContext={revision:number;heading:string;match:boolean;line:number;problem:string;before:string;after:string}
export type ReviewPanel={view:'record';id:string;scope?:RecordScope;choice?:number;compare?:boolean}
export const roles={support:'支持',contrast:'对照',limit:'局限',method:'方法',background:'背景'}
export type Grounding={revision:number;role:keyof typeof roles;excerpt:string;indexed:string;otherPages:number[]}
export type GroundPanel={view:'sources';draft:string;section?:string;quote?:string;version?:number;add?:boolean;latex?:boolean}
export type RecordItem={
  grounding?:Grounding
  variants?:Wording[];chosen?:number
  id:string;project:string;kind:ItemKind;author:'user'|'codex';title:string;body:string
  state:'open'|'saved'|'done'|'archived';parent:string;paper:string;page:number
  draft:string;section:string;link:string;quote:string;pinned:boolean;localOnly:boolean;created:string;updated:string
}
export type ItemDraft=Partial<Omit<RecordItem,'id'|'state'|'author'|'updated'|'created'>>&{detached?:boolean}
export type DraftCard={id:string;title:string;updated:string;revision:number;managed:boolean}
export type TrailHead={id:string;project:string;title:string;goal:string;author:'user'|'codex';created:string;updated:string;archived:boolean;total:number;done:number;available:number;link:string}
export type Checkpoint={paper:string;page:number;heading:string;question:string}
export type RouteSeed={title:string;goal:string;steps:Checkpoint[]}
export type Stop=Checkpoint&{position:number;available:boolean;completed:string;link:string}
export type Trail={route:TrailHead;steps:Stop[]}
export type Study={trail:Trail;position:number}
export type Overview={questions?:Record<string,{revision:number;question:string}>;unseen?:boolean;project:Project;papers:string[];trails?:TrailHead[];drafts:DraftCard[];records:RecordItem[];pending:RecordItem[]}
export type Snippet={query:string;offset:number;revision:number}
export type ReadingHit={note?:string;highlight?:string}
export type DraftTarget={id:string;section?:string;latex?:boolean;snippet?:Snippet}
export type RecordScope={paper?:string;draft?:string;section?:string;label:string}
export type RecordFilter='all'|'open'|'archived'|'codex'|'evidence'|'note'|'proposal'
export type Comparison={view:'compare';left?:string;leftPage?:number;right?:string;rightPage?:number;restore?:ReviewPanel}
export type Panel=
  | Comparison
  | GroundPanel
  | {view:'brief';paper:string;term?:string}
  | {view:'handoff'}
  | {view:'supplements'}
  | {view:'arrivals'}
  | {view:'resources';paper:string;id?:string;create?:boolean}
  | {view:'trails';archived?:boolean}
  | {view:'trail';id:string}
  | {view:'plan';from?:Trail;first?:Partial<Checkpoint>;seed?:RouteSeed}
  | {view:'importTex';source:{title:string;text:string}}
  | {view:'search';term?:string}
  | {view:'papers'|'git'|'projects'|'setup'|'drafts'|'newDraft'|'connect'|'codex'}
  | ReviewPanel
  | {view:'toDraft';id:string;item:Material;preferred?:string}
  | {view:'records';filter?:RecordFilter;scope?:RecordScope}
  | {view:'membership';papers:Paper[]}
  | {view:'capture';seed?:ItemDraft;edit?:RecordItem}
  | {view:'project';create?:boolean}
export type DeskState={
  projects:Project[];active?:Project;overview?:Overview;projectPapers:Paper[]
  pending?:DraftTarget;consume:(d:DraftTarget)=>void;revision:number;acknowledge:(seq:number,through?:boolean)=>Promise<void>
  show:(panel?:Panel)=>void;refresh:()=>Promise<void>;activate:(slug:string)=>Promise<void>
  write:(id?:string,section?:string,latex?:boolean,snippet?:Snippet)=>void;clip:(item:Material,target:string)=>void
  navigate:(place:string)=>void;open:(paper:Paper,page?:number,study?:Study,restore?:ReviewPanel,hit?:ReadingHit)=>void;trailChange?:Trail;refreshTrails:(result?:Trail)=>void;settings:()=>void
}
export const Desk=createContext<DeskState>(null!)
export const useDesk=()=>useContext(Desk)
export const lab=<T=unknown>(action:string,params:Record<string,unknown>={})=>call<T>('workspace',{action,...params})
export const age=(value:string)=>{
 const when=new Date(value),delta=(Date.now()-when.getTime())/60000
 if(!Number.isFinite(delta))return ''
 if(delta<1)return '刚刚'
 if(delta<60)return Math.floor(delta)+' 分钟前'
 if(delta<1440)return Math.floor(delta/60)+' 小时前'
 return when.toLocaleDateString('zh-CN',{month:'short',day:'numeric'})
}
export const titleOf=(paper:Paper)=>paper.title
export const ticket=()=>crypto.randomUUID().replaceAll('-','')
export const empty:Project[]=[]
