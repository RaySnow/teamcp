import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { root, labels, cleanEnv, workspaceFor, binaries } from './lib/settings.mjs'
import { health } from './lib/clients.mjs'
import { routeStatus } from './lib/registration.mjs'
import { geminiDir, withCodex } from './lib/projects.mjs'

const report=(ok,what,message)=>{
  if(!ok)process.exitCode=1
  console.log((ok?'[通过] ':'[待处理] ')+what+'  '+message)
}

function probe(host){
  const input=[
    {id:1,method:'initialize',params:{protocolVersion:'2025-06-18',clientInfo:{name:'teamcp-check',version:'1'},capabilities:{}}},
    {method:'notifications/initialized'},
    {id:2,method:'tools/list'}
  ].map(row=>JSON.stringify({jsonrpc:'2.0',...row})).join('\n')+'\n'
  const child=spawnSync(process.execPath,[join(root,'mcp.mjs'),host],{
    cwd:root,env:cleanEnv(),input,windowsHide:true,timeout:10000,encoding:'utf8'
  })
  if(child.status!==0)return false
  try{
    const messages=child.stdout.trim().split(/\r?\n/).map(line=>JSON.parse(line))
    const info=messages.find(m=>m.id===1)?.result?.serverInfo
    const tools=messages.find(m=>m.id===2)?.result?.tools
    const fields=tools?.find(t=>t.name==='delegate')?.inputSchema?.properties
    return info?.name==='teamcp'&&fields?.model&&fields?.effort&&tools.some(t=>t.name==='history')
  }catch{return false}
}

async function main(){
  console.log('TeaMCP 本机检查。不会派发任务或修改客户端设置。\n')
  const [major,minor]=process.versions.node.split('.').map(Number)
  const nodeOK=major>22||major===22&&minor>=13
  report(nodeOK,'Node.js',nodeOK?process.version:'建议安装 Node.js 24 后重新打开此窗口。')
  if(!nodeOK)return
  const {host,worker,registered,service}=routeStatus()
  console.log('当前方向  '+labels[host]+' → '+labels[worker]+'    MCP 服务名  '+service)
  const ready=probe(host)
  report(ready,'MCP 本地握手',ready?'delegate / history / model / effort':'请完整解压安装包，检查 mcp.mjs 及 lib 目录。')
  report(registered,'主客户端注册',registered?'已匹配当前目录。':'双击 start.cmd，在网页选择执行方，点击「保存设置」。')
  const ag=existsSync(join(geminiDir,'projects'))
  report(ag,'Antigravity 本地项目配置',ag?'已找到配置目录。':'请先登录 Antigravity App 并打开本地项目。')
  const codex=(await health(workspaceFor(),false)).codex
  const login=binaries.codex?"& '"+binaries.codex.replaceAll("'","''")+"' login":''
  report(codex==='已登录','Codex CLI',!binaries.codex?'未找到 codex.exe。请运行 .\\install.cmd --with-deps 或设置 TEAMCP_CODEX_EXE。':
    codex==='已登录'?codex:'请在 PowerShell 运行 '+login+'，登录后重新自检。')
  if(codex==='已登录'){
    let ok=false
    try{ok=await withCodex(async server=>Array.isArray((await server.call('project/list',{limit:1})).data))}catch{}
    report(ok,'Codex 项目接口',ok?'project/list 可用。':'请检查 Codex CLI 版本和本地配置。')
  }
  console.log('\n本机检查不代表主客户端已加载工具或已获得项目权限。')
  if(worker==='antigravity')console.log('首次派发时需在 Antigravity 的「自动化」里核对并启用对应目录。')
  console.log('请在 '+labels[host]+' 的本地项目中输入「用 '+service+' 的 history 列出当前项目的子任务，不要新建任务」。')
}
main().catch(()=>{report(false,'配置读取','请核对 .relay/route.json、主客户端配置和文件访问权限。')})
