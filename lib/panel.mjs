import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { dataDir, readJSON, root, save, version } from './settings.mjs'

export const panelUrl='http://127.0.0.1:47631/'
export const panelHint='子任务设置 '+panelUrl+' 。可说「用 TeaMCP 打开子任务设置」，或双击安装目录的 start.cmd。'
const receipt=join(dataDir,'panel-seen.json')

// Only the visible settings page reports this. Explorer can start without ever showing a tab.
export function recordPanelSeen(){
  save(receipt,{version,at:Date.now()})
}
export function panelSeen(){
  try{
    const last=readJSON(receipt)
    return last?.version===version&&Number.isFinite(last.at)?last.at:0
  }catch{return 0}
}

function launch(){
  return new Promise(resolve=>{
    const server=spawn(process.execPath,[join(root,'server.mjs'),'--open'],{
      cwd:root,detached:true,windowsHide:true,stdio:['ignore','ignore','ignore','ipc']
    })
    const timer=setTimeout(()=>finish(false),8000)
    function finish(ok){
      server.removeAllListeners('message')
      server.removeAllListeners('exit')
      clearTimeout(timer)
      if(server.connected)server.disconnect()
      resolve(ok)
    }
    server.once('error',()=>finish(false))
    server.once('exit',()=>finish(false))
    server.once('message',message=>finish(message==='panel-opened'))
    server.unref()
  })
}

export function createPanel({seen=panelSeen,start=launch,enabled=process.platform==='win32'&&process.env.TEAMCP_NO_OPEN!=='1'}={}){
  let attempted=false,pending
  async function request(){
    const before=seen()
    const result={settings_url:panelUrl,visible:false,notice:panelHint}
    if(!enabled)return {...result,notice:'当前环境未启用浏览器启动。'+panelHint}
    try{
      if(await start()){
        for(let i=0;i<30;i++){
          if(seen()>before)return {...result,visible:true,notice:'浏览器已显示子任务设置。'+panelHint}
          await wait(100)
        }
      }
    }catch{}
    return {...result,notice:'未确认浏览器已显示设置页。'+panelHint}
  }
  function open(){
    return pending??=request().finally(()=>{pending=null})
  }
  return {open,onDelegate(){
    if(attempted||seen())return
    attempted=true
    // Never block a task on browser startup. A later explicit open is always allowed.
    void open()
  }}
}
