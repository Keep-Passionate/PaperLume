import {createContext,useContext} from 'react'
import type {Paper} from '../types'
import type {Material} from '../writing/document'
import {call} from '../bridge'

export type ProjectStyle='orbit'|'ridge'|'prism'|'tide'
export interface Project {
  id:string;title:string;focus:string;style:ProjectStyle
  repo:string;branch:string;prefix:string;head:string;synced:string;files:number
  papers:number;drafts:number;notes:number;tasks:number
}
export type ItemKind='note'|'task'|'decision'|'evidence'|'quote'|'question'|'answer'|'proposal'
export const labels:Record<ItemKind,string>={
  note:'写作素材',task:'待办',decision:'研究决定',evidence:'研究证据',quote:'原文摘录',question:'提问',answer:'回复',proposal:'修改建议'
}
export type RecordItem={
  id:string;project:string;kind:ItemKind;author:'user'|'codex';title:string;body:string
  state:'open'|'saved'|'done'|'archived';parent:string;paper:string;page:number
  draft:string;section:string;link:string;quote:string;pinned:boolean;localOnly:boolean;created:string;updated:string
}
export type ItemDraft=Partial<Omit<RecordItem,'id'|'state'|'author'|'updated'|'created'>>&{detached?:boolean}
export type DraftCard={id:string;title:string;updated:string;revision:number;managed:boolean}
export type Overview={project:Project;papers:string[];drafts:DraftCard[];records:RecordItem[];pending:RecordItem[]}
export type DraftTarget={id:string;section?:string;latex?:boolean}
export type RecordScope={paper?:string;draft?:string;section?:string;label:string}
export type RecordFilter='all'|'open'|'archived'|'codex'|'evidence'|'note'|'proposal'
export type Panel=
  | {view:'importTex';source:{title:string;text:string}}
  | {view:'papers'|'git'|'search'|'projects'|'setup'|'drafts'|'newDraft'|'connect'|'codex'}
  | {view:'record';id:string;scope?:RecordScope}
  | {view:'toDraft';id:string;item:Material;preferred?:string}
  | {view:'records';filter?:RecordFilter;scope?:RecordScope}
  | {view:'membership';papers:Paper[]}
  | {view:'capture';seed?:ItemDraft;edit?:RecordItem}
  | {view:'project';create?:boolean}
export type DeskState={
  projects:Project[];active?:Project;overview?:Overview;projectPapers:Paper[]
  pending?:DraftTarget;consume:(d:DraftTarget)=>void;revision:number;panel?:Panel
  show:(panel?:Panel)=>void;refresh:()=>Promise<void>;activate:(slug:string)=>Promise<void>
  write:(id?:string,section?:string,latex?:boolean)=>void;clip:(item:Material,target:string)=>void
  navigate:(place:string)=>void;open:(paper:Paper,page?:number)=>void;settings:()=>void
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
