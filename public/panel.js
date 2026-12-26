const $=s=>document.querySelector(s)
const field=$('fieldset'),save=$('.save'),form=$('#form')
const model=$('#model'),effort=$('#effort'),custom=$('#custom')
const refresh=$('#refresh-models')
const installAgy=$('#install-agy')
let installing=false
const levels={minimal:'最低',low:'低',medium:'中',high:'高',xhigh:'特高',max:'最大',ultra:'超高',persistent:'持续'}
const levelLabel=value=>levels[value]?levels[value]+' · '+value:value
let current,catalog,loading=false,loadError='',request=0
async function api(body,url='/api/route'){
  const res=await fetch(url,{method:body?'POST':'GET',
    headers:{'Content-Type':'application/json','X-Relay':$('meta[name="relay-key"]').content},
    body:body?JSON.stringify(body):undefined})
  const data=await res.json()
  if(!res.ok)throw Error(data.error)
  return data
}
function setOptions(el,pairs,value){
  el.replaceChildren(...pairs.map(([v,label])=>new Option(label,v)))
  if(value&&!pairs.some(([v])=>v===value))el.add(new Option(value+(loading?'':'（当前不可用）'),value))
  el.value=value||''
}
function renderEffort(value){
  const codex=form.elements.worker.value==='codex'
  const active=catalog?.models.find(m=>m.id===(model.value||catalog.model))
  const defaultLabel=codex?'跟随客户端'+(!model.value&&catalog?.effort?'（'+catalog.effort+'）':''):'由模型决定'
  const choices=codex?active?.levels||[]:[]
  setOptions(effort,[['',defaultLabel],...choices.map(v=>[v,levelLabel(v)])],value)
  effort.disabled=!codex||loading||(!choices.length&&!value)
  $('#custom-row').hidden=codex||model.value!=='@custom'
  custom.disabled=$('#custom-row').hidden
  custom.required=!custom.disabled
  const info=$('#model-info')
  installAgy.hidden=codex||catalog?.setup!=='install'
  installAgy.disabled=installing
  installAgy.textContent=installing?'正在下载并校验…':'安装 Antigravity CLI（约 320 MB）'
  info.classList.toggle('bad',!!loadError)
  info.textContent=loading?'正在读取'+(codex?' Codex ':' Antigravity ')+'的可用模型…':
    loadError||(!codex?(custom.disabled?
      '来自 Antigravity CLI。请与桌面端使用同一账号，思考强度由模型决定。':
      '手动输入的模型 ID 未经校验。不可用时，客户端可能改用 Flash。'):
      '用于新子任务。派发时可以单独指定模型和强度，续聊沿用原任务的选择。')
}
function renderModels(saved){
  const worker=form.elements.worker.value
  const codex=worker==='codex'
  const presets=(catalog?.models||[]).map(m=>[m.id,m.name])
  const manual=!codex&&saved.model&&!presets.some(([id])=>id===saved.model)
  if(!codex&&!loading)presets.push(['@custom','填写模型 ID…'])
  const caption=loading?'正在获取模型…':'跟随客户端'+(catalog?.model?'（'+catalog.model+'）':'')
  setOptions(model,[['',caption],...presets],manual?'@custom':saved.model)
  model.disabled=loading
  refresh.disabled=loading
  custom.value=manual?saved.model:''
  renderEffort(saved.effort)
}
async function loadModels(retry=false){
  const worker=form.elements.worker.value
  const saved=retry?selection():current.defaults?.[worker]||{}
  const seq=++request
  catalog=null
  loadError=''
  loading=true
  renderModels({})
  draw()
  try{
    const result=await api(null,'/api/models?worker='+worker)
    if(seq!==request)return
    if(result.worker!==worker)throw Error('设置服务版本过旧，请先运行 stop.cmd，再运行 start.cmd。')
    catalog=result
    loadError=result.message||''
  }catch(error){
    if(seq!==request)return
    loadError=worker==='codex'?'无法读取 Codex 模型。请检查登录状态后重试。':error.message
  }
  loading=false
  renderModels(saved)
  draw()
}
function selection(){
  const id=model.value==='@custom'?custom.value.trim():model.value
  return {...(id?{model:id}:{}),...(effort.value?{effort:effort.value}:{})}
}
function notice(text,error=false){
  $('#notice').textContent=text
  $('#notice').hidden=!text
  $('#notice').classList.toggle('bad',error)
}
function draw(){
  const worker=form.elements.worker.value
  const codex=worker==='codex'
  const host=codex?'Antigravity':'Codex'
  const registered=current?.registered&&current.worker===worker
  const service=current.worker===worker?(current.service||(registered?'relay':'teamcp')):'teamcp'
  const chosen=selection(),saved=current.defaults?.[worker]||{}
  const dirty=current.worker!==worker||current.autoProject!==$('#sync').checked||
    chosen.model!==saved.model||chosen.effort!==saved.effort
  $('#host').textContent=host
  $('#state').classList.toggle('good',registered&&!dirty)
  $('#state span').textContent=dirty?'设置待保存':registered?'MCP 已注册':'MCP 未注册'
  const syncInfo=codex?'按工作目录匹配，缺少时只同步项目名称和工作目录。已有项目保持原样。':'按目录复用派工自动化。缺少时，用项目名称和工作目录配置专属自动化，保留原项目设置。'
  $('#sync-info').textContent=$('#sync').checked?syncInfo:codex?'只使用已有项目。找不到相同工作目录时暂停派发。':'只使用已配置的派工自动化。找不到对应目录时暂停派发。'
  $('#policy').textContent=registered?'设置对下一次派发生效。':'保存时将在 '+host+' 注册本地 '+service+' MCP。'
  const preference=(chosen.model?'，模型用 '+chosen.model:'')+(chosen.effort?'，思考强度用 '+chosen.effort:'')
  $('#example').textContent='用 '+service+' 把当前项目的代码检查交给 '+(codex?'Codex':'Antigravity')+preference+'，只读检查，不修改文件。收到结果后，请你核实验收。'
  $('#hint').textContent=codex?'在 Antigravity 的本地项目中按需确认 '+service+' 工具权限。可在 Codex 最近会话中搜索「TeaMCP」。关闭设置页后仍可派发。':'在 Codex 的本地项目中发起。Antigravity 的子任务在自动化专属项目里执行，新目录需在「自动化」中确认一次权限。'
  save.disabled=(!dirty&&registered)||loading||(!custom.disabled&&!chosen.model)
}
function load(data){
  current=data
  form.elements.worker.value=data.worker
  $('#sync').checked=data.autoProject
  field.disabled=false
  loadModels()
}
refresh.onclick=()=>loadModels(true)
installAgy.onclick=async()=>{
  if(installing)return
  installing=true
  renderEffort('')
  notice('')
  try{
    await api({confirm:true},'/api/install-agy')
    if(form.elements.worker.value==='antigravity')await loadModels(true)
  }catch(e){notice(e.message,true)}
  finally{installing=false;installAgy.disabled=false;installAgy.textContent='安装 Antigravity CLI（约 320 MB）'}
}
form.addEventListener('change',event=>{
  notice('')
  if(event.target.name==='worker'){loadModels();return}
  else if(event.target===model)renderEffort('')
  draw()
})
custom.addEventListener('input',()=>{notice('');draw()})
form.addEventListener('submit',async event=>{
  event.preventDefault()
  const payload={worker:form.elements.worker.value,autoProject:$('#sync').checked,choice:selection()}
  field.disabled=true
  try{
    load(await api(payload))
    notice('设置已保存。请在 '+$('#host').textContent+' 的主会话里发起任务。')
  }catch(e){notice(e.message,true)}finally{field.disabled=false}
})
$('#copy').onclick=async()=>{
  try{await navigator.clipboard.writeText($('#example').textContent);notice('已复制示例。')}catch{notice('请直接选中示例文字复制。',true)}
}
async function refreshActivity(){
  if(document.visibilityState!=='visible')return
  const line=$('#activity')
  try{
    const tasks=await api(null,'/api/running')
    line.classList.toggle('live',tasks.length>0)
    line.textContent=tasks.length?tasks.map(({worker,id,startedAt})=>{
      const minutes=Math.max(0,Math.floor((Date.now()-startedAt)/60000))
      return (worker==='codex'?'Codex':'Antigravity')+' · '+id+' 运行中 · '+(minutes?minutes+' 分钟':'刚刚开始')
    }).join('　／　'):'当前没有运行中的子任务。可在主会话中派发任务。'
  }catch{
    line.classList.remove('live')
    line.textContent='无法读取任务状态，请重新启动设置服务并刷新页面。'
  }
}
try{
  load(await api())
  document.addEventListener('visibilitychange',refreshActivity)
  setInterval(refreshActivity,4000)
  refreshActivity()
  const visible=()=>{
    if(document.visibilityState!=='visible')return
    document.removeEventListener('visibilitychange',visible)
    api({},'/api/panel-seen').catch(()=>{})
  }
  document.addEventListener('visibilitychange',visible)
  visible()
}catch(e){notice('无法加载设置，请重新打开本地设置页。'+e.message,true)}
