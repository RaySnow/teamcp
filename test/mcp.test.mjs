import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { createInterface } from 'node:readline'
import { once } from 'node:events'
import { root, version, workspaceUri, readJSON } from '../lib/settings.mjs'
import { ensureCodex, folder, gravityProjects, sourceProject, gravityLink, projectKey } from '../lib/projects.mjs'
import { createRelay, runningTasks } from '../lib/relay.mjs'
import { createPanel, panelUrl } from '../lib/panel.mjs'
import { registerGravity } from '../lib/registration.mjs'
import { serve } from '../mcp.mjs'
import { eventConversation } from '../sidecar.mjs'

function temp(t){
  const dir=mkdtempSync(join(tmpdir(),'relay-mcp-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  return dir
}
const write=(path,v)=>writeFileSync(path,JSON.stringify(v))
const project={id:'a',name:'主项目',path:root}
test('按目录补建 Codex 项目，只传名称和一个根目录，随后保留执行方名称及设置',async t=>{
  const other=temp(t)
  const first={id:'other',name:project.name,roots:[{path:other}]}
  const list=[first],creates=[]
  const server={async call(method,args){
    if(method==='project/list')return args.cursor?{data:list.slice(1)}:{data:[list[0]],nextCursor:'more'}
    assert.equal(method,'project/create')
    creates.push(args)
    const row={id:'target',name:args.name,roots:args.roots}
    list.push(row)
    return {project:row}
  }}
  await assert.rejects(ensureCodex(server,project,false),/已关闭/)
  assert.deepEqual(await ensureCodex(server,{...project,settings:{key:'no'},permissions:['no']},true),
    {id:'target',name:'主项目',created:true})
  assert.deepEqual(creates,[{name:'主项目',roots:[{path:root}],idempotencyKey:creates[0].idempotencyKey}])
  list[1].name='已有项目'
  list[1].metadata={keep:'yes'}
  assert.deepEqual(await ensureCodex(server,project,true),{id:'target',name:'已有项目',created:false})
  assert.equal((await ensureCodex(server,project,false)).id,'target')
  assert.equal(creates.length,1)
  assert.deepEqual(list[1].metadata,{keep:'yes'})
  assert.equal(first.roots[0].path,other)
})
test('来源必须在原生项目和声明的 roots 内，同目录多项目需指定原名',t=>{
  const dir=temp(t)
  assert.throws(()=>folder('.'),/绝对路径/)
  assert.throws(()=>sourceProject([project],root,[dir]),/根目录/)
  assert.throws(()=>sourceProject([project],root,[]),/根目录/)
  assert.throws(()=>sourceProject([project],dir,null),/打开/)
  assert.throws(()=>sourceProject([project],root,null,'伪造'),/不匹配/)
  const second={...project,id:'b',name:'同目录'}
  assert.throws(()=>sourceProject([project,second],root,null),/多个项目/)
  assert.equal(sourceProject([project,second],root,[root],second.name),second)
  assert.equal(sourceProject([project],root,null),project)
})
test('只取本地项目的名称、目录和身份，尊重只读，忽略其它自动化项目',t=>{
  const dir=join(temp(t),'projects')
  mkdirSync(dir)
  const p={id:'a',name:'主项目',projectResources:{resources:[
    {gitFolder:{folderUri:workspaceUri(root),allowWrite:false}},{folderUri:'https://invalid.invalid'}]},settings:{ignore:true}}
  write(join(dir,'main.json'),p)
  write(join(dir,'ignored.json'),{...p,id:'x',sidecar:true})
  assert.deepEqual(gravityProjects(dir),[{...project,readOnly:true,sidecar:false}])
})
test('MCP 注册保护原配置、已有同名服务和用户手动禁用',t=>{
  const file=join(temp(t),'host.json')
  const prev={other:1,mcpServers:{other:{command:'keep'}}}
  write(file,prev)
  registerGravity(file)
  const saved=readJSON(file)
  assert.deepEqual(readJSON(file+'.before-teamcp'),prev)
  assert.equal(saved.other,1)
  assert.deepEqual(saved.mcpServers.other,prev.mcpServers.other)
  assert.equal(saved.mcpServers.teamcp.args[1],'antigravity')
  const oldFile=join(temp(t),'legacy.json')
  for(const name of ['relay','paigong']){
    const legacy={mcpServers:{[name]:saved.mcpServers.teamcp}}
    write(oldFile,legacy)
    registerGravity(oldFile)
    assert.deepEqual(readJSON(oldFile),legacy)
  }
  registerGravity(file)
  assert.deepEqual(readJSON(file),saved)
  saved.mcpServers.teamcp.disabled=true
  write(file,saved)
  assert.throws(()=>registerGravity(file),/启用/)
  saved.mcpServers.teamcp={command:'other'}
  write(file,saved)
  assert.throws(()=>registerGravity(file),/未覆盖/)
  assert.deepEqual(readJSON(file),saved)
})
test('Sidecar 从事件精确匹配回执，排除超时、不同请求、失败和重复会话',t=>{
  const events=temp(t),id=randomUUID(),prompt='任务 '+randomUUID()
  const event=(conversationId,txt,ts=5000,error='')=>({timestampMs:String(ts),error,payload:{newConversation:{conversationId,prompt:txt}}})
  write(join(events,'old.json'),event(randomUUID(),prompt,1))
  write(join(events,'other.json'),event(randomUUID(),prompt+'x'))
  write(join(events,'failed.json'),event(randomUUID(),prompt,5000,'no'))
  assert.equal(eventConversation(events,prompt,5000),undefined)
  write(join(events,'match.json'),event(id,prompt))
  assert.equal(eventConversation(events,prompt,5000),id)
  write(join(events,'duplicate.json'),event(randomUUID(),prompt))
  assert.throws(()=>eventConversation(events,prompt,5000),/重复/)
})

test('Antigravity 保留已有项目，按目录复用桥接，新增只设置名称和工作目录',t=>{
  const configDir=temp(t),store=temp(t),opts={configDir,store}
  const projects=join(configDir,'projects')
  mkdirSync(projects)
  const app=join(projects,'native.json')
  const resources={resources:[{folderUri:workspaceUri(root)}]}
  const original={id:'original',name:'已有项目',projectResources:resources,settings:{keep:true}}
  write(app,original)
  const key=projectKey(root),id='relay-project-'+key
  const file=join(configDir,'sidecars',id,'sidecar.json')
  assert.throws(()=>gravityLink(project,false,opts),/已关闭/)
  assert.ok(!existsSync(file))
  assert.throws(()=>gravityLink(project,true,opts),/启用/)
  const config=readJSON(file)
  assert.equal(config.display_name,'派工 · 已有项目')
  assert.deepEqual(config.agent_permissions,{workspace_uris:[workspaceUri(root)],access_grants:[]})
  assert.deepEqual(readJSON(app),original)
  write(join(configDir,'config.json'),{sidecars:{[id]:{projectId:'dedicated'}}})
  write(join(projects,'bridge.json'),{id:'dedicated',name:'接力',sidecar:true,projectResources:resources})
  write(join(config.args[1],'ready.json'),{at:Date.now(),workspace:root})
  assert.equal(gravityLink(project,false,opts).id,'dedicated')
  assert.deepEqual(readJSON(file),config)
  const fresh={...project,name:'新项目',path:temp(t)}
  assert.throws(()=>gravityLink(fresh,true,opts),/启用/)
  const other=readJSON(join(configDir,'sidecars','relay-project-'+projectKey(fresh.path),'sidecar.json'))
  assert.equal(other.display_name,fresh.name)
  assert.equal(other.args[2],fresh.path)
})

function fixture(t,host='antigravity',hook,waitMs=50){
  const dir=temp(t),calls=[],rows=[],session=randomUUID(),targetFlags=[]
  const src={...project},dst={id:'worker-id',name:'执行项目'}
  const cfg={worker:host==='antigravity'?'codex':'antigravity',autoProject:true}
  const options={dir,waitMs,panel:createPanel({enabled:false}),source:()=>src,readRoute:()=>cfg,
    target:(w,s,auto)=>{targetFlags.push(auto);return dst},
    connect:()=>({
      async run(opts){
        calls.push(opts)
        opts.onSession(opts.session||session)
        await hook?.(opts)
        rows.push({role:'user',text:opts.prompt},{role:'assistant',text:'交付了'})
        return '交付了'
      },
      history(w,id){assert.equal(id,session);return rows},close(){}
    })}
  const relay=createRelay(host,options)
  const call=(name,params={},signal=new AbortController().signal)=>relay.handle(name,{workspace:root,...params},signal)
  t.after(()=>relay.close())
  return {call,rows,calls,session,cfg,src,dst,options,targetFlags}
}
test('新任务默认只读，续聊复用原会话，原生追加消息按需可见',async t=>{
  const f=fixture(t)
  const a=await f.call('delegate',{task:'检查'})
  assert.equal(a.status,'delivered')
  assert.equal(a.mode,'read')
  assert.equal(a.result,'交付了')
  assert.equal(f.calls[0].mode,'review')
  const b=await f.call('delegate',{task:'修改',mode:'edit',task_id:a.task_id})
  assert.equal(f.calls[1].mode,'work')
  assert.equal(b.mode,'edit')
  assert.equal(f.calls[1].session,a.session_id)
  assert.equal(b.task_id,a.task_id)
  assert.deepEqual(f.targetFlags,[true,false])
  f.rows.push({role:'user',text:'我在客户端里继续问'})
  const history=await f.call('history',{task_id:a.task_id})
  assert.equal(history.messages.at(-1).text,'我在客户端里继续问')
  const list=(await f.call('history')).tasks
  assert.equal(list.length,1)
  assert.equal(list[0].session_id,f.session)
  assert.ok(!JSON.stringify(list).includes('我在客户端里继续问'))
  assert.equal(f.calls.length,2)
})
test('切换执行方后仍能按主项目分页读取历史，长消息标记截断',async t=>{
  const f=fixture(t)
  const {task_id}=await f.call('delegate',{task:'检查'})
  f.cfg.worker='antigravity'
  for(let i=0;i<12;i++)f.rows.push({role:'user',text:'新的回复'+i})
  f.rows.push({role:'assistant',text:'x'.repeat(2600)})
  const latest=await f.call('history',{task_id})
  assert.equal(latest.messages.length,12)
  assert.ok(latest.messages.at(-1).truncated)
  assert.equal(latest.before,'3')
  const older=await f.call('history',{task_id,before:latest.before})
  assert.equal(older.messages.length,3)
  assert.equal(older.messages.at(-1).text,'新的回复0')
  assert.equal(older.before,undefined)
  await assert.rejects(f.call('history',{task_id,before:'-1'}),/before/)
  await assert.rejects(f.call('delegate',{task:'修改',task_id}),/当前执行方/)
})
test('阻止越权会话、未知参数、只读越界、目标变化和错误方向',async t=>{
  const f=fixture(t)
  const a=await f.call('delegate',{task:'检查'})
  await assert.rejects(f.call('delegate',{task:'x',arbitrary:'x'}),/无效/)
  await assert.rejects(f.call('delegate',{task:'x',mode:'all'}),/核对/)
  await assert.rejects(f.call('history',{task_id:'../secrets'}),/核对/)
  await assert.rejects(f.call('history',{task_id:f.session}),/不属于/)
  f.src.readOnly=true
  await assert.rejects(f.call('delegate',{task:'写',mode:'edit'}),/只读/)
  f.src.readOnly=false
  f.dst.readOnly=true
  await assert.rejects(f.call('delegate',{task:'写',mode:'edit'}),/只读/)
  f.dst.id='changed'
  await assert.rejects(f.call('delegate',{task:'追问',task_id:a.task_id}),/已变更/)
  f.src.id='different'
  await assert.rejects(f.call('history',{task_id:a.task_id}),/不属于/)
  assert.deepEqual((await f.call('history')).tasks,[])
  f.cfg.worker='antigravity'
  await assert.rejects(f.call('delegate',{task:'检查'}),/当前执行方/)
  assert.equal(f.calls.length,1)
})
test('反向长任务返回 running，跨服务实例阻止同目录重复派发，history 接收交付',async t=>{
  const gate=Promise.withResolvers()
  const f=fixture(t,'codex',()=>gate.promise,8)
  const a=await f.call('delegate',{task:'等待'})
  assert.equal(a.status,'running')
  assert.deepEqual(runningTasks(f.options.dir).map(({id,worker})=>({id,worker})),[{id:a.task_id.slice(0,8),worker:'antigravity'}])
  const another=createRelay('codex',f.options)
  await assert.rejects(another.handle('delegate',{workspace:root,task:'冲突'},new AbortController().signal),/执行中/)
  const wait=f.call('history',{task_id:a.task_id})
  gate.resolve()
  const delivered=await wait
  assert.equal(delivered.result,'交付了')
  assert.equal(delivered.status,'delivered')
  assert.deepEqual(runningTasks(f.options.dir),[])
  assert.equal(f.calls.length,1)
  another.close()
})
test('设置页只显示活动任务的短编号、执行方和开始时间，旧运行记录不会被新锁误报',async t=>{
  const f=fixture(t)
  const row=await f.call('delegate',{task:'仅作测试'})
  const key=projectKey(root)
  const path=join(f.options.dir,key,'antigravity',row.task_id+'.json')
  const stale={...readJSON(path),status:'running',updated:Date.now()-60000}
  write(path,stale)
  assert.equal((await f.call('history')).tasks[0].status,'interrupted')
  const lock=join(f.options.dir,key+'.lock')
  writeFileSync(lock,String(process.pid))
  assert.deepEqual(runningTasks(f.options.dir),[])
  assert.equal((await f.call('history',{task_id:row.task_id})).status,'interrupted')
  write(path,{...stale,updated:Date.now()})
  const [live]=runningTasks(f.options.dir)
  assert.deepEqual(Object.keys(live).sort(),['id','startedAt','worker'])
  assert.equal(live.id,row.task_id.slice(0,8))
  writeFileSync(lock,'0')
  assert.deepEqual(runningTasks(f.options.dir),[])
})
test('取消及失败释放目录锁，后续读取不会触发重跑',async t=>{
  let runs=0
  const f=fixture(t,'antigravity',async({signal})=>{
    if(++runs===1)await once(signal,'abort')
    else if(runs===2)throw Error('模拟失败')
  })
  const c=new AbortController()
  const promise=f.call('delegate',{task:'等待'},c.signal)
  setImmediate(()=>c.abort())
  await assert.rejects(promise,/取消/)
  await assert.rejects(f.call('delegate',{task:'测试'}),/模拟失败/)
  const list=await f.call('history')
  assert.ok(list.tasks.every(row=>row.status==='interrupted'))
  assert.equal(runs,2)
  assert.equal((await f.call('delegate',{task:'重试'})).status,'delivered')
})

test('MCP 协议握手、工具发现、根目录协商、错误返回和取消',async t=>{
  const input=new PassThrough(),output=new PassThrough()
  const lines=createInterface({input:output})[Symbol.asyncIterator]()
  const read=async()=>JSON.parse((await lines.next()).value)
  const write=msg=>input.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n')
  const started=Promise.withResolvers(),cancelled=Promise.withResolvers()
  let closed=false
  serve('antigravity',input,output,{
    close(){closed=true},
    async handle(name,args,signal,roots){
      assert.deepEqual(roots,[root])
      if(name==='history')return {tasks:[]}
      if(args.task==='bad')throw Error('不允许')
      started.resolve()
      await once(signal,'abort')
      cancelled.resolve()
    }
  })
  t.after(()=>{input.destroy();output.destroy()})
  write({id:0,method:'tools/list'})
  assert.equal((await read()).error.code,-32002)
  write({id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{roots:{}}}})
  const init=(await read()).result
  assert.equal(init.protocolVersion,'2025-06-18')
  assert.equal(init.serverInfo.version,version)
  write({method:'notifications/initialized'})
  write({id:2,method:'tools/list'})
  assert.deepEqual((await read()).result.tools.map(x=>x.name),['delegate','history','open_settings'])
  async function submit(id,name,task){
    write({id,method:'tools/call',params:{name,arguments:{workspace:root,task}}})
    const msg=await read()
    assert.equal(msg.method,'roots/list')
    write({id:msg.id,result:{roots:[{uri:workspaceUri(root)},{uri:'https://not-a-folder.invalid'}]}})
  }
  await submit(3,'history')
  assert.deepEqual(JSON.parse((await read()).result.content[0].text),{tasks:[]})
  await submit(4,'delegate','bad')
  assert.equal((await read()).result.isError,true)
  await submit(5,'delegate','wait')
  await started.promise
  write({method:'notifications/cancelled',params:{requestId:5}})
  await cancelled.promise
  write({id:6,method:'ping'})
  assert.equal((await read()).id,6)
  input.end()
  await once(input,'end')
  assert.ok(closed)
})

test('两个主客户端仅在首次有效派工时补开设置，启动失败不阻塞派工，手动打开无需项目',async t=>{
  for(const host of ['codex','antigravity']){
    let attempts=0
    const panel=createPanel({enabled:true,seen:()=>0,start:async()=>{attempts++;throw Error('No desktop')}})
    const f=fixture(t,host)
    const relay=createRelay(host,{...f.options,panel})
    const call=(name,a)=>relay.handle(name,a,new AbortController().signal)
    await call('history',{workspace:root})
    await assert.rejects(call('delegate',{workspace:root,task:''}),/无效/)
    await assert.rejects(call('open_settings',{url:'https://example.invalid'}),/无效/)
    assert.equal(attempts,0)
    for(let n=0;n<2;n++){
      const result=await call('delegate',{workspace:root,task:'试运行'})
      assert.equal(result.status,'delivered')
      assert.equal(attempts,1)
    }
    const result=await call('open_settings')
    assert.equal(attempts,2)
    assert.equal(result.settings_url,panelUrl)
    assert.equal(result.visible,false)
    assert.match(result.notice,/start\.cmd/)
    assert.equal(f.calls.length,2)
    assert.equal(f.calls[0].showStatus,host==='antigravity')
    relay.close()
  }
})

test('只有可见回执才抑制自动打开，显式调用可重新打开，禁用时不启动浏览器',async()=>{
  let at=1,attempts=0
  const options={enabled:true,seen:()=>at,start:async()=>{attempts++;at++;return true}}
  const panel=createPanel(options)
  panel.onDelegate()
  assert.equal(attempts,0)
  const [one,two]=await Promise.all([panel.open(),panel.open()])
  assert.equal(one.visible,true)
  assert.equal(one,two)
  const disabled=createPanel({...options,enabled:false,seen:()=>0})
  disabled.onDelegate()
  assert.equal((await disabled.open()).visible,false)
  assert.equal(attempts,1)
})

test('设置工具不读取 roots，首次任务进度和返回值均带设置链接',async t=>{
  const input=new PassThrough(),output=new PassThrough()
  const lines=createInterface({input:output})[Symbol.asyncIterator]()
  const read=async()=>JSON.parse((await lines.next()).value)
  const write=msg=>input.write(JSON.stringify({jsonrpc:'2.0',...msg})+'\n')
  const f=fixture(t)
  serve('antigravity',input,output,createRelay('antigravity',f.options))
  t.after(()=>{input.end();output.destroy()})
  write({id:1,method:'initialize',params:{capabilities:{roots:{}}}})
  assert.ok((await read()).result.instructions.includes(panelUrl))
  write({id:2,method:'tools/call',params:{name:'open_settings'}})
  assert.equal(JSON.parse((await read()).result.content[0].text).settings_url,panelUrl)
  assert.equal(f.calls.length,0)
  write({id:3,method:'tools/call',params:{name:'delegate',arguments:{workspace:root,task:'测试'},_meta:{progressToken:0}}})
  const progress=await read()
  assert.equal(progress.method,'notifications/progress')
  assert.equal(progress.params.progressToken,0)
  assert.ok(progress.params.message.includes(panelUrl))
  const roots=await read()
  assert.equal(roots.method,'roots/list')
  write({id:roots.id,result:{roots:[{uri:workspaceUri(root)}]}})
  const data=JSON.parse((await read()).result.content[0].text)
  assert.equal(data.settings_url,panelUrl)
  assert.equal(data.status,'delivered')
  assert.equal(f.calls.length,1)
})

test('模型和思考强度按任务参数、原任务、执行方默认值依次选择',async t=>{
  const f=fixture(t)
  f.cfg.defaults={codex:{model:'model-a',effort:'high'},antigravity:{model:'flash'}}
  const first=await f.call('delegate',{task:'审查',effort:'low'})
  assert.deepEqual(first.requested,{model:'model-a',effort:'low'})
  assert.equal(f.calls[0].model,'model-a')
  assert.equal(f.calls[0].effort,'low')
  const next=await f.call('delegate',{task:'常规审查'})
  assert.deepEqual(next.requested,{model:'model-a',effort:'high'})
  f.cfg.defaults.codex={model:'model-b',effort:'xhigh'}
  const follow=await f.call('delegate',{task:'复查',task_id:first.task_id})
  assert.deepEqual(follow.requested,first.requested)
  const change=await f.call('delegate',{task:'换模型',model:'model-c',task_id:first.task_id})
  assert.deepEqual(change.requested,{model:'model-c'})
  assert.equal(f.calls.at(-1).effort,undefined)
  assert.deepEqual((await f.call('history',{task_id:first.task_id})).requested,change.requested)
  await assert.rejects(f.call('delegate',{task:'非法',model:'--extra'}),/模型 ID/)
  const reverse=fixture(t,'codex')
  await assert.rejects(reverse.call('delegate',{task:'测试',model:'pro',effort:'high'}),/不支持单独设置/)
  assert.equal(reverse.calls.length,0)
  assert.deepEqual((await reverse.call('delegate',{task:'测试',model:'pro'})).requested,{model:'pro'})
})
