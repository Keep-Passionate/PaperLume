import {createContext} from 'react'
import type {Paper} from './types'
import {call} from './bridge'
export interface Jump {page:number;comment:string}
export interface Guide {summary?:string;headline?:string;subtitle?:string;code:string;rank:number;url:string;edition:string;provenance:string;focus:string[];jumps:Jump[]|null}
export type Catalog=Record<string,Guide>
export interface Edge {from:string;to:string;kind:'cite'|'compare';origin:'verified'|'curated'|'candidate'|'manual';page?:number;quote?:string;indexedQuote?:string;basis:string}
export const Reading=createContext<{catalog:Catalog;initialEdges?:Edge[];graph:(paper:Paper)=>void}>({catalog:{},graph:()=>{}})
export async function readData<T>(key:string,fallback:T):Promise<T>{
 const raw=await call<string>('getSetting',{key})
 return raw?JSON.parse(raw):fallback
}
export const short=(paper:Paper,catalog:Catalog)=>catalog[paper.id]?.code||paper.title
export const sourceLink=(p:Paper,c:Catalog)=>c[p.id]?.url||(p.doi?'https://doi.org/'+p.doi:p.arxiv?'https://arxiv.org/abs/'+p.arxiv:'')
export const citation=(p:Paper)=>[p.venue,p.venue.includes(p.year)?'':p.year].filter(Boolean).join(' ')||'未标年份'
