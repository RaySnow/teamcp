import { existsSync, readdirSync, readFileSync, realpathSync, statSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isAbsolute, join, dirname, basename, parse } from 'node:path'
import { createHash } from 'node:crypto'
import { AppServer } from './codex.mjs'
import { home, root, dataDir, workspaceUri, readJSON } from './settings.mjs'

export const geminiDir=join(home,'.gemini','config')
export const routePath=join(dataDir,'route.json')
export const hostFor=worker=>worker==='codex'?'antigravity':'codex'
export function route(){
  return readJSON(routePath,{worker:'codex',autoProject:true})
}
export function folder(value){
  if(typeof value!=='string' || !isAbsolute(value) || /^[/\\]{2}/.test(value))throw Error('请传入主会话当前项目的本机绝对路径')
  const path=realpathSync(value)
  if(!statSync(path).isDirectory()||path===parse(path).root||keyOf(path)===keyOf(home)||/^[/\\]{2}/.test(path))throw Error('请选择具体项目文件夹')
  return path
}
export const keyOf=path=>process.platform==='win32'?path.toLowerCase():path
export const projectKey=path=>createHash('sha256').update(keyOf(path)).digest('hex').slice(0,28)
export function localPath(uri){
  try{return uri?.startsWith('file:///')?folder(fileURLToPath(uri)):null}catch{return null}
}
function equivalent(a,b){
  try{return keyOf(folder(a))===keyOf(b)}catch{return false}
}
export function gravityProjects(dir=join(geminiDir,'projects')){
  const list=[]
  if(!existsSync(dir))return list
  const self=readJSON(join(dirname(dir),'config.json'),{}).sidecars||{}
  const relayIds=new Set(Object.entries(self).filter(([id])=>id==='relay-desk'||id.startsWith('relay-project-')).map(([,e])=>e.projectId))
  for(const file of readdirSync(dir,{withFileTypes:true})){
    if(!file.isFile()||!file.name.endsWith('.json'))continue
    try{
      const p=readJSON(join(dir,file.name))
      if(!p.id||p.sidecar&&!relayIds.has(p.id))continue
      for(const item of p.projectResources?.resources||[]){
        const resource=item.gitFolder||item
        const path=localPath(resource.folderUri)
        if(path)list.push({name:p.name||basename(path),path,id:p.id,readOnly:resource.allowWrite===false,sidecar:!!p.sidecar})
      }
    }catch{/* Ignore incomplete or unsupported project files. */}
  }
  return list.sort((a,b)=>Number(a.sidecar)-Number(b.sidecar))
}
export async function withCodex(fn){
  const server=new AppServer(root)
  try{await server.ready;return await fn(server)}finally{server.end()}
}
export async function codexProjects(server){
  const result=[]
  let cursor
  do{
    const page=await server.call('project/list',{limit:100,cursor})
    result.push(...page.data)
    cursor=page.nextCursor
  }while(cursor)
  return result
}
export async function ensureCodex(server,source,auto){
  const all=await codexProjects(server)
  const matches=all.filter(p=>p.roots.some(r=>equivalent(r.path,source.path)))
  const found=matches.find(p=>p.name===source.name)||matches[0]
  if(found)return {id:found.id,name:found.name,created:false}
  if(!auto)throw Error('Codex 尚无此目录的项目，自动补建已关闭。')
  const {project}=await server.call('project/create',{
    name:source.name,roots:[{path:source.path}],idempotencyKey:'relay-'+projectKey(source.path)
  })
  if(!project?.id||!project.roots.some(r=>equivalent(r.path,source.path)))throw Error('无法确认 Codex 项目目录')
  return {id:project.id,name:project.name,created:true}
}
export function sourceProject(projects,path,roots,requestedName){
  if(roots!==null&&!roots.some(p=>p&&equivalent(p,path)))throw Error('目录不在本次 MCP 客户端声明的项目根目录中。')
  const matches=projects.filter(p=>equivalent(p.path,path))
  if(!matches.length)throw Error('请先在主客户端打开这个本地项目，再传入它的工作目录。')
  const named=matches.find(p=>p.name===requestedName)
  if(requestedName&&!named)throw Error('主客户端项目名称与目录不匹配，请核实名称或省略名称。')
  if(!named&&matches.filter(x=>!x.sidecar).length>1)throw Error('同一目录有多个项目，请补充主客户端的 project_name。')
  return named||matches[0]
}
export async function lookupSource(host,workspace,roots=null,name){
  const dir=folder(workspace)
  const projects=host==='antigravity'?gravityProjects():await withCodex(async s=>
    (await codexProjects(s)).flatMap(p=>p.roots.map(r=>({id:p.id,name:p.name,path:r.path}))))
  return {...sourceProject(projects,dir,roots,name),path:dir}
}

// Antigravity creates the native project when the user enables its dedicated sidecar.
export function gravityLink(source,auto,{configDir=geminiDir,store=dataDir}={}){
  const key=projectKey(source.path)
  const sidecars=join(configDir,'sidecars')
  const projects=gravityProjects(join(configDir,'projects'))
  const existing=projects.find(p=>!p.sidecar&&equivalent(p.path,source.path))
  const standard=readJSON(join(sidecars,'relay-desk','sidecar.json'),null)
  const mainMailbox=join(store,'bridge')
  const shared=standard?.args?.[1]===mainMailbox&&equivalent(standard.args[2],source.path)
  const id=shared?'relay-desk':'relay-project-'+key
  const dir=join(sidecars,id)
  const mailbox=shared?mainMailbox:join(store,'inboxes',key)
  const file=join(dir,'sidecar.json')
  let config=readJSON(file,null)
  if(!config){
    if(!auto)throw Error('没有此目录的 Antigravity 项目桥接，自动补建已关闭。')
    mkdirSync(dir,{recursive:true})
    mkdirSync(mailbox,{recursive:true})
    const script=join(dir,'sidecar.mjs')
    if(existsSync(script))throw Error('此目录已有尚未配置的自动化脚本，请检查后重试。')
    writeFileSync(script,readFileSync(join(root,'sidecar.mjs')),{flag:'wx'})
    config={command:process.execPath,args:['sidecar.mjs',mailbox,source.path],
      display_name:existing?'派工 · '+existing.name:source.name,description:'派工 · Codex 子任务工作区 '+source.path,restart_policy:'on-failure',
      agent_permissions:{workspace_uris:[workspaceUri(source.path)],access_grants:[]}}
    writeFileSync(file,JSON.stringify(config,null,2),{flag:'wx',mode:0o600})
  }
  if(config.args?.[1]!==mailbox||!equivalent(config.args?.[2],source.path))throw Error('桥接目录不一致，已保留原设置。')
  const ready=readJSON(join(mailbox,'ready.json'),null)
  if(!ready||!equivalent(ready.workspace,source.path)||Date.now()-ready.at>13000)
    throw Error('请在 Antigravity → 自动化启用「'+config.display_name+'」，核对 '+source.path+' 后再次调用。')
  const projectId=readJSON(join(configDir,'config.json'),{}).sidecars?.[id]?.projectId
  const p=projects.find(p=>p.sidecar&&p.id===projectId && equivalent(p.path,source.path))
  if(!p)throw Error('请核实 Antigravity 自动化专属项目中的工作目录。')
  return {id:p.id,name:p.name,mailbox,workspace:ready.workspace,readOnly:p.readOnly||existing?.readOnly}
}
