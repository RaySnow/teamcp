import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { EventEmitter, once } from 'node:events'
import { binaries, cleanEnv, uuid, version } from './settings.mjs'
import { codexCatalog, checkCodexChoice } from './models.mjs'

// Use native interactive history. "codex exec" has a different source that desktop can hide.
export class AppServer extends EventEmitter {
  #seq=0
  #pending=new Map()
  constructor(cwd,exe=binaries.codex,env=cleanEnv()){
    super()
    this.child=spawn(exe,['app-server','--stdio'],{cwd,env:{...env,RELAY_CHILD:'1'},windowsHide:true,stdio:['pipe','pipe','ignore']})
    this.child.on('error',e=>this.end(e))
    this.child.on('exit',()=>this.end(new Error('Codex App Server 已停止')))
    this.child.stdin.on('error',e=>this.end(e))
    createInterface({input:this.child.stdout}).on('line',line=>{
      let msg
      try {msg=JSON.parse(line)} catch {return}
      if(msg.method && msg.id!=null){
        // Never grant additional permissions on behalf of a desktop user.
        const result=msg.method.endsWith('/requestApproval')?{decision:'decline'}:null
        this.send(result?{id:msg.id,result}:{id:msg.id,error:{code:-32601,message:'Interactive approval unavailable'}})
      } else if(msg.method) this.emit(msg.method,msg.params)
      else {
        const p=this.#pending.get(msg.id)
        if(!p) return
        this.#pending.delete(msg.id)
        clearTimeout(p.timer)
        if(msg.error) p.reject(Error(msg.error.message))
        else p.resolve(msg.result)
      }
    })
    this.ready=this.call('initialize',{clientInfo:{name:'teamcp',title:'TeaMCP',version},capabilities:{experimentalApi:true}})
      .then(()=>this.send({method:'initialized',params:{}}))
  }
  send(value){ if(!this.closed) this.child.stdin.write(JSON.stringify(value)+'\n') }
  call(method,params,timeout=45000) {
    if(this.closed) return Promise.reject(Error('Codex 已断开'))
    return new Promise((resolve,reject)=>{
      const id=++this.#seq
      const timer=setTimeout(()=>{this.#pending.delete(id);reject(Error('Codex 接口超时 '+method))},timeout)
      this.#pending.set(id,{resolve,reject,timer})
      this.send({id,method,params})
    })
  }
  end(reason=Error('Codex 会话结束')){
    if(this.closed) return
    this.closed=true
    for(const {reject,timer} of this.#pending.values()){clearTimeout(timer);reject(reason)}
    this.#pending.clear()
    this.emit('closed',reason)
    this.child.stdin.end()
    const timer=setTimeout(()=>{if(this.child.exitCode===null)this.child.kill()},2000)
    timer.unref()
  }
}
// A standalone Windows CLI without a selected sandbox can silently downgrade
// workspace-write to readOnly. Let Codex check MXC compatibility and policy.
// Explicit user and managed settings always win. No config files are changed.
export async function codexThreadOptions(server,workspace,mode,platform=process.platform){
  const opts={cwd:workspace,sandbox:mode==='work'?'workspace-write':'read-only',approvalPolicy:'never'}
  if(platform==='win32'){
    const {config}=await server.call('config/read',{cwd:workspace,includeLayers:false})
    if(config.windows?.sandbox==null&&config.features?.prefer_mxc==null)
      opts.config={'features.prefer_mxc':true}
  }
  return opts
}

export function checkCodexSandbox(opened,requested){
  const actual=opened.sandbox?.type
  if(actual===(requested==='workspace-write'?'workspaceWrite':'readOnly'))return
  const got=actual==='readOnly'?'read-only':actual==='workspaceWrite'?'workspace-write':'未知或不匹配'
  throw Error('Codex 请求 '+requested+'，实际沙箱为 '+got+'。未发送任务。请检查 Codex 沙箱设置和组织策略，运行 check.cmd 后重试。')
}

// Desktop and this process use separate stdio connections. A persisted thread
// name is visible across clients even when the active turn events are local.
async function setName(server,threadId,name){
  try{await server.call('thread/name/set',{threadId,name},1500)}catch{}
}
export async function codexTurn({workspace,session,title,prompt,onSession,signal,mode,projectId,model,effort,showStatus},server=new AppServer(workspace)){
  let active,finishName,status='已中断'
  const stop=()=>{
    if(active?.turnId)server.call('turn/interrupt',active,1200).catch(()=>{})
    else if(!active)server.end()
  }
  signal.addEventListener('abort',stop,{once:true})
  try {
    await server.ready
    signal.throwIfAborted()
    const catalog=model||effort?await codexCatalog(server):null
    if(catalog&&(model||!session))checkCodexChoice(catalog,{model,effort})
    signal.throwIfAborted()
    const opts=await codexThreadOptions(server,workspace,mode)
    if(model)opts.model=model
    signal.throwIfAborted()
    let opened
    if(session){
      try{opened=await server.call('thread/resume',{...opts,threadId:session})}
      catch(error){
        if(/already has an active writer/i.test(error.message))
          throw Error('原 Codex 会话正被另一个进程占用。未发送任务。请等该会话结束写入并释放后再用原 task_id 重试。')
        throw error
      }
    }else{
      opened=await server.call('thread/start',{...opts,ephemeral:false,...(projectId?{projectId}:{}),...(model?{allowProviderModelFallback:false}:{})})
    }
    const {thread}=opened
    if(!uuid.test(thread.id)||(session && thread.id!==session)) throw Error('Codex 未返回对应的会话')
    onSession(thread.id)
    if(projectId && thread.projectId!==projectId) throw Error('Codex 会话未关联到目标项目，已停止派发。')
    if(!['vscode','cli'].includes(thread.source)) throw Error('当前 Codex 没有返回桌面端可列出的交互会话。')
    checkCodexSandbox(opened,opts.sandbox)
    if(model&&opened.model!==model)throw Error('Codex 未采用指定模型 '+model+'，已停止派发。')
    if(catalog&&!model)checkCodexChoice(catalog,{effort},opened.model)
    let answer=''
    server.on('item/completed',({threadId,item})=>{
      if(threadId===thread.id && item.type==='agentMessage' && item.phase!=='commentary') answer=item.text
    })
    const completed=Promise.race([
      once(server,'turn/completed',{signal}).then(([p])=>p.turn),
      once(server,'closed',{signal}).then(([err])=>{throw err})
    ])
    completed.catch(()=>{})
    const started=await server.call('turn/start',{threadId:thread.id,...(model?{model}:{}),...(effort?{effort}:{}),
      input:[{type:'text',text:prompt,text_elements:[]}]})
    active={threadId:thread.id,turnId:started.turn?.id}
    if(showStatus&&title){
      const original=session&&thread.name
      const custom=original&&original.replace(/^【(?:运行中|已回复|已中断|已取消)】/,'')!==title?original:null
      const base=custom||title
      finishName=status=>setName(server,thread.id,custom||'【'+status+'】'+base)
      await setName(server,thread.id,'【运行中】'+base)
    }else if(!session&&title)await setName(server,thread.id,title)
    const turn=await completed
    active=null
    if(turn.status!=='completed') throw Error(turn.error?.message || 'Codex 未正常结束')
    const final=turn.items?.findLast(x=>x.type==='agentMessage' && x.phase!=='commentary')
    const text=final?.text||answer
    if(text?.trim())status='已回复'
    return text
  } finally {
    signal.removeEventListener('abort',stop)
    if(signal.aborted&&signal.reason?.name!=='TimeoutError')status='已取消'
    if(finishName)await finishName(status)
    server.end()
  }
}
export async function codexMessages(server,threadId) {
  if(!uuid.test(threadId)) throw Error('无效会话 ID')
  await server.ready
  const messages=[]
  let cursor
  do {
    const page=await server.call('thread/turns/list',{threadId,limit:40,itemsView:'full',sortDirection:'asc',cursor})
    for (const turn of page.data) {
      for(const item of turn.items||[]) {
        const user=item.type==='userMessage'
        if(!user && (item.type!=='agentMessage'|| item.phase==='commentary')) continue
        const text=user?item.content.filter(i=>i.type==='text').map(i=>i.text).join('\n'):item.text
        if(text) messages.push({role:user?'user':'assistant',text,at:item.completedAtMs||turn.completedAt*1000||Date.now(),key:item.id})
      }
    }
    cursor=page.nextCursor
  } while(cursor)
  return messages
}
