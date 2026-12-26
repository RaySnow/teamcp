import { createInterface } from 'node:readline'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRelay, tools, instructions } from './lib/relay.mjs'
import { localPath } from './lib/projects.mjs'
import { version } from './lib/settings.mjs'
import { panelHint, panelUrl } from './lib/panel.mjs'

const protocols=['2025-11-25','2025-06-18','2025-03-26','2024-11-05']
export function serve(host,input=process.stdin,output=process.stdout,relay=createRelay(host)){
  if(!['codex','antigravity'].includes(host))throw Error('需要注明主客户端 antigravity 或 codex')
  const lines=createInterface({input,crlfDelay:Infinity})
  const running=new Map(),pending=new Map()
  let initialized=false,hasRoots=false,closed=false,counter=0
  const send=payload=>{if(!closed)output.write(JSON.stringify({jsonrpc:'2.0',...payload})+'\n')}
  const fail=(id,code,message)=>send({id,error:{code,message}})
  const reply=(id,result)=>send({id,result})
  function roots(){
    if(!hasRoots)return null
    const id='roots-'+(++counter)
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>{pending.delete(id);reject(Error('主客户端项目目录查询超时。'))},6000)
      pending.set(id,m=>{
        clearTimeout(timer);pending.delete(id)
        if(!Array.isArray(m?.result?.roots))reject(Error('无法确认主会话目录。'))
        else resolve(m.result.roots.map(r=>localPath(r.uri)).filter(Boolean))
      })
      send({id,method:'roots/list',params:{}})
    })
  }
  async function processLine(line){
    if(!line.trim())return
    if(line.length>1024*1024)return fail(null,-32600,'Request too large')
    let m
    try{m=JSON.parse(line)}catch{return fail(null,-32700,'Parse error')}
    if(!m||typeof m!=='object'||Array.isArray(m)||m.jsonrpc!=='2.0')return fail(null,-32600,'Invalid request')
    const {id,method,params={}}=m
    if(!method)return pending.get(id)?.(m)
    if(id===undefined){
      if(method==='notifications/cancelled')running.get(params?.requestId)?.abort()
      return
    }
    if(method==='ping')return reply(id,{})
    if(method==='initialize'){
      const v=params?.protocolVersion
      hasRoots=!!params?.capabilities?.roots
      initialized=true
      return reply(id,{protocolVersion:protocols.includes(v)?v:protocols[0],capabilities:{tools:{}},
        serverInfo:{name:'teamcp',title:'TeaMCP',version},instructions:process.env.RELAY_CHILD?'':instructions})
    }
    if(!initialized)return fail(id,-32002,'Initialize first')
    if(method==='tools/list')return reply(id,{tools:process.env.RELAY_CHILD?[]:tools})
    if(method!=='tools/call')return fail(id,-32601,'Method not found')
    if(process.env.RELAY_CHILD||!tools.some(t=>t.name===params?.name))return fail(id,-32602,'Unknown tool')
    if(running.has(id))return fail(id,-32600,'Duplicate request id')
    const control=new AbortController()
    running.set(id,control)
    const token=params._meta?.progressToken
    let progress=0
    const delegating=params.name==='delegate'
    const notify=message=>send({method:'notifications/progress',params:{progressToken:token,progress:++progress,message}})
    if(delegating&&token!=null)notify(panelHint)
    const ping=token!=null?setInterval(()=>notify('正在等待执行方交付'),10000):null
    try{
      const dirs=params.name==='open_settings'?null:await roots()
      const result=await relay.handle(params.name,params.arguments,control.signal,dirs)
      const data=delegating?{settings_url:panelUrl,...result}:result
      if(!control.signal.aborted)reply(id,{content:[{type:'text',text:JSON.stringify(data)}]})
    }catch(e){
      const message=String(e.message).slice(0,650)+(delegating?'\n'+panelHint:'')
      if(!control.signal.aborted)reply(id,{isError:true,content:[{type:'text',text:message}]})
    }finally{clearInterval(ping);running.delete(id)}
  }
  lines.on('line',line=>processLine(line).catch(()=>fail(null,-32603,'Internal error')))
  lines.on('close',()=>{
    closed=true
    for(const c of running.values())c.abort()
    for(const cb of pending.values())cb(null)
    relay.close()
  })
  return lines
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))serve(process.argv[2])
