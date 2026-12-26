import {lab} from './types'
import type {Paper} from '../types'
import type {Resource} from './ResourcePanel'

export type Attachment=Resource&{paper:string;paperTitle:string}
type First={papers:Paper[];project:string;revision:number;until:number;rows?:Attachment[];task:Promise<Attachment[]>}
let page:First|undefined
export function recentResources(project:string,revision:number,papers:Paper[]){
 return page?.project===project&&page.revision===revision&&page.papers===papers&&performance.now()<page.until?page:undefined
}
export function startResources(project:string,revision:number,papers:Paper[]){
 const match=recentResources(project,revision,papers)
 if(match)return match.task
 const task=lab<Attachment[]>('resources',{project,limit:25})
 const next:First={project,revision,papers,until:performance.now()+3000,task}
 page=next
 void task.then(rows=>{next.rows=rows},()=>{if(page===next)page=undefined})
 return task
}
