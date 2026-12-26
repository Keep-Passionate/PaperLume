import type {Paper} from '../types'

export function readingOrder(papers:Paper[]){
 const left=papers.filter(p=>p.status!=='read')
 return [...left.filter(p=>p.starred),...left.filter(p=>!p.starred),...papers.filter(p=>p.status==='read')]
}

export function continueReading(papers:Paper[],guide?:Paper[]){
 let recent:Paper|undefined
 for(const p of papers){
   if(p.openedAt&&p.hasPdf&&p.status==='reading'&&(!recent||p.openedAt>recent.openedAt))recent=p
 }
 return recent||(guide||readingOrder(papers)).find(p=>p.hasPdf)
}
