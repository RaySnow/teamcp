import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { EventEmitter, once } from 'node:events'
import { binaries, cleanEnv, uuid } from './settings.mjs'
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
    this.ready=this.call('initialize',{clientInfo:{name:'teamcp',title:'TeaMCP',version:'1.1.1'},capabilities:{experimentalApi:true}})
      .then(()=>this.send({method:'initialized',params:{}}))
  }
  send(value){ if(!this.closed) this.child.stdin.write(JSON.stringify(value)+'\n') }
  call(method,params) {
    if(this.closed) return Promise.reject(Error('Codex 已断开'))
    return new Promise((resolve,reject)=>{
      const id=++this.#seq
      const timer=setTimeout(()=>{this.#pending.delete(id);reject(Error('Codex 接口超时 '+method))},45000)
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
export async function codexTurn({workspace,session,title,prompt,onSession,signal,mode,projectId,model,effort},server=new AppServer(workspace)){
  const stop=()=>server.end()
  signal.addEventListener('abort',stop,{once:true})
  try {
    await server.ready
    signal.throwIfAborted()
    const catalog=model||effort?await codexCatalog(server):null
    if(catalog&&(model||!session))checkCodexChoice(catalog,{model,effort})
    signal.throwIfAborted()
    const opts={cwd:workspace,sandbox:mode==='work'?'workspace-write':'read-only',approvalPolicy:'never',...(model?{model}:{})}
    const opened=session ? await server.call('thread/resume',{...opts,threadId:session}) :
      await server.call('thread/start',{...opts,ephemeral:false,...(projectId?{projectId}:{}),...(model?{allowProviderModelFallback:false}:{})})
    const {thread}=opened
    if(!uuid.test(thread.id)||(session && thread.id!==session)) throw Error('Codex 未返回对应的会话')
    onSession(thread.id)
    if(projectId && thread.projectId!==projectId) throw Error('Codex 会话未关联到目标项目，已停止派发。')
    if(!['vscode','cli'].includes(thread.source)) throw Error('当前 Codex 没有返回桌面端可列出的交互会话。')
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
    await server.call('turn/start',{threadId:thread.id,...(model?{model}:{}),...(effort?{effort}:{}),
      input:[{type:'text',text:prompt,text_elements:[]}]})
    if(!session) await server.call('thread/name/set',{threadId:thread.id,name:title})
    const turn=await completed
    if(turn.status!=='completed') throw Error(turn.error?.message || 'Codex 未正常结束')
    const final=turn.items?.findLast(x=>x.type==='agentMessage' && x.phase!=='commentary')
    return final?.text||answer
  } finally {signal.removeEventListener('abort',stop);server.end()}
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
