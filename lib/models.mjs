const idPattern=/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,127}$/
const levelPattern=/^[a-z][a-z0-9_-]{0,31}$/

// Saved choices belong to a worker. A new model must not inherit another
// model's effort, and a follow-up must not adopt unrelated new panel defaults.
export function selection(worker,base={},overrides={}){
  const model=overrides.model??base.model
  const effort=overrides.effort??(model===base.model?base.effort:undefined)
  if(model!==undefined&&(typeof model!=='string'||!idPattern.test(model)))throw Error('请填写有效的模型 ID。')
  if(effort!==undefined){
    if(worker!=='codex')throw Error('Antigravity 不支持单独设置思考强度。请只传 model，如 pro 或具体模型 ID。')
    if(typeof effort!=='string'||!levelPattern.test(effort))throw Error('无效的思考强度。')
  }
  return {...(model?{model}:{}),...(effort?{effort}:{})}
}

export async function codexCatalog(server){
  const models=[]
  let cursor
  do{
    const page=await server.call('model/list',{limit:100,cursor})
    for(const m of page.data){
      if(m.hidden)continue
      models.push({id:m.model,name:m.displayName||m.model,default:m.isDefault,
        levels:m.supportedReasoningEfforts.map(e=>e.reasoningEffort),defaultEffort:m.defaultReasoningEffort})
    }
    cursor=page.nextCursor
  }while(cursor)
  const {config}=await server.call('config/read',{includeLayers:false})
  const model=config.model||models.find(m=>m.default)?.id
  return {models,model,effort:config.model_reasoning_effort||models.find(m=>m.id===model)?.defaultEffort}
}
export function checkCodexChoice(catalog,choice,activeModel=catalog.model){
  const id=choice.model||activeModel
  const found=catalog.models.find(m=>m.id===id)
  if(!found)throw Error('Codex 没有可用的模型 '+(id||'（未指定）')+'。可选 '+catalog.models.map(m=>m.id).join('、'))
  if(choice.effort&&!found.levels.includes(choice.effort))
    throw Error(id+' 不支持思考强度 '+choice.effort+'。可选 '+(found.levels.join('、')||'客户端默认'))
}
