import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { randomUUID } from 'node:crypto'
import { existsSync, readdirSync, readFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { binaries, cleanEnv, home, uuid, bridge, sideDir, save, readJSON } from './settings.mjs'
import { AppServer, codexMessages, codexTurn } from './codex.mjs'

export function bridgeState(workspace,mailbox=bridge){
  if(mailbox===bridge&&!existsSync(join(sideDir,'sidecar.json'))) return '请安装桥接'
  const ready=readJSON(join(mailbox,'ready.json'),null)
  if(!ready||Date.now()-ready.at>13000) return '等待启用'
  if(ready.workspace!==workspace) return '工作区不符'
  return '已连接'
}
async function check(agent){
  const exe=binaries[agent]
  if(!exe) return '未安装'
  try {
    const {stdout,stderr}=await promisify(execFile)(exe,agent==='claude'?['auth','status']:['login','status'],{windowsHide:true,timeout:10000,env:cleanEnv()})
    const ok=agent==='claude'?JSON.parse(stdout).loggedIn:/Logged in/i.test(stdout+stderr)
    return ok?'已登录':'待登录'
  } catch(e){return e.code===1?'待登录':'检查失败'}
}
export async function health(workspace,withClaude=process.env.RELAY_WITH_CLAUDE==='1'){
  const [codex,claude]=await Promise.all([check('codex'),withClaude?check('claude'):null])
  return {codex,...(withClaude?{claude}:{}),antigravity:bridgeState(workspace)}
}
export const isReady=state=>['已登录','已连接'].includes(state)
export function parseClaude(data){
  const rows=[]
  for (const row of jsonLines(data)){
    if(!['assistant','user'].includes(row.type)||row.isMeta||row.isSidechain||row.isCompactSummary) continue
    const c=row.message?.content
    const text=typeof c==='string'?c:Array.isArray(c)?c.filter(i=>i.type==='text').map(i=>i.text).join('\n'):''
    if(text && !text.startsWith('<local-command')) rows.push({key:row.uuid||rows.length,role:row.type,text,at:Date.parse(row.timestamp)||Date.now()})
  }
  return rows
}
function* jsonLines(data){
  for(const line of data.split('\n')) {
    if(!line.trim()) continue
    try {yield JSON.parse(line)} catch { /* final line can still be in flight */ }
  }
}
export function parseGravity(data){
  const rows=[]
  for(const row of jsonLines(data)){
    if(row.status && row.status!=='DONE')continue
    let text=row.content
    if(typeof text!=='string'||!text.trim())continue
    const user=row.type==='USER_INPUT'
    if(!user && (row.type!=='PLANNER_RESPONSE'||row.tool_calls?.length))continue
    if(user) text=text.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/)?.[1]?.trim() || text.split('<ADDITIONAL_METADATA>')[0].trim()
    if(text)rows.push({key:row.step_index??rows.length,role:user?'user':'assistant',text,at:Date.parse(row.created_at)||Date.now()})
  }
  return rows
}
export function logPath(agent,id){
  if(!uuid.test(id)) throw Error('会话 ID 格式错误')
  if(agent==='antigravity'){
    const base=join(home,'.gemini','antigravity','brain',id,'.system_generated','logs')
    return ['transcript_full.jsonl','transcript.jsonl'].map(f=>join(base,f)).find(existsSync)
  }
  const projects=join(process.env.CLAUDE_CONFIG_DIR||join(home,'.claude'),'projects')
  if(!existsSync(projects))return
  for(const dir of readdirSync(projects,{withFileTypes:true})) {
    if(!dir.isDirectory())continue
    const p=join(projects,dir.name,id+'.jsonl')
    if(existsSync(p)) return p
  }
}
function readLog(agent,session){
  const file=logPath(agent,session)
  if(!file)return []
  return (agent==='claude'?parseClaude:parseGravity)(readFileSync(file,'utf8'))
}
export function matchesTurn(rows,marker,answer){
  const start=rows.findLastIndex(m=>m.role==='user'&&m.text.includes(marker))
  if(start<0)return false
  const normalized=s=>s.replace(/\r\n/g,'\n').trim()
  const expected=normalized(answer)
  for (const row of rows.slice(start+1)){
    if(row.role==='user')break
    if(row.role==='assistant'&&normalized(row.text).includes(expected))return true
  }
  return false
}

async function claudeTurn({session,workspace,title,prompt,onSession,signal,mode}){
  const id=session||randomUUID()
  const args=['--print','--output-format','json','--permission-mode','default',
    '--tools',mode==='work'?'Read,Grep,Glob,Write,Edit':'Read,Grep,Glob',
    ...(session?['--resume',id]:['--session-id',id,'--name',title])]
  // Allow edits in the task folder only via Claude's own normal permission rules.
  const raw=await new Promise((resolve,reject)=>{
    // Declare this integration as a local agent. The native picker excludes "sdk-cli".
    const env={...cleanEnv(),CLAUDE_CODE_ENTRYPOINT:'local-agent',CLAUDE_CODE_FORCE_SESSION_PERSISTENCE:'1'}
    const child=spawn(binaries.claude,args,{cwd:workspace,env,windowsHide:true,signal})
    let output=''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data',s=>{output+=s;if(output.length>4e6)child.kill()})
    child.stderr.resume()
    child.on('error',reject)
    child.stdin.on('error',()=>{})
    child.on('close',code=>{
      if(!session && logPath('claude',id))onSession(id)
      if(code!==0)return reject(Error('Claude Code 执行失败。请检查登录、授权、余额及同目录会话。'))
      resolve(output)
    })
    child.stdin.end(prompt)
  })
  const doc=JSON.parse(raw)
  if(doc.is_error || doc.session_id!==id)throw Error('Claude Code 会话或返回结果异常。')
  onSession(id)
  if(doc.permission_denials?.length)throw Error('Claude Code 需要操作授权，请在 VS Code 同一会话中处理后重试。')
  return doc.result
}
async function gravityTurn({session,workspace,title,prompt,onSession,signal,mailbox=bridge,model}){
  const id=randomUUID()
  const end='[RELAY-DONE-'+id+']'
  if(bridgeState(workspace,mailbox)!=='已连接')throw Error('请在 Antigravity 自动化中启用派工桥接，确认工作目录。')
  if(model&&!readJSON(join(mailbox,'ready.json'),null)?.supportsModel)
    throw Error('当前派工自动化版本不支持指定模型，请先更新并重启该自动化。')
  const job=join(mailbox,id+'.job'),result=join(mailbox,id+'.result')
  const expires=Date.now()+60000
  const body=prompt.replace('严格只回复 JSON','正文严格只写 JSON').replace('只回复 JSON','正文只写 JSON')
  save(job,{session,workspace,title,model,prompt:body+'\n接力回执规则：上述格式约定只适用于正文。正文之后必须另起最后一行，原样写出以下独立回执，不加任何符号：\n'+end,expires})
  try {
    while(!existsSync(result)){
      if(Date.now()>expires)throw Error('Antigravity 未确认接收，请先在桌面端核对是否创建了会话。')
      await wait(500,null,{signal})
    }
    const response=readJSON(result)
    if(response.error)throw Error(response.error)
    if(!uuid.test(response.session)||(session && response.session!==session))throw Error('Antigravity 会话不匹配')
    onSession(response.session)
    for (;;) {
      const answer=readLog('antigravity',response.session).findLast(r=>r.role==='assistant'&&r.text.includes(end))
      if(answer)return answer.text.replace(end,'').trim()
      await wait(1750,null,{signal})
    }
  } finally {
    for(const p of [job,result]){try{unlinkSync(p)}catch{}}
  }
}
export function clients(workspace){
  let reader
  async function history(agent,id){
    if(!uuid.test(id))throw Error('无效会话')
    if(agent!=='codex')return readLog(agent,id)
    if(!reader || reader.closed) reader=new AppServer(workspace)
    return codexMessages(reader,id)
  }
  return {
    history,
    close(){reader?.end()},
    async run(opts){
      const {agent,signal}=opts
      const run={claude:claudeTurn,antigravity:gravityTurn,codex:codexTurn}[agent]
      let session=opts.session
      const answer=await run({...opts,workspace,onSession:id=>{
        if(!signal.aborted){session=id;opts.onSession(id)}
      }})
      if(typeof answer!=='string'|| !answer.trim() || !session)throw Error('没有收到可核实的会话或交付。')
      // Only allow progress if we can also see our request in that native history.
      for(let i=0;i<5;i++){
        signal.throwIfAborted()
        const rows=await history(agent,session)
        if(matchesTurn(rows,opts.marker,answer))return answer.trim()
        await wait(800,null,{signal})
      }
      throw Error('未能在原生会话历史中核对本轮消息，已暂停。请检查客户端后重试。')
    }
  }
}
