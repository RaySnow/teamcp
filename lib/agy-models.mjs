import { execFile } from 'node:child_process'
import { promisify,stripVTControlCharacters } from 'node:util'
import { agyExecutable,cleanEnv,root } from './settings.mjs'
import { selection } from './models.mjs'

const run=promisify(execFile)

// agy models writes ID<TAB>label on stdout and progress/diagnostics on stderr.
// Keep effort-specific IDs distinct. These are the values agentapi --model takes.
export function parseAgyModels(stdout){
  const models=new Map()
  for(const line of stripVTControlCharacters(stdout).split(/\r?\n/)){
    const [rawId,rawName,...rest]=line.split('\t')
    const id=rawId.trim(),name=rawName?.trim()
    if(rest.length||!name||name.length>160||/[\x00-\x1f\x7f]/.test(name))continue
    try{selection('antigravity',{model:id})}catch{continue}
    if(!models.has(id))models.set(id,{id,name})
  }
  if(!models.size)throw Error('没有读到可用模型。请确认 Antigravity CLI 已登录并支持 agy models，然后刷新。')
  return {models:[...models.values()]}
}

export async function readAgyModels(exe,execute=run){
  if(!exe)return {models:[],setup:'install',message:'列出账号模型需要 Antigravity CLI。可安装到 TeaMCP 目录，也可跟随客户端或手填模型 ID。'}
  let result
  try{
    result=await execute(exe,['models'],{
      cwd:root,env:{...cleanEnv(),NO_COLOR:'1'},windowsHide:true,timeout:30000,maxBuffer:262144,encoding:'utf8'
    })
  }catch(e){
    if(e.killed||e.code==='ETIMEDOUT')throw Error('读取 Antigravity 模型超时，请检查网络后刷新。')
    throw Error('无法读取 Antigravity 模型。请确认 CLI 与桌面端使用同一账号，在终端运行 agy models 后刷新。')
  }
  return parseAgyModels(result.stdout)
}

// Share an in-flight lookup, never persist an account's catalog across refreshes.
let pending
export function gravityCatalog(){
  if(!pending)pending=readAgyModels(agyExecutable()).finally(()=>{pending=null})
  return pending
}
