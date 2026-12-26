import {afterEach,beforeEach,expect,it,vi} from '../web/node_modules/vitest'
import {allowThemeSnapshot,restAfterInactivity} from '../web/src/ambient'

beforeEach(()=>{vi.useFakeTimers({toFake:['performance','setTimeout','clearTimeout']})})
afterEach(()=>{vi.useRealTimers()})

it('uses physical pixels and the last press to limit full-window captures',()=>{
  expect(allowThemeSnapshot(1426,932,1.5,Infinity)).toBe(true)
  expect(allowThemeSnapshot(1920,1080,2,8000)).toBe(false)
  expect(allowThemeSnapshot(1280,720,1,2150)).toBe(false)
  expect(allowThemeSnapshot(1280,720,1,3600)).toBe(true)
})

function watch(){
  const changes:boolean[]=[]
  return {...restAfterInactivity(paused=>changes.push(paused)),changes}
}

it('parks ambient motion after half a minute without repeated wakeups',()=>{
  const w=watch()
  w.activity()
  vi.advanceTimersByTime(29_999)
  expect(w.changes).toEqual([false])
  vi.advanceTimersByTime(1)
  expect(w.changes).toEqual([false,true])
  expect(vi.getTimerCount()).toBe(0)
  vi.advanceTimersByTime(120_000)
  w.activity()
  expect(w.changes).toEqual([false,true,false])
  w.dispose()
  expect(vi.getTimerCount()).toBe(0)
})

it('coalesces a burst of pointer events and keeps the last deadline',()=>{
  const w=watch()
  for(let n=0;n<1200;n++){w.activity();vi.advanceTimersByTime(5)}
  expect(vi.getTimerCount()).toBe(1)
  vi.advanceTimersByTime(29_994)
  expect(w.changes).toEqual([false])
  vi.advanceTimersByTime(1)
  expect(w.changes).toEqual([false,true])
  expect(vi.getTimerCount()).toBe(0)
})

it('parks on blur immediately even with a pending deadline, then re-arms on focus',()=>{
  const w=watch()
  w.suspend();w.suspend()
  expect(vi.getTimerCount()).toBe(0)
  w.activity()
  vi.advanceTimersByTime(20_000)
  w.suspend()
  expect(vi.getTimerCount()).toBe(0)
  w.activity()
  vi.advanceTimersByTime(15_000)
  expect(w.changes).toEqual([true,false,true,false])
  w.dispose()
  vi.advanceTimersByTime(40_000)
  expect(w.changes).toEqual([true,false,true,false])
})
