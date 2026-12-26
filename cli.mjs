import { mkdirSync, existsSync, readFileSync, writeFileSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { binaries, root, cleanEnv, sideDir, bridge, workspaceFor, workspaceUri, readJSON, save } from './lib/settings.mjs'

const [, , command,arg] = process.argv
if(command==='mcp'){
  const {applyRoute,routeStatus}=await import('./lib/registration.mjs')
  console.log(arg?await applyRoute({worker:arg,autoProject:true}):routeStatus())
} else if(command==='sidecar') {
  const path=workspaceFor(arg)
  if(path===workspaceFor('') && !arg) mkdirSync(path,{recursive:true})
  const workspace=realpathSync(path)
  const file=join(sideDir,'sidecar.json')
  const existing=readJSON(file,null)
  if(existing && (existing.args?.[1]!==bridge || existing.display_name!=='接力 · Relay Desk')) {
    throw Error('同名 Sidecar 已存在，未覆盖。')
  }
  mkdirSync(sideDir,{recursive:true})
  mkdirSync(bridge,{recursive:true})
  writeFileSync(join(sideDir,'sidecar.mjs'),readFileSync(join(root,'sidecar.mjs')))
  save(file,{
    command:process.execPath, args:['sidecar.mjs',bridge,workspace],restart_policy:'on-failure',
    display_name:'接力 · Relay Desk',
    description:'只处理此电脑上接力调度器的任务，将消息发送到专属项目中的会话。',
    agent_permissions:{workspace_uris:[workspaceUri(workspace)],access_grants:[]}
  })
  console.log('已配置',file,'\n工作区',workspace,'\n请在 Antigravity → Automations 启用「接力 · Relay Desk」，核对目录。')
} else if(command==='login' && arg==='claude') {
  if(!binaries.claude) throw Error('找不到 Claude Code。')
  const res=spawnSync(binaries.claude,['auth','login'],{env:cleanEnv(),stdio:'inherit'})
  process.exitCode=res.status??1
} else if(command==='stop'){
  const base='http://127.0.0.1:47631/'
  const options={redirect:'error',signal:AbortSignal.timeout(5000)}
  const page=await (await fetch(base,options)).text()
  const key=page.match(/name="relay-key" content="([a-f0-9]{64})"/)?.[1]
  if(!key)throw Error('找不到本机的派工设置服务')
  const response=await fetch(base+'api/shutdown',{...options,method:'POST',headers:{'X-Relay':key,'Content-Type':'application/json'},body:'{}'})
  if(!response.ok)throw Error((await response.json()).error)
  console.log('派工设置服务已停止')
} else if(command==='doctor') {
  const {health}=await import('./lib/clients.mjs')
  console.table(await health(workspaceFor(arg)))
} else {
  console.log('node cli.mjs mcp [codex|antigravity] | doctor [工作目录] | stop | sidecar [工作目录] | login claude')
}
