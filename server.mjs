import { createServer } from 'node:http'
import { randomBytes, createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync, mkdirSync, realpathSync, statSync } from 'node:fs'
import { Desk } from './lib/desk.mjs'
import { agents, root, dataDir, workspaceFor, save, readJSON } from './lib/settings.mjs'
import { clients, bridgeState, health } from './lib/clients.mjs'
import { applyRoute, routeStatus } from './lib/registration.mjs'
import { withCodex } from './lib/projects.mjs'
import { codexCatalog } from './lib/models.mjs'
import { gravityCatalog } from './lib/agy-models.mjs'
import { installAgy } from './lib/agy-install.mjs'
import { panelUrl, recordPanelSeen } from './lib/panel.mjs'
import { runningTasks } from './lib/relay.mjs'

const files=new Map([
  ['/',['panel.html','text/html']],['/panel.js',['panel.js','text/javascript']],['/panel.css',['panel.css','text/css']],
  ['/desk',['index.html','text/html']],['/app.js',['app.js','text/javascript']],['/style.css',['style.css','text/css']]
])
async function body(req){
  const chunks=[]
  let size=0
  for await (const chunk of req){
    size+=chunk.length
    if(size>32000)throw Error('请求过大')
    chunks.push(chunk)
  }
  const obj=JSON.parse(Buffer.concat(chunks).toString('utf8'))
  if(!obj||typeof obj!=='object'||Array.isArray(obj))throw Error('无效请求')
  return obj
}
export function httpApp(desk,getStatus,check,version,stop,onDeskOpen,onPanelSeen) {
  const key=randomBytes(32).toString('hex')
  return createServer(async(req,res)=>{
    const host='127.0.0.1:'+req.socket.localPort
    const reply=(status,value,type='application/json')=>{
      res.writeHead(status,{
        'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store',
        'Content-Security-Policy':"default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
        'Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
        'Cross-Origin-Resource-Policy':'same-origin','X-Frame-Options':'DENY'
      })
      res.end(type==='application/json'?JSON.stringify(value):value)
    }
    try {
      if(req.headers.host!==host || (req.headers.origin && req.headers.origin!=='http://'+host) ||
         (req.headers['sec-fetch-site'] && !['same-origin','none'].includes(req.headers['sec-fetch-site'])))return reply(403,{error:'仅允许本机同源访问'})
      const url=new URL(req.url,'http://'+host)
      if(req.method==='GET'&&files.has(url.pathname)){
        if(url.pathname==='/desk')onDeskOpen?.()
        const [name,type]=files.get(url.pathname)
        const page=readFileSync(join(root,'public',name),'utf8')
        return reply(200,type==='text/html'?page.replace('__KEY__',key):page,type)
      }
      if(req.headers['x-relay']!==key)return reply(403,{error:'连接已重启，请刷新页面'})
      if(req.method==='GET'&&url.pathname==='/api/route')return reply(200,routeStatus())
      if(req.method==='GET'&&url.pathname==='/api/running')return reply(200,runningTasks())
      if(req.method==='GET'&&url.pathname==='/api/models'){
        const worker=url.searchParams.get('worker')??'codex'
        if(worker==='antigravity')return reply(200,{worker,...await gravityCatalog()})
        if(worker==='codex')return reply(200,{worker,...await withCodex(codexCatalog)})
        return reply(400,{error:'未知执行方。'})
      }
      if(req.method==='GET'&&url.pathname==='/api/state'){
        const v=version()
        return reply(200,url.searchParams.get('v')===v?{v}:{v,workspace:desk.workspace,health:getStatus(),team:desk.team,rooms:desk.rooms})
      }
      if(req.method!=='POST'||req.headers['content-type']!=='application/json')return reply(404,{error:'未知请求'})
      const input=await body(req)
      let room
      switch(url.pathname){
        case '/api/panel-seen':
          onPanelSeen?.()
          return reply(200,{ok:true})
        case '/api/install-agy':
          if(input.confirm!==true)throw Error('请确认安装 Antigravity CLI。')
          return reply(200,await installAgy())
        case '/api/route':return reply(200,await applyRoute(input))
        case '/api/create':room=desk.create(input);break
        case '/api/action':
          if(input.action==='retry')await check()
          room=desk.action(input);break
        case '/api/sync':room=desk.find(input.id);await desk.sync(room);break
        case '/api/check':await check();break
        case '/api/shutdown':
          if(!stop || desk.active)throw Error('请先暂停正在执行的任务。')
          reply(200,{ok:true})
          setImmediate(stop)
          return
        default:return reply(404,{error:'未知操作'})
      }
      reply(200,{id:room?.id})
    }catch(e){reply(400,{error:e.message.slice(0,300)})}
  })
}
async function main(){
  const args=process.argv.slice(2)
  const dir=args.find(a=>a!=='--open')
  if(!dir&&!process.env.RELAY_WORKSPACE)mkdirSync(workspaceFor(),{recursive:true})
  const workspace=realpathSync(workspaceFor(dir))
  if(!statSync(workspace).isDirectory())throw Error('工作区必须是文件夹')
  mkdirSync(dataDir,{recursive:true})
  const path=join(dataDir,'rooms-'+createHash('sha256').update(workspace).digest('hex').slice(0,20)+'.json')
  const team=process.env.RELAY_WITH_CLAUDE==='1'?agents:['codex','antigravity']
  let status=Object.fromEntries(team.map(a=>[a,'检查中'])),revision=Date.now(),checking
  function check(){
    if(!checking)checking=health(workspace).then(info=>{if(JSON.stringify(status)!==JSON.stringify(info)){status=info;revision++}}).finally(()=>checking=null)
    return checking
  }
  const desk=new Desk({rooms:readJSON(path,[]),team,workspace,adapter:clients(workspace),
    save:rooms=>{save(path,rooms);revision++},health:()=>status})
  let timer
  const stop=()=>{clearInterval(timer);desk.close();server.close();server.closeIdleConnections()}
  const server=httpApp(desk,()=>status,check,()=>String(revision),stop,startDeskSync,recordPanelSeen)
  const url=panelUrl
  const open=()=>{if(args.includes('--open')&&process.platform==='win32'){
    const browser=spawn(join(process.env.SystemRoot,'explorer.exe'),[url],{detached:true,windowsHide:true,stdio:'ignore'})
    const report=message=>{if(process.connected)process.send(message,()=>{})}
    browser.once('spawn',()=>report('panel-opened'))
    browser.once('error',()=>{console.error('请在浏览器打开 '+url);report('open-failed')})
    browser.unref()
  }}
  server.on('error',async e=>{
    if(e.code==='EADDRINUSE'){
      try{
        const page=await (await fetch(url,{signal:AbortSignal.timeout(2000),redirect:'error'})).text()
        const token=page.match(/name="relay-key" content="([a-f0-9]{64})"/)?.[1]
        if(token){
          const current=await (await fetch(url+'api/state',{headers:{'X-Relay':token},signal:AbortSignal.timeout(2500),redirect:'error'})).json()
          if(current.workspace===workspace){console.log('已启动 '+url);open();return}
        }
      }catch{}
      console.error('端口 47631 已被占用。如需切换目录，请先关闭原服务。');process.exitCode=1
    }
    else throw e
  })
  server.listen(47631,'127.0.0.1',()=>{
    console.log('TeaMCP · 子任务设置   '+url+'\n派发时使用主会话的项目目录。按 Ctrl+C 关闭设置服务。')
    open()
    process.once('SIGINT',stop);process.once('SIGTERM',stop)
  })
  function startDeskSync(){
    if(timer)return
    check().catch(console.error)
    let tick=0,syncing=false
    timer=setInterval(async()=>{
      try {
        const state=bridgeState(workspace)
        if(status.antigravity!==state){status.antigravity=state;revision++}
        if(++tick%10===0)await check()
        if(syncing)return
        syncing=true
        try{
          for(const r of desk.rooms)if(!r.demo&&Object.keys(r.sessions).length)await desk.sync(r)
        }finally{syncing=false}
      }catch(e){console.warn('同步异常',e.message)}
    },5500)
  }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))main().catch(e=>{console.error(e.message);process.exitCode=1})
