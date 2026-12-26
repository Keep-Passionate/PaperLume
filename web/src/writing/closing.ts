let flush:(()=>Promise<void>)|undefined
export function onClose(save:()=>Promise<void>){flush=save;return ()=>{if(flush===save)flush=undefined}}
export async function saveBeforeClose(){if(flush)await flush()}
