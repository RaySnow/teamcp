// Opt-in local smoke test. Uses the chosen real client and existing account quota.
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { root, workspaceFor } from '../lib/settings.mjs'
import { route, hostFor } from '../lib/projects.mjs'
const host=hostFor(route().worker)
const workspace=workspaceFor()
const p=spawn(process.execPath,[join(root,'mcp.mjs'),host],{stdio:['pipe','pipe','inherit'],windowsHide:true})
const responses=new Map()
let seq=0
const write=x=>p.stdin.write(JSON.stringify({jsonrpc:'2.0',...x})+'\n')
createInterface({input:p.stdout}).on('line',line=>{
  const msg=JSON.parse(line)
  if(msg.method==='roots/list'){write({id:msg.id,result:{roots:[{uri:new URL('file:///'+workspace.replaceAll('\\','/')).href}]}});return}
  if(!msg.method)responses.get(msg.id)?.(msg)
})
function ask(method,params){
  const id=++seq
  return new Promise((resolve,reject)=>{
    responses.set(id,({error,result})=>{
      responses.delete(id)
      if(error||result?.isError)return reject(Error(error?.message||result.content[0].text))
      resolve(result?.content?JSON.parse(result.content[0].text):result)
    })
    write({id,method,params})
  })
}
try{
  const init=await ask('initialize',{protocolVersion:'2025-06-18',capabilities:{roots:{}},clientInfo:{name:'relay-local-check',version:'1'}})
  write({method:'notifications/initialized'})
  console.log(init.serverInfo,(await ask('tools/list',{})).tools.map(t=>t.name))
  const call=(name,args)=>ask('tools/call',{name,arguments:{workspace,...args}})
  const prior=process.argv[2]
  const result=await call('delegate',{task_id:prior,mode:'read',task:prior?
    '派工 MCP 原会话续聊测试。不要调用工具或读写文件，只回复「复用成功」。':
    '派工 MCP 连通性测试。不要调用工具或读写文件，只回复「委派成功」。'})
  const {task_id,session_id,projectId,project,status}=result
  const history=await call('history',{task_id})
  console.log({task_id,session_id,projectId,project,status,matched:result.result?.includes(prior?'复用成功':'委派成功'),history:history.messages?.length})
}finally{p.stdin.end()}
