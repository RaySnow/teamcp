import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { agents } from '../lib/settings.mjs'
import { Desk, importNative } from '../lib/desk.mjs'
import { parseClaude, parseGravity, matchesTurn } from '../lib/clients.mjs'
import { codexMessages } from '../lib/codex.mjs'
import { conversationId,dispatch } from '../sidecar.mjs'
import { httpApp } from '../server.mjs'

async function settled(room){
  for(let n=0;n<200;n++) {
    if(!room.next||room.error)return
    await wait(5)
  }
  assert.fail('工作未结束')
}
function harness(lead,hook=()=>undefined,team=agents){
  const calls=[],ids={},logs={}
  const adapter={
    async history(agent,id){assert.equal(id,ids[agent]);return logs[agent]},
    async run(opts){
      const {session,agent,mode,onSession,marker}=opts
      calls.push(opts)
      if(session)assert.equal(session,ids[agent])
      else ids[agent]=randomUUID()
      onSession(ids[agent])
      ;(logs[agent]??=[]).push({role:'user',text:marker})
      const value=await hook(opts,calls)
      if(value!==undefined)return value
      if(mode==='plan')return JSON.stringify({tasks:Object.fromEntries(team.filter(a=>a!==lead).map(a=>[a,'test '+a]))})
      if(mode==='review')return '{"accepted":true,"note":"测试通过"}'
      return mode==='work'?'交付 '+agent:'已回复'
    }
  }
  const health=()=>({codex:'已登录',claude:'已登录',antigravity:'已连接'})
  const desk=new Desk({team,adapter,workspace:'D:\\scoped',health})
  return {calls,desk,ids,logs,create:(kind='task')=>desk.create({lead,goal:'本地测试',kind})}
}
for(const [lead,worker] of [['codex','antigravity'],['antigravity','codex']])test('双端 '+lead+' → '+worker+' → 同一主会话',async()=>{
  const {desk,create,calls}=harness(lead,undefined,['codex','antigravity'])
  desk.health=()=>({codex:'已登录',antigravity:'已连接'})
  const r=create()
  await settled(r)
  assert.equal(r.status,'done')
  assert.deepEqual(calls.map(c=>c.agent),[lead,worker,lead])
  assert.deepEqual(calls.map(c=>c.mode),['plan','work','review'])
  assert.equal(calls.at(-1).session,r.sessions[lead])
  assert.equal(r.steps.length,1)
  assert.match(calls.at(-1).prompt,/这是最后一项/)
  assert.throws(()=>desk.create({lead:'claude',kind:'chat',goal:'disabled'}))
})
for(const lead of agents)test(lead+' 主持，逐一通知原会话验收，完成后可续聊',async()=>{
  const {desk,calls,ids,create}=harness(lead)
  const r=create()
  await settled(r)
  const [a,b]=agents.filter(x=>x!==lead)
  assert.equal(r.status,'done')
  assert.deepEqual(r.sessions,ids)
  assert.deepEqual(calls.map(c=>c.agent),[lead,a,lead,b,lead])
  assert.deepEqual(calls.map(c=>c.mode),['plan','work','review','work','review'])
  assert.match(calls[2].prompt,/现通知你验收/)
  assert.ok(calls[2].prompt.includes('交付 '+a))
  assert.equal(calls[2].session,ids[lead])
  assert.equal(calls[4].session,ids[lead])
  assert.deepEqual(r.steps.map(s=>s.status),['accepted','accepted'])
  desk.action({id:r.id,action:'send',text:'请总结'})
  await settled(r)
  assert.equal(calls.at(-1).session,ids[lead])
  assert.equal(r.status,'done')
})
test('退回后在原会话返工，两轮未通过即停止',async()=>{
  const {calls,create}=harness('codex',o=>o.mode==='review'?'{"accepted":false,"note":"补充测试"}':undefined)
  const r=create()
  await settled(r)
  assert.equal(r.status,'paused')
  assert.match(r.error,/两次/)
  assert.equal(r.steps[0].attempt,2)
  assert.equal(r.steps[1].status,'waiting')
  assert.match(calls[3].prompt,/补充测试/)
  assert.equal(calls[3].session,r.sessions.claude)
})
test('不允许伪造执行者，不把非结构化验收当成通过',async()=>{
  for(const [mode,text] of [['plan','{"tasks":{"codex":"主","shell":"恶意"}}'],['review','通过了']]){
    const {calls,create}=harness('codex',o=>o.mode===mode?text:undefined)
    const r=create()
    await settled(r)
    assert.equal(r.status,'paused')
    assert.equal(r.messages.at(-1).kind,'unparsed')
    assert.equal(calls.length,mode==='plan'?1:3)
  }
})
test('先单聊再协作，包括原生续聊，重复同步不重复显示或自动调用',async()=>{
  const {desk,logs,create,calls}=harness('claude')
  const r=create('chat')
  await settled(r)
  logs.claude.push({role:'assistant',text:'已回复',key:3},{role:'user',text:'新增目标',at:Date.now(),key:4},{role:'assistant',text:'新的回复',at:Date.now(),key:5})
  await desk.sync(r)
  await desk.sync(r)
  assert.deepEqual(r.messages.map(x=>x.text),['本地测试','已回复','新增目标','新的回复'])
  assert.equal(calls.length,1)
  desk.action({id:r.id,action:'assign',text:'完成'})
  await settled(r)
  assert.equal(r.status,'done')
  assert.match(calls[1].prompt,/新增目标/)
})
test('中断后不重新执行；未登录时保持暂停，接入完成后人工继续',async()=>{
  const {desk,calls,create}=harness('antigravity')
  const valid=desk.health
  desk.health=()=>({})
  const r=create()
  await settled(r)
  assert.equal(calls.length,0)
  assert.equal(r.status,'paused')
  const copy=structuredClone(r)
  copy.error=null
  const rebooted=new Desk({rooms:[copy],adapter:desk.adapter,health:valid})
  assert.match(copy.error,/重启/)
  rebooted.action({id:copy.id,action:'retry'})
  await settled(copy)
  assert.equal(copy.status,'done')
})
test('暂停与串行队列：前一个任务退出后才可执行下一个',async()=>{
  const {desk,create,calls}=harness('codex',async o=>{await wait(25,null,{signal:o.signal})})
  const r=create('chat'),s=create('chat')
  await wait(5)
  assert.equal(calls.length,1)
  desk.action({id:r.id,action:'stop'})
  await settled(s)
  assert.equal(r.status,'paused')
  assert.equal(s.status,'chat')
  assert.equal(calls.length,2)
  assert.notEqual(s.sessions.codex,r.sessions.codex)
})
test('仅解析原生可见文本，过滤工具、推理和附加元数据',async()=>{
  const lines=rows=>rows.map(v=>JSON.stringify(v)).join('\n')+'\n{"partial"'
  const c=parseClaude(lines([
    {type:'user',message:{content:'请求'}},
    {type:'user',message:{content:[{type:'tool_result',content:'隐藏'}]}},
    {type:'assistant',message:{content:[{type:'thinking',thinking:'隐藏'},{type:'text',text:'结果'}]}}
  ]))
  const a=parseGravity(lines([
    {type:'USER_INPUT',content:'<USER_REQUEST>请求</USER_REQUEST><ADDITIONAL_METADATA>隐藏</ADDITIONAL_METADATA>'},
    {type:'GENERIC',content:'隐藏'},
    {type:'PLANNER_RESPONSE',thinking:'隐藏',content:'结果',status:'DONE'}
  ]))
  const x=await codexMessages({ready:Promise.resolve(),call:async()=>({data:[{items:[
    {type:'userMessage',content:[{type:'text',text:'请求'}]},
    {type:'reasoning',text:'隐藏'},
    {type:'agentMessage',phase:'commentary',text:'进度'},
    {type:'agentMessage',phase:'final_answer',text:'结果'}
  ]}]})},randomUUID())
  for(const log of [c,a,x])assert.deepEqual(log.map(x=>x.text),['请求','结果'])
  const r={messages:[]}
  importNative(r,'codex',x)
  importNative(r,'claude',c)
  assert.equal(r.messages.length,4)
})
test('Sidecar 严格校验会话归属、工作目录、ID',async()=>{
  const id=randomUUID()
  for(const output of [JSON.stringify({conversation_id:id}),JSON.stringify({conversationId:id}),'Created '+id])assert.equal(conversationId(output),id)
  assert.throws(()=>conversationId(id+' '+randomUUID()))
  await assert.rejects(dispatch({workspace:'x'},'not-executed','.','y'),/无效/)
  await assert.rejects(dispatch({session:id,title:'t',prompt:'【接力 测试',workspace:'x'},'not-executed','.','x'),/拒绝/)
})
test('不能把其他轮的回复当成本轮验收',()=>{
  const rows=[{role:'user',text:'上一轮'},{role:'assistant',text:'同一个回复'},{role:'user',text:'【接力 123】当前轮'}]
  assert.equal(matchesTurn(rows,'【接力 123】','同一个回复'),false)
  rows.push({role:'assistant',text:'同一个回复\n[RELAY-DONE-123]'})
  assert.equal(matchesTurn(rows,'【接力 123】','同一个回复'),true)
  rows.push({role:'user',text:'新消息'},{role:'assistant',text:'新交付'})
  assert.equal(matchesTurn(rows,'【接力 123】','新交付'),false)
})
test('HTTP 防护：无令牌、跨站请求和私有路径均被拒绝',async t=>{
  const {desk}=harness('codex')
  let visible=0
  const server=httpApp(desk,desk.health,()=>{},()=>1,null,null,()=>visible++)
  server.listen(0,'127.0.0.1')
  t.after(()=>server.close())
  await once(server,'listening')
  const base='http://127.0.0.1:'+server.address().port
  const home=await fetch(base)
  const token=(await home.text()).match(/name="relay-key" content="(\w+)"/)[1]
  const headers={'X-Relay':token,'Content-Type':'application/json'}
  assert.equal((await fetch(base+'/api/state')).status,403)
  assert.equal((await fetch(base+'/api/running')).status,403)
  assert.equal((await fetch(base+'/api/models?worker=antigravity')).status,403)
  assert.equal((await fetch(base+'/api/models?worker=other',{headers})).status,400)
  assert.equal((await fetch(base+'/api/install-agy',{method:'POST',headers,body:'{}'})).status,400)
  assert.equal((await fetch(base+'/api/state',{headers})).status,200)
  assert.equal((await fetch(base+'/.relay/rooms.json',{headers})).status,404)
  const opts={method:'POST',headers:{...headers,Origin:'https://evil.example'},body:'{}'}
  assert.equal((await fetch(base+'/api/panel-seen',opts)).status,403)
  assert.equal(visible,0)
  assert.equal((await fetch(base+'/api/panel-seen',{...opts,headers})).status,200)
  assert.equal(visible,1)
  assert.equal((await fetch(base+'/api/create',opts)).status,403)
  assert.equal((await fetch(base+'/api/create',{...opts,headers})).status,400)
  assert.equal(desk.rooms.length,0)
})
