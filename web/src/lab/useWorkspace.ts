import {useEffect,useMemo,useRef,useState} from 'react'
import type {Library,Paper} from '../types'
import {explain,notify,useEvent,useStable} from '../bridge'
import type {Material} from '../writing/document'
import {empty,lab,type DeskState,type Project,type ReviewPanel,type Study,type Snippet,type ReadingHit,type Trail,type Panel,type Overview,type DraftTarget} from './types'
import {forgetRecentDraft} from '../writing/recent'

export function useWorkspace({library,choose,open,reload,onSync,carry,setPref,settings}:{
  library:Library;choose:(section:string)=>void;open:(paper:Paper,page?:number,study?:Study,restore?:ReviewPanel,hit?:ReadingHit)=>void
  reload:()=>Promise<Library>;onSync:()=>Promise<void>;carry:(item:Material)=>void
  setPref:(key:string,value:string)=>Promise<void>;settings:()=>void
}):{desk:DeskState;panel?:Panel;prime:(library:Library,focus:Overview[])=>void}{
  const projects=library.projects||empty
  const active=projects.find(p=>p.id===library.settings['lab.active'])||projects[0]
  // Library reloads replace project objects. A settings change or page turn
  // preserves them, so switching between current summaries needs no host trip.
  const cache=useRef(new Map<string,{project:Project;data:Overview}>())
  const prime=useStable((initial:Library,focus:Overview[])=>{
    for(const data of focus){
      const project=initial.projects?.find(p=>p.id===data.project.id)
      if(project)cache.current.set(project.id,{project,data})
    }
  })
  const [current,display]=useState<Overview>(),[panel,show]=useState<Panel>()
  const [revision,bump]=useState(0),[pending,request]=useState<DraftTarget>()
  const id=active?.id
  const local=id?cache.current.get(id):undefined
  const overview=local&&local.project===active?local.data:id===current?.project.id?current:local?.data
  const projectPapers=useMemo(()=>{
    if(!overview)return []
    const rows=new Map(library.papers.map(p=>[p.id,p]))
    const bookmarks=new Map(library.bookmarks?.filter(t=>t.project===id).map(b=>[b.paper,b]))
    return overview.papers.map(k=>rows.get(k)).filter((p):p is Paper=>!!p&&!p.deletedAt).map(p=>{
      const b=bookmarks.get(p.id)
      if(!b&&!p.openedAt)return p
      const mark:Paper={...p,page:b?Math.min(p.pages||b.page,b.page):1,openedAt:b?.opened||'',
        status:p.status==='reading'&&!b?'unread':p.status}
      return mark
    })
  },[overview,library.papers,library.bookmarks,id])
  const refresh=useStable(async()=>{
    await reload()
    bump(x=>x+1)
  })
  const activate=useStable(async(slug:string)=>{
    if(slug===id)return
    await setPref('lab.active',slug)
  })
  const navigate=useStable((place:string)=>{show(undefined);choose(place)})
  const write=useStable((id?:string,section?:string,latex?:boolean,snippet?:Snippet)=>{
    show(undefined)
    if(id)request({id,section,latex,snippet})
    choose('writing')
  })
  const clip=useStable((item:Material,target:string)=>{carry({...item,destination:target});write(target)})
  const read=useStable((paper:Paper,page?:number,study?:Study,restore?:ReviewPanel,hit?:ReadingHit)=>{show(undefined);open(paper,page,study,restore,hit)})
  const [stamp,pulse]=useState(0)
  const [trailChange,changed]=useState<Trail>()
  const refreshTrails=useStable((value?:Trail)=>{if(id)cache.current.delete(id);changed(value);pulse(n=>n+1)})
  const acknowledge=useStable(async(seq:number,through=false)=>{
    if(!id)return
    await lab('seen',{project:id,seq,through})
    cache.current.delete(id)
    pulse(n=>n+1)
  })
  const consume=useStable((item:DraftTarget)=>request(r=>r===item?undefined:r))
  const preferences=useStable(()=>{show(undefined);settings()})
  useEffect(()=>{
    if(!id||!active||cache.current.get(id)?.project===active)return
    let live=true
    void lab<Overview>('overview',{project:id,limit:12}).then(data=>{
      if(live){
        if(cache.current.size>=6&&!cache.current.has(id))cache.current.delete(cache.current.keys().next().value!)
        cache.current.set(id,{project:active,data});display(data)
      }
    }).catch(e=>{if(live)notify(explain(e))})
    return ()=>{live=false}
  },[id,revision,library.projects,library.papers.length,stamp])
  const syncing=useRef(0)
  useEvent('workspaceChanged',()=>{
    forgetRecentDraft()
    clearTimeout(syncing.current)
    syncing.current=window.setTimeout(()=>{
      cache.current.clear()
      void onSync().then(()=>bump(x=>x+1)).catch(e=>notify(explain(e)))
    },24)
  })
  const desk=useMemo(()=>({projects,active,overview,projectPapers,pending,consume,acknowledge,show,revision,refresh,activate,write,clip,
    navigate,open:read,trailChange,refreshTrails,settings:preferences}),[projects,active,overview,projectPapers,pending,consume,acknowledge,revision,refresh,activate,write,clip,navigate,read,trailChange,refreshTrails,preferences])
  return {desk,panel,prime}
}
