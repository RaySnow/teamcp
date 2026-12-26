import { join } from 'node:path'
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { binaries, root, dataDir, save, cleanEnv } from './settings.mjs'
import { geminiDir, hostFor, route, routePath, withCodex } from './projects.mjs'
import { codexCatalog, checkCodexChoice, selection } from './models.mjs'

const program=join(root,'mcp.mjs')
const service='teamcp'
const legacyNames=['relay','paigong']
const configFile=join(geminiDir,'mcp_config.json')
export function entry(host){
  return {command:process.execPath,args:[program,host],cwd:root,timeoutSeconds:1300,
    tools:{delegate:{eager:true,background:'always'},history:{eager:true},open_settings:{eager:true}}}
}
function same(v,host){
  return v?.command===process.execPath && v?.args?.[0]===program && v?.args?.[1]===host
}
function configText(file){
  if(!existsSync(file))return ''
  if(lstatSync(file).isSymbolicLink())throw Error('MCP 配置为链接，请检查原配置，未修改。')
  return readFileSync(file,'utf8')
}
function parse(text){
  let cfg
  try{cfg=text.trim()?JSON.parse(text.trim()):{}}
  catch{throw Error('原 MCP 配置不是有效 JSON，请检查原文件，未修改。')}
  if(!cfg||typeof cfg!=='object'||Array.isArray(cfg))throw Error('原 MCP 配置格式无法合并。')
  cfg.mcpServers??={}
  if(typeof cfg.mcpServers!=='object'||Array.isArray(cfg.mcpServers))throw Error('原 mcpServers 格式无法合并。')
  return cfg
}
function gravityName(servers){
  // Keep the original client registration and its grants on existing installs.
  if(Object.hasOwn(servers,service))return service
  return legacyNames.find(name=>same(servers[name],'antigravity'))||service
}
export function registerGravity(file=configFile){
  const raw=configText(file)
  const cfg=parse(raw)
  const name=gravityName(cfg.mcpServers)
  const prev=cfg.mcpServers[name]
  if(Object.hasOwn(cfg.mcpServers,name)){
    if(!same(prev,'antigravity'))throw Error('Antigravity 已有其他名为 '+name+' 的 MCP 服务，未覆盖。')
    if(prev.disabled)throw Error('请先在 Antigravity 的 MCP 服务器列表中启用 '+name+'。')
    return
  }
  if(raw.length&&!existsSync(file+'.before-teamcp'))writeFileSync(file+'.before-teamcp',raw,{flag:'wx',mode:0o600})
  if(configText(file)!==raw)throw Error('客户端正在更新配置，请稍后重试。')
  cfg.mcpServers[name]=entry('antigravity')
  save(file,cfg)
}
function codex(args){
  if(!binaries.codex)throw Error('未安装 Codex')
  return execFileSync(binaries.codex,['mcp',...args],{cwd:root,env:cleanEnv(),windowsHide:true,timeout:11000,encoding:'utf8',stdio:['ignore','pipe','pipe']})
}
function codexEntry(name){
  try{return JSON.parse(codex(['get',name,'--json']))}catch(e){
    if(e.stderr?.includes("No MCP server named '"+name+"'"))return null
    throw Error('未能读取 Codex MCP 配置，未写入。')
  }
}
function codexRegistration(){
  const current=codexEntry(service)
  if(!current)for(const name of legacyNames){
    const legacy=codexEntry(name)
    if(same(legacy?.transport,'codex'))return {name,current:legacy}
  }
  return {name:service,current}
}
function registerCodex(){
  const {name,current}=codexRegistration()
  if(current){
    if(!same(current.transport,'codex'))throw Error('Codex 已存在其他同名服务，未覆盖。')
    if(current.enabled===false)throw Error('请在 Codex 启用 '+name+' MCP。')
    return
  }
  try{codex(['add',name,'--',process.execPath,program,'codex'])}catch{throw Error('Codex 未能注册 '+name+' MCP。')}
}
export async function applyRoute({worker,autoProject,choice}){
  if(!['codex','antigravity'].includes(worker)||typeof autoProject!=='boolean')throw Error('请选择有效的执行方和项目选项。')
  const defaults={...route().defaults}
  if(choice!==undefined){
    if(!choice||typeof choice!=='object'||Array.isArray(choice)||Object.keys(choice).some(k=>!['model','effort'].includes(k)))throw Error('请检查模型设置。')
    const selected=selection(worker,choice)
    if(worker==='codex'&&(selected.model||selected.effort))
      checkCodexChoice(await withCodex(codexCatalog),selected)
    defaults[worker]=selected
  }
  mkdirSync(dataDir,{recursive:true})
  if(worker==='codex'){
    mkdirSync(geminiDir,{recursive:true})
    registerGravity()
  }else registerCodex()
  save(routePath,{worker,autoProject,defaults})
  return routeStatus()
}
export function routeStatus(){
  const cfg=route(),host=hostFor(cfg.worker)
  let registered=false,name=service
  try{
    if(host==='codex'){
      const result=codexRegistration()
      name=result.name
      registered=same(result.current?.transport,host)&&result.current?.enabled!==false
    }else{
      const servers=parse(configText(configFile)).mcpServers
      name=gravityName(servers)
      registered=same(servers[name],host)&&!servers[name].disabled
    }
  }catch{}
  return {...cfg,host,registered,service:name}
}
