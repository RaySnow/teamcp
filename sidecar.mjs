// This file runs under Antigravity Desktop. No server tokens or LS addresses leave this process.
import { execFile } from 'node:child_process'
import { join, resolve, isAbsolute, dirname } from 'node:path'
import { homedir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { promisify } from 'node:util'
import { setTimeout as wait } from 'node:timers/promises'
const run = promisify(execFile)
const idRE = /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
export function conversationId(raw) {
  let result
  try { result = JSON.parse(raw) } catch {}
  if (result?.error) throw Error('Antigravity 拒绝创建会话，请检查登录和自动化权限。')
  const id = result?.conversation_id || result?.conversationId || result?.conversation?.id || result?.id
  if (idRE.test(id)) return id
  const ids = [...new Set(raw.match(/\b[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}\b/ig))]
  if(ids.length !== 1) throw Error('无法确认 Antigravity 会话 ID，请在自动化页面检查此次调用。')
  return ids[0]
}
function publish(path, obj) {
  writeFileSync(path+'.tmp', JSON.stringify(obj),{mode:0o600})
  renameSync(path+'.tmp',path)
}
// Some Desktop releases only report the id in the sidecar's agentapi event.
// Match the entire request, including its unique receipt, never the newest id.
export function eventConversation(events,prompt,started){
  if(!existsSync(events))return
  const ids=new Set()
  for(const file of readdirSync(events,{withFileTypes:true})){
    if(!file.isFile()||!file.name.endsWith('.json'))continue
    let event
    try{event=JSON.parse(readFileSync(join(events,file.name),'utf8'))}catch{continue}
    const item=event.payload?.newConversation
    if(event.error||!(Number(event.timestampMs)>=started-1000)||item?.prompt!==prompt)continue
    if(idRE.test(item.conversationId))ids.add(item.conversationId)
  }
  if(ids.size>1)throw Error('检测到重复会话，请在自动化页面核对。')
  return ids.values().next().value
}
export async function dispatch(job, exe, owned, workspace) {
  if(job.workspace!==workspace || typeof job.prompt!=='string' || job.prompt.length>23000 ||
     !job.prompt.startsWith('【接力 ') || typeof job.title!=='string' || job.title.length>90) throw Error('无效的接力请求')
  let id=job.session
  if(id && (!idRE.test(id)||!existsSync(join(owned,id)))) throw Error('拒绝向其他项目会话写入')
  if(job.model!==undefined&&(typeof job.model!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/.test(job.model)))throw Error('无效的子任务模型')
  const choice=job.model?['--model='+job.model]:[]
  const args = id ? ['send-message','--as-user',...choice,id,job.prompt] :
    ['new-conversation','--title='+job.title,...choice,job.prompt]
  const started=Date.now()
  const {stdout} = await run(exe,['agentapi',...args],{windowsHide:true,timeout:45000, maxBuffer:262144})
  if (/"error"\s*:\s*["{]/i.test(stdout)) throw Error('请检查 Antigravity 桌面端权限或登录状态')
  if (!id) {
    const events=join(dirname(dirname(owned)),'events')
    if(existsSync(events)){
      for(let i=0;i<8&&!id;i++){
        if(i)await wait(200)
        id=eventConversation(events,job.prompt,started)
      }
    }
    if(!id)id=conversationId(stdout)
    writeFileSync(join(owned,id),'',{flag:'wx'})
  }
  return id
}
async function main() {
  const [, , dir,workspace]=process.argv
  const exe=process.env.ANTIGRAVITY_AGENTAPI_EXE || join(homedir(),'AppData','Local','Programs','antigravity','resources','bin','language_server.exe')
  if(!isAbsolute(dir)||!isAbsolute(exe)||!workspace||!process.env.ANTIGRAVITY_LS_ADDRESS) throw Error('请通过 Antigravity 自动化页面启动')
  const owned=join(process.env.ANTIGRAVITY_EXECUTABLE_DATA_DIR || dir,'relay-owned')
  mkdirSync(owned,{recursive:true})
  mkdirSync(dir,{recursive:true})
  let heartbeat=0
  for (;;) {
    if(Date.now()-heartbeat>3000) {
      heartbeat=Date.now()
      publish(join(dir,'ready.json'),{at:heartbeat,workspace,supportsModel:true})
    }
    for(const file of readdirSync(dir)) {
      const rid = file.slice(0,-4)
      if (!file.endsWith('.job') || !idRE.test(rid)) continue
      const src=join(dir,file), pending=join(dir,rid+'.pending'),out=join(dir,rid+'.result')
      try { renameSync(src,pending) } catch { continue }
      try {
        const job=JSON.parse(readFileSync(pending,'utf8'))
        if(!Number.isSafeInteger(job.expires)||job.expires<Date.now()) continue
        const session=await dispatch(job,exe,owned,workspace)
        publish(out,{session})
      } catch (e) {
        // Never log the full execFile error. It can include the user's entire prompt.
        publish(out,{error:e.cmd?'Antigravity 接口调用失败，请检查自动化日志、工作区与登录状态。':e.message.slice(0,140)})
      } finally { unlinkSync(pending) }
    }
    await wait(750)
  }
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) main().catch(()=>{console.error('Relay Desktop sidecar stopped');process.exitCode=1})
