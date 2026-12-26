import {describe,it,expect} from 'vitest'
import {findMatches,findPassage,normalizeQuery,pageText} from '../web/src/pdf/text'

function caption(){
  // The authoring file emits a title fragment and its continuation before
  // a footer. The geometric block order differs from their source order.
  const item=(str:string,x:number,y:number)=>({str,width:str.length*5,transform:[10,0,0,10,x,y],dir:'ltr'})
  const raw={items:[item('Figure 8. A split',10,68),item('CAPTION',247,12),item('p. 12',22,150)],styles:{}}
  const view={convertToViewportPoint:(x:number,y:number)=>[x,y],rotation:0,userUnit:1,width:400,height:200}
  return pageText(raw as any,view as any)
}

describe('one-page quote anchors',()=>{
  it('maps a split caption back to its original runs without changing ordinary search',()=>{
    const p=caption()
    expect(findMatches(9,p,normalizeQuery('a split caption'))).toHaveLength(0)
    const matches=findPassage(9,p,'A split CAPTION')
    expect(matches).toHaveLength(1)
    expect(matches[0].page).toBe(9)
    expect(matches[0].spans).toEqual([{id:0,from:10,to:17},{id:1,from:0,to:7}])
    expect(matches[0].rect).toBe(p.byRun.get(0)?.rects[0])
  })
  it('does not infer missing punctuation or paraphrases',()=>{
    expect(findPassage(1,caption(),'A split, caption')).toHaveLength(0)
    expect(findPassage(1,caption(),'A little caption')).toHaveLength(0)
  })
  it('does not join very short terms across independent columns',()=>{
    expect(findPassage(2,caption(),'lit CAP')).toHaveLength(0)
  })
  it('keeps independent matches in a single block',()=>{
    expect(findPassage(2,caption(),'CAPTION')[0].spans).toEqual([{id:1,from:0,to:7}])
  })
})
