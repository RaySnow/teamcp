import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { codexTurn, codexThreadOptions } from '../lib/codex.mjs'
import { codexCatalog, checkCodexChoice } from '../lib/models.mjs'

function mock(){
  const server=new EventEmitter(),id=randomUUID(),calls=[]
  const model=(name,levels)=>({model:name,displayName:name,defaultReasoningEffort:levels[0],
    supportedReasoningEfforts:levels.map(reasoningEffort=>({reasoningEffort}))})
  server.call=async(method,params)=>{
    calls.push({method,params})
    if(method==='model/list')return params.cursor?{data:[model('heavy',['low','high'])]}:
      {data:[model('quick',['low']),{hidden:true}],nextCursor:'second'}
    if(method==='config/read')return {config:{model:'quick',model_reasoning_effort:'low'}}
    if(method==='thread/start'||method==='thread/resume')
      return {thread:{id,source:'vscode'},model:params.model||'quick',sandbox:{type:params.sandbox==='workspace-write'?'workspaceWrite':'readOnly'}}
    if(method==='turn/start')server.emit('turn/completed',{turn:{status:'completed',items:[{type:'agentMessage',text:'ok'}]}})
    return {}
  }
  server.end=()=>{}
  const params={prompt:'审查',workspace:process.cwd(),signal:new AbortController().signal,onSession:s=>assert.equal(s,id)}
  return {server,id,calls,params}
}
test('模型目录按页读取并过滤隐藏项，校验实际支持的思考档位',async()=>{
  const {server}=mock()
  const result=await codexCatalog(server)
  assert.deepEqual(result.models.map(m=>m.id),['quick','heavy'])
  assert.equal(result.model,'quick')
  assert.equal(result.effort,'low')
  assert.throws(()=>checkCodexChoice(result,{effort:'high'}),/不支持/)
  assert.doesNotThrow(()=>checkCodexChoice(result,{model:'heavy',effort:'high'}))
})
test('新任务和返工均向 Codex 原生 turn/start 传模型与强度，默认不加覆写',async()=>{
  for(const resume of [true,false]){
    const {server,id,calls,params}=mock()
    const response=await codexTurn({...params,session:resume?id:undefined,model:'heavy',effort:'high'},server)
    assert.equal(response,'ok')
    assert.equal(calls.find(c=>c.method===(resume?'thread/resume':'thread/start')).params.model,'heavy')
    const turn=calls.find(c=>c.method==='turn/start').params
    assert.equal(turn.effort,'high')
    assert.equal(turn.model,'heavy')
    assert.equal(turn.input[0].text,params.prompt)
  }
  const {server,calls,params}=mock()
  await codexTurn(params,server)
  const turn=calls.find(c=>c.method==='turn/start').params
  assert.ok(!('effort' in turn)&&!('model' in turn))
  assert.ok(!calls.some(c=>c.method==='model/list'))
})
test('模型不存在、参数不兼容及客户端返回其他模型均停止派发',async()=>{
  for(const opts of [{model:'missing'},{model:'quick',effort:'high'},{model:'heavy'}]){
    const {server,calls,params}=mock()
    const call=server.call
    server.call=(method,args)=>method==='thread/start'?call(method,{...args,model:'quick'}):call(method,args)
    await assert.rejects(codexTurn({...params,...opts},server),/没有可用|不支持|未采用/)
    assert.ok(!calls.some(c=>c.method==='turn/start'))
  }
})
test('Windows 仅在没有明确沙箱选择时优先使用 MXC，保留用户偏好和非 Windows 设置',async()=>{
  for(const config of [{},{windows:{sandbox:'elevated'}},{windows:{sandbox:'mxc'}},
    {features:{prefer_mxc:false}},{features:{prefer_mxc:true}}]){
    const server={async call(method,params){
      assert.equal(method,'config/read')
      assert.equal(params.cwd,process.cwd())
      return {config}
    }}
    const opts=await codexThreadOptions(server,process.cwd(),'work','win32')
    assert.equal(opts.sandbox,'workspace-write')
    assert.equal(opts.approvalPolicy,'never')
    assert.deepEqual(opts.config,Object.keys(config).length?undefined:{'features.prefer_mxc':true})
  }
  const opts=await codexThreadOptions(null,process.cwd(),'review','linux')
  assert.deepEqual(opts,{cwd:process.cwd(),sandbox:'read-only',approvalPolicy:'never'})
})
test('新建和续聊校验实际读写权限，权限不足或过宽都不发送任务',async()=>{
  for(const resume of [false,true])for(const mode of ['review','work']){
    for(const actual of ['workspaceWrite','readOnly','dangerFullAccess',undefined]){
      const {server,id,calls,params}=mock()
      const method=resume?'thread/resume':'thread/start'
      const call=server.call
      server.call=async(name,args)=>{
        const response=await call(name,args)
        if(name===method)response.sandbox=actual?{type:actual}:undefined
        return response
      }
      const promise=codexTurn({...params,mode,session:resume?id:undefined},server)
      const allowed=actual===(mode==='review'?'readOnly':'workspaceWrite')
      if(allowed)assert.equal(await promise,'ok')
      else await assert.rejects(promise,/实际沙箱.*未发送任务/)
      const opts=calls.find(c=>c.method===method).params
      assert.equal(opts.sandbox,mode==='review'?'read-only':'workspace-write')
      assert.equal(opts.approvalPolicy,'never')
      assert.equal(calls.some(c=>c.method==='turn/start'),allowed)
    }
  }
})
test('Codex 原生标题在执行时标注状态，返工不叠加，手动命名会恢复',async()=>{
  const title='TeaMCP abc · 检查'
  for(const previous of [null,title,'【已回复】'+title,'用户自己的标题']){
    const {server,id,params}=mock()
    const call=server.call,labels=[]
    const running=Promise.withResolvers()
    server.call=async(method,args)=>{
      if(method==='turn/start')return {turn:{id:'turn-1'}}
      if(method==='thread/name/set'){
        assert.equal(args.threadId,id)
        labels.push(args.name)
        running.resolve()
      }
      const result=await call(method,args)
      if(method==='thread/resume')result.thread.name=previous
      return result
    }
    const run=codexTurn({...params,title,session:previous?id:undefined,showStatus:true},server)
    await running.promise
    const custom=previous==='用户自己的标题'
    assert.deepEqual(labels,['【运行中】'+(custom?previous:title)])
    server.emit('turn/completed',{turn:{status:'completed',items:[{type:'agentMessage',text:'ok'}]}})
    assert.equal(await run,'ok')
    assert.equal(labels[1],custom?previous:'【已回复】'+title)
  }
})

test('原生运行标记在失败或取消后清除，改名接口出错不影响交付',async()=>{
  for(const mode of ['cancel','failed','name-error']){
    const {server,params,calls}=mock()
    const call=server.call,controller=new AbortController()
    const running=Promise.withResolvers(),labels=[]
    server.call=async(method,args)=>{
      if(method==='turn/start'&&mode!=='name-error')return {turn:{id:'turn-1'}}
      if(method==='thread/name/set'){
        labels.push(args.name)
        running.resolve()
        if(mode==='name-error')throw Error('unavailable')
      }
      return call(method,args)
    }
    const run=codexTurn({...params,title:'TeaMCP 1',signal:controller.signal,showStatus:true},server)
    await running.promise
    if(mode==='name-error'){assert.equal(await run,'ok');continue}
    if(mode==='cancel')controller.abort()
    else server.emit('turn/completed',{turn:{status:'failed'}})
    await assert.rejects(run)
    assert.deepEqual(labels,['【运行中】TeaMCP 1',mode==='cancel'?'【已取消】TeaMCP 1':'【已中断】TeaMCP 1'])
    assert.equal(calls.some(c=>c.method==='turn/interrupt'),mode==='cancel')
  }
})

test('原生会话被占用时明确提示，不抢占、不自动新建会话',async()=>{
  const {server,id,calls,params}=mock()
  const call=server.call
  server.call=(name,args)=>{
    if(name==='thread/resume')throw Error('thread '+id+' already has an active writer')
    return call(name,args)
  }
  await assert.rejects(codexTurn({...params,mode:'work',session:id},server),/占用.*未发送任务/)
  assert.ok(!calls.some(c=>c.method==='thread/start'||c.method==='turn/start'))
})
