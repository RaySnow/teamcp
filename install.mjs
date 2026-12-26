import { binaries, labels, root } from './lib/settings.mjs'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { route } from './lib/projects.mjs'
import { applyRoute, routeStatus } from './lib/registration.mjs'

function showSettings(first){
  console.log('子任务设置  http://127.0.0.1:47631/    可选择执行方、模型和思考强度。')
  console.log('随时双击 start.cmd 打开设置，双击 stop.cmd 停止网页服务。')
  if(!first||process.platform!=='win32'||process.env.TEAMCP_NO_OPEN==='1')return
  console.log('首次注册，正在打开子任务设置…')
  const failed=()=>console.warn('设置页未能自动打开。请双击 start.cmd 查看启动提示。')
  try{
    const server=spawn(process.execPath,[join(root,'server.mjs'),'--open'],{
      cwd:root,detached:true,windowsHide:true,stdio:['ignore','ignore','ignore','ipc']
    })
    const timer=setTimeout(()=>finish(false),8000)
    function finish(ok){
      server.removeAllListeners('message')
      server.removeAllListeners('exit')
      clearTimeout(timer)
      if(server.connected)server.disconnect()
      if(!ok)failed()
    }
    server.once('error',()=>finish(false))
    server.once('exit',()=>finish(false))
    server.once('message',message=>finish(message==='panel-opened'))
    server.unref()
  }catch{failed()}
}

async function install(){
  const [major,minor]=process.versions.node.split('.').map(Number)
  if(major<22||major===22&&minor<13)throw Error('需要 Node.js 22.13 或更高版本。')
  const args=process.argv.slice(2)
  if(args.length===1&&args[0]==='--probe'){
    if(!binaries.codex)process.exitCode=10
    return
  }
  if(args.length)throw Error('请运行 node install.mjs，或在 Windows 运行 .\\install.cmd --with-deps。')
  if(!binaries.codex)throw Error('未找到 codex.exe。请运行 .\\install.cmd --with-deps，或设置 TEAMCP_CODEX_EXE。')

  let cfg
  try{cfg=route()}catch{throw Error('无法读取 .relay/route.json，请检查原设置。')}
  if(!['codex','antigravity'].includes(cfg?.worker)||typeof cfg.autoProject!=='boolean')
    throw Error('无法识别原有的执行方设置，未修改。')
  // In particular, don't reset a user’s project or model preferences on retry.
  let state=routeStatus()
  const first=!state.registered
  if(!state.registered)state=await applyRoute({worker:cfg.worker,autoProject:cfg.autoProject})
  if(!state.registered)throw Error('未能核实 MCP 注册，请检查主客户端的配置和权限。')
  console.log('TeaMCP 已注册  '+labels[state.host]+' → '+labels[state.worker]+'  服务名 '+state.service)
  console.log('如主客户端已打开，请在其中重新加载该 MCP 服务。')
  showSettings(first)
}

install().catch(error=>{
  console.error('TeaMCP 安装未完成。'+error.message)
  process.exitCode=1
})
