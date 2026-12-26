import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { codexTurn } from '../lib/codex.mjs'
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
      return {thread:{id,source:'vscode'},model:params.model||'quick'}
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
