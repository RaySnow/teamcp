import { binaries, labels, version } from './lib/settings.mjs'
import { createPanel, panelHint, panelSeen } from './lib/panel.mjs'
import { route } from './lib/projects.mjs'
import { applyRoute, routeStatus } from './lib/registration.mjs'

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
  if(!first&&panelSeen())console.log(panelHint)
  else{
    console.log('TeaMCP v'+version+' 子任务设置可选择执行方、模型和思考强度。')
    console.log((await createPanel().open()).notice)
  }
}

install().catch(error=>{
  console.error('TeaMCP 安装未完成。'+error.message)
  process.exitCode=1
})
