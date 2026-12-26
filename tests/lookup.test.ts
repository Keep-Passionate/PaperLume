import { describe, expect, test, vi } from 'vitest'
import { latestLookup } from '../web/src/latestLookup'

function harness(){
  const requests:{term:string; resolve:(value:string)=>void; reject:(error:unknown)=>void}[]=[]
  const search=latestLookup<string>(term=>new Promise((resolve,reject)=>{
    requests.push({term,resolve,reject})
  }))
  const onResult=vi.fn(),onError=vi.fn()
  return {requests,onResult,onError,submit:(term:string)=>search(term,onResult,onError)}
}

describe('Full text search scheduling',()=>{
  test('submits synchronously and coalesces overlapping lookups',async()=>{
    const {requests,onResult,onError,submit}=harness()
    submit('a')
    expect(requests.map(r=>r.term)).toEqual(['a'])
    for (const s of ['ab','abc','abcd'])submit(s)
    expect(requests.length).toBe(1)
    requests[0].resolve('obsolete')
    await Promise.resolve()
    expect(onResult).not.toHaveBeenCalled()
    expect(requests.map(r=>r.term)).toEqual(['a','abcd'])
    requests[1].resolve('new')
    await Promise.resolve()
    expect(onResult.mock.calls).toEqual([['new']])
    expect(onError).not.toHaveBeenCalled()
  })
  test('clearing the field invalidates both active and pending lookups',async()=>{
    const {requests,onResult,onError,submit}=harness()
    const first=submit('x')
    first()
    const last=submit('xy')
    last()
    requests[0].reject(new Error('stale failure'))
    await Promise.resolve()
    expect(requests.length).toBe(1)
    expect(onResult).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
    submit('z')
    expect(requests[1].term).toBe('z')
    requests[1].resolve('live')
    await Promise.resolve()
    expect(onResult).toHaveBeenCalledWith('live')
  })
  test('repeating a term never accepts an older reply for the same term',async()=>{
    const {requests,onResult,onError,submit}=harness()
    const cancelOld=submit('查询')
    submit('检索')
    submit('查询')
    cancelOld()
    requests[0].resolve('obsolete')
    await Promise.resolve()
    requests[1].reject(new Error('unavailable'))
    await Promise.resolve()
    expect(onResult).not.toHaveBeenCalled()
    expect(onError.mock.calls[0][0].message).toBe('unavailable')
  })
})
