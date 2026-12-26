const $=sel=>document.querySelector(sel)
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]))
const names={codex:'Codex',claude:'Claude Code',antigravity:'Antigravity'}
let agents=['codex','antigravity']
const labels={chat:'对话',plan:'正在分工',work:'执行中',review:'验收中',done:'已完成',paused:'已暂停',queued:'排队中',waiting:'等待分派',working:'执行中',submitted:'已交付',reviewing:'验收中',accepted:'已通过',returned:'已退回'}
const paths={
 plus:'M12 5v14M5 12h14',chat:'M20 14a4 4 0 0 1-4 4H9l-5 3V7a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4Z M8 9h8m-8 4h5',
 board:'M3 4h18v16H3z M9 4v16M15 4v16',plug:'M9 3v5m6-5v5M5 8h14M7 8v4a5 5 0 0 0 10 0V8m-5 9v4',
 folder:'M3 5h7l2 3h9v11H3z',down:'M6 9l6 6 6-6',right:'M9 6l6 6-6 6',check:'M5 12l4 4L19 6',
 up:'M12 20V4M5 11l7-7 7 7',sync:'M20 10a8 8 0 0 0-14-4L3 9m0-5v5h5m-4 5a8 8 0 0 0 14 4l3-3m0 5v-5h-5',
 play:'M7 4l13 8-13 8z',clock:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 7v5l3 2',
 stop:'M7 7h10v10H7z',close:'M6 6l12 12M18 6L6 18',copy:'M9 9h11v11H9z M5 15H4V4h11v1',
 menu:'M4 6h16M4 12h16M4 18h16',info:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0ZM12 11v5m0-9v.4',
 nodes:'M12 9v5m-7 2v-2h14v2M9 3h6v6H9zM2 16h6v5H2zm14 0h6v5h-6Z',
 arrow:'M4 12h16m-7-7 7 7-7 7',back:'M20 12H4m7 7-7-7 7-7'
}
const icon=(id,size=18)=>`<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[id]}"/></svg>`
const mark=`<svg viewBox="0 0 36 36" width="34" height="34" fill="none"><rect x="1" y="1" width="34" height="34" rx="11" fill="#315af0"/><path d="M8 21l8-9h7l-8 9H8Z" fill="white"/><path d="M14 25l8-9h7l-8 9h-7Z" fill="#b7e8ff"/></svg>`
function avatar(a){
  const glyph={
    claude:`<g stroke="#d56943" stroke-width="3.4" stroke-linecap="round">${Array.from({length:13},(_,i)=>`<path transform="rotate(${i*27.7} 20 20)" d="M20 20L${19+i%3} ${4+(i%4)*1.2}"/>`).join('')}</g>`,
    codex:'<rect x="3" y="4" width="34" height="32" rx="10" fill="#2961eb"/><path d="M11 14l7 6-7 6m10 0h8" fill="none" stroke="white" stroke-linejoin="round" stroke-linecap="round" stroke-width="3.1"/>',
    antigravity:'<path d="M5 31C13 30 15 17 18 11Q20 7 22 11C25 17 27 30 35 31" stroke="#4285f4" fill="none" stroke-width="5" stroke-linecap="round"/><path d="M5 31Q11 30 14 21" stroke="#ea4335" fill="none" stroke-width="5" stroke-linecap="round"/><path d="M13.5 22L16 16" stroke="#fbbc04" stroke-width="5" fill="none"/><path d="M26 21Q29 31 35 31" stroke="#34a853" fill="none" stroke-width="5" stroke-linecap="round"/>'
  }[a]
  return `<svg class="avatar" viewBox="0 0 40 40" aria-hidden="true">${glyph}</svg>`
}
const ok=s=>['已登录','已连接'].includes(s)
const pill=(s)=>`<span class="status ${s}"><i></i>${labels[s]||''}</span>`
const time=t=>new Date(t).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})
const date=t=>new Date(t).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'})
const shortId=r=>r.id.slice(0,8)
let state={rooms:[],health:{},workspace:''},demo=sessionStorage.getItem('relay.demo')==='true',lead='codex',kind='task',busy=false,detailsId='',noticeTimer
const rooms=()=>state.rooms.filter(r=>r.demo===demo&&(!r.demo||r.team?.length===agents.length))
const room=id=>rooms().find(r=>r.id===id)
const route=()=>location.hash.slice(1)||'new'
const drafts=new Map()
const draftKey=id=>(demo?'demo.':'live.')+id
function notify(message){
  $('#toast').textContent=message;$('#toast').hidden=false
  clearTimeout(noticeTimer)
  noticeTimer=setTimeout(()=>$('#toast').hidden=true,4200)
}
async function request(path,data){
  const res=await fetch('/api/'+path,{method:data?'POST':'GET',headers:{'X-Relay':$('meta[name="relay-key"]').content,'Content-Type':'application/json'},body:data?JSON.stringify(data):undefined})
  const json=await res.json()
  if(res.status===403&&path.startsWith('state')&&json.error?.includes('重启')){location.reload();return {}}
  if(!res.ok)throw Error(json.error||'连接失败')
  return json
}
function shell(){
  const id=route(),page=id==='board'||id==='clients'?id:'chat'
  const list=rooms().sort((a,b)=>b.updated-a.updated)
  const active=list.filter(r=>r.kind==='task'&&!r.finished).length
  const count=agents.filter(a=>ok(state.health[a])).length
  const scroll=$('.history')?.scrollTop||0
  $('#sidebar').innerHTML=`<a class="brand" href="#new">${mark}<strong>接力</strong><span>Relay Desk</span></a>
  <a class="button primary new" href="#new" data-act="new">${icon('plus')}新会话</a>
  <nav>${[['chat','会话','new'],['board','任务看板','board'],['plug','客户端','clients']].map(([i,t,l])=>`<a href="#${l}" class="${(l==='new'?'chat':l)===page?'current':''}">${icon(i)}${t}${i==='board'&&active?`<b class="number">${active}</b>`:''}</a>`).join('')}</nav>
  <div class="divider"></div><div class="muted small recent">最近会话</div>
  <div class="history">${list.map(r=>`<a href="#${r.id}" class="${r.id===id?'current':''}">${avatar(r.lead)}<span>${esc(r.title)}</span>${r.next?`<i class="dot ${r.error?'amber':'blue'}"></i>`:''}</a>`).join('')||'<div class="empty-side">暂无会话</div>'}</div>
  <button class="workspace" data-act="copy" data-value="${esc(state.workspace)}" title="复制工作目录">${icon('folder',21)}<span><b>本地工作区</b><small>${esc(state.workspace)}</small></span>${icon('copy',15)}</button>`
  $('.history').scrollTop=scroll
  $('#bar').innerHTML=`<button class="mobile plain" data-act="menu">${icon('menu')}</button><div class="crumb">${page==='chat'?`<a href="#new">会话</a>${icon('right',14)}<strong>${esc(room(id)?.title||'新会话')}</strong>`:page==='board'?'任务看板':'客户端接入'}</div>
  <button class="mode ${demo?'demo':''}" data-act="mode">${icon(demo?'back':'play',15)}${demo?'退出演示':'本地演示'}</button>
  <a class="health" href="#clients"><i class="dot ${count===agents.length?'green':'amber'}"></i>${count}/${agents.length} 已接入</a>`
}
function hero(){
  if(agents.length===2)return `<div class="illustration pair">
    <div class="tile chief">${avatar(lead)}</div>
    <div class="exchange"><span>派发 ${icon('arrow',18)}</span><span>${icon('back',18)} 验收</span></div>
    <div class="tile">${avatar(agents.find(a=>a!==lead))}</div>
  </div>`
  const others=agents.filter(a=>a!==lead)
  return `<div class="illustration">
    <svg class="wires" viewBox="0 0 328 100" fill="none">
    <g stroke="#a5bbff" stroke-dasharray="3 5" stroke-width="1.5"><path d="M48 68Q105 68 164 31T280 68"/><path d="M48 68Q105 68 164 31Q223 68 280 68"/></g>
    <g stroke="#789aff" stroke-width="2" stroke-linecap="round"><path d="M91 18v10m-5-5h10M221 76v8m-4-4h8"/></g>
    <circle cx="245" cy="21" r="3" fill="#ffb48c"/><circle cx="116" cy="74" r="2.7" fill="#92bcff"/></svg>
    ${[others[0],lead,others[1]].map(a=>`<div class="tile ${a===lead?'chief':''}">${avatar(a)}</div>`).join('')}</div>`
}
function start(){
  return `<div class="landing">
  ${hero()}
  <h1>${kind==='task'?'今天一起完成什么？':'想和谁聊聊？'}</h1>
  <p class="intro">${demo?'在本地模拟完整流程，不调用模型，也不修改文件。':kind==='task'?(agents.length===2?names[lead]+' 负责派发和验收，'+names[agents.find(a=>a!==lead)]+' 负责执行。':'主 Agent 拆分任务并验收，另外两位依次执行。'):'消息会同步到所选客户端，可以随时转为协作任务。'}</p>
  <div class="composer">
    <div class="tabs"><button data-act="kind" data-value="task" class="${kind==='task'?'active':''}">${icon('nodes',16)}协作任务</button><button data-act="kind" data-value="chat" class="${kind==='chat'?'active':''}">${icon('chat',16)}单独聊天</button></div>
    <textarea id="input" aria-label="消息内容" maxlength="4000" placeholder="${kind==='task'?'描述目标和验收标准，例如：为这个项目补充单元测试并检查覆盖情况…':'输入消息…'}"></textarea>
    <div class="sendrow"><span>${icon('folder',16)}${esc(state.workspace.split(/[\\/]/).pop())}</span><small>Ctrl + Enter</small>
    <button class="primary send" data-act="submit">${demo?'开始演示':kind==='task'?'开始调度':'发送'}${icon('arrow',16)}</button></div>
  </div>
  <div class="selector-head"><strong>${kind==='task'?'选择主 Agent':'选择客户端'}</strong>${demo?'<span>演示模式</span>':'<a href="#clients">管理接入 '+icon('right',14)+'</a>'}</div>
  <div class="chooser ${agents.length===2?'duo':''}">${agents.map(a=>`<button class="choice ${a===lead?'selected':''}" data-act="lead" data-value="${a}">${avatar(a)}<span><b>${names[a]}</b><small><i class="dot ${demo||ok(state.health[a])?'green':'amber'}"></i>${demo?'演示':esc(state.health[a])}</small></span><em>${a===lead?icon('check',13):''}</em></button>`).join('')}</div>
  </div>`
}
function controls(r){
  if(!r.next)return ''
  return `<button data-act="${r.error?'retry':'stop'}" data-id="${r.id}" class="${r.error?'primary':'outline'}">${icon(r.error?'play':'stop',15)}${r.error?'继续':'暂停'}</button>`
}
function taskCard(r){
  return `<button class="card" data-act="detail" data-id="${r.id}"><div class="row">${pill(r.status)}<small>${date(r.updated)} ${time(r.updated)}</small></div>
  <h3>${esc(r.title)}</h3><div class="small muted">${r.error?'需处理 · '+esc(r.error.slice(0,48)):r.next?names[r.next.agent]+' · '+labels[r.next.type]:'所有交付已通过验收'}</div>
  <div class="progress">${r.team.slice(1).map((a,i)=>`<span class="${r.steps[i]?.status==='accepted'?'complete':r.steps[i]?.status==='working'?'running':''}"></span>`).join('')}</div>
  <div class="row"><span class="inline">${avatar(r.lead)}${names[r.lead]}</span><small>${r.steps.filter(s=>s.status==='accepted').length} / ${r.team.length-1} 已通过</small></div></button>`
}
function board(){
  const jobs=rooms().filter(r=>r.kind==='task')
  return `<div class="wide"><div class="row heading"><div><h1>任务看板</h1><p>${demo?'本地演示 · ':''}共 ${jobs.length} 个任务 · ${jobs.filter(r=>r.finished).length} 个已完成</p></div><a class="button primary" data-act="new" href="#new">${icon('plus')}新建任务</a></div>
  <div class="board">${[['待处理',['paused','queued'],'amber'],['执行中',['plan','work'],'blue'],['验收中',['review'],'violet'],['已完成',['done','chat'],'green']].map(([name,states,color])=>{
    const matches=jobs.filter(r=>states.includes(r.status))
    return `<section class="lane"><h3><i class="dot ${color}"></i>${name}<span>${matches.length}</span></h3>${matches.map(taskCard).join('')||'<div class="empty-lane">暂无任务</div>'}</section>`
  }).join('')}</div></div>`
}
const tips={
  codex:'使用本机 Codex App Server。请在 Codex 桌面端打开工作目录，在项目会话列表中查看「接力」开头的会话。未登录时请运行 codex login。',
  claude:'双击项目内的 claude-login.cmd 完成登录。在 VS Code 打开工作目录，进入 Claude Code 扩展的会话历史。若已登录，点击上方重新检查。',
  antigravity:'保持 Antigravity 桌面端开启。在「自动化」中找到「接力 · Relay Desk」，点右侧「恢复」，核对工作目录后点「启用」。会话出现在该自动化的专属项目里。若未安装桥接，双击 setup-antigravity.cmd 后重启客户端。'
}
function clients(){
  return `<div class="wide clients"><div class="row heading"><div><h1>客户端接入</h1><p>本机账号授权 · 原生会话同步</p></div><button class="outline" data-act="check">${icon('sync',16)}重新检查</button></div>
  <div class="pathbox">${icon('folder')}<b>工作目录</b><code>${esc(state.workspace)}</code><button class="plain" data-act="copy" data-value="${esc(state.workspace)}">${icon('copy',16)}复制</button></div>
  ${agents.map(a=>`<section class="client"><div>${avatar(a)}<h3>${names[a]}</h3><span class="state"><i class="dot ${ok(state.health[a])?'green':'amber'}"></i>${esc(state.health[a])}</span></div><p>${tips[a]}</p></section>`).join('')}
  ${agents.length===2?`<div class="row smoke"><span>用一道算术题验证派发、交付和验收。会调用真实模型。</span><button class="outline" data-act="smoke" ${demo||!agents.every(a=>ok(state.health[a]))?'disabled':''}>双端自检</button></div>`:''}
  <p class="note">仅同步由接力创建的会话。任务会把目标、近期消息和交付内容交给团队成员。请勿粘贴密钥。原客户端续聊只同步到会话记录，不会自动发起新任务。请等当前轮次结束再切换客户端。</p></div>`
}
const kinds={goal:'目标',plan:'任务分工',delivery:'交付',accepted:'验收通过',returned:'退回修改',native:'原生续聊',unparsed:'未识别的回复'}
function message(m){
  const user=m.from==='user'
  return `<article class="message ${user?'mine':''}">${user?'':avatar(m.from)}<div><div class="msg-head"><strong>${user?'你':names[m.from]}</strong>${kinds[m.kind]?`<span>${kinds[m.kind]}${m.via?' · '+names[m.via]:''}${m.to?' → '+names[m.to]:''}</span>`:''}<small>${time(m.at)}</small></div><div class="bubble">${esc(m.text)}</div></div></article>`
}
function conversation(r){
  return `<div class="thread"><div class="row thread-head"><div class="inline">${avatar(r.lead)}<strong>${names[r.lead]}</strong>${pill(r.status)}${r.demo?'<small>演示</small>':''}</div><div class="inline">
  ${r.demo?'':`<button class="plain" data-act="sync" data-id="${r.id}" title="同步原会话">${icon('sync',16)}</button>`}
  <button class="outline" data-act="detail" data-id="${r.id}">${icon('board',16)}${r.kind==='task'?'任务详情':'会话详情'}</button>${controls(r)}</div></div>
  <div class="log">${r.messages.map(message).join('')}
  ${r.next&&!r.error?`<p class="typing">${avatar(r.next.agent)}${names[r.next.agent]} · ${labels[r.next.type]}…</p>`:''}
  ${r.error||r.syncError?`<div class="warning">${esc(r.error||r.syncError)} <a href="#clients">查看接入</a></div>`:''}</div>
  <div class="composer reply"><textarea id="input" aria-label="继续对话" maxlength="4000" placeholder="${r.next?'当前任务结束后可以继续聊天':'继续与 '+names[r.lead]+' 对话…'}" ${r.next?'disabled':''}></textarea>
  <div class="sendrow">${r.kind==='chat'&&!r.next?`<button class="plain" data-act="assign" data-id="${r.id}">${icon('nodes',16)}转为协作任务</button>`:''}
  <small>Ctrl + Enter</small><button class="primary" data-act="submit" ${r.next?'disabled':''}>发送${icon('up',16)}</button></div></div></div>`
}
function detail(r){
  $('#details').innerHTML=`<div class="row"><span class="muted small">${r.demo?'演示 · ':''}接力 #${shortId(r)}</span><button class="plain" data-act="close">${icon('close')}</button></div><h2>${esc(r.title)}</h2>
  <div class="row"><span class="inline">${avatar(r.lead)}${names[r.lead]} · 主 Agent</span>${pill(r.status)}</div>
  <p class="brief">${esc(r.goal)}</p>${r.steps.map(s=>`<div class="step"><div class="row"><span class="inline">${avatar(s.agent)}<b>${names[s.agent]}</b></span>${pill(s.status)}</div><p>${esc(s.brief)}</p>${s.result?`<details><summary>查看交付</summary><p>${esc(s.result)}</p></details>`:''}${s.note?`<p class="verdict">验收 · ${esc(s.note)}</p>`:''}</div>`).join('')}
  ${r.demo?'':`<h4>原生会话</h4>${agents.map(a=>`<div class="session"><span>${names[a]}</span>${r.sessions[a]?`<button class="plain" data-act="copy" data-value="${esc(r.sessions[a])}">${esc(r.sessions[a].slice(0,12))}… ${icon('copy',14)}</button>`:'<small>待创建</small>'}</div>`).join('')}`}
  ${r.error||r.syncError?`<div class="warning">${esc(r.error||r.syncError)}</div>`:''}
  <div class="bottom">${controls(r)}<a class="button primary" data-act="close" href="#${r.id}">打开会话 ${icon('arrow',16)}</a></div>`
}
function render(){
  const id=route(),r=room(id)
  const active=document.activeElement===$('#input')
  const caret=$('#input')?.selectionStart,old=$('.log')
  const y=old && old.scrollHeight-old.clientHeight-old.scrollTop>64?old.scrollTop:null
  const scroll=$('#page').scrollTop
  shell()
  $('#page').innerHTML=id==='board'?board():id==='clients'?clients():r?conversation(r):start()
  if($('#input')){
    $('#input').value=drafts.get(draftKey(id))||''
    if(active){$('#input').focus();$('#input').setSelectionRange(caret,caret)}
  }
  if($('.log'))$('.log').scrollTop=y??$('.log').scrollHeight
  $('#page').scrollTop=scroll
  if($('#details').open&&room(detailsId))detail(room(detailsId))
}
let requestNumber=0
async function refresh(force=false){
  const n=++requestNumber
  const incoming=await request('state?v='+(force?'':state.v||''))
  if(n===requestNumber&&incoming.rooms){state=incoming;agents=incoming.team||Object.keys(incoming.health);if(!agents.includes(lead))lead=agents[0];render()}
}
async function handle(act,btn){
  const id=btn.dataset.id||route(),value=btn.dataset.value
  if(act==='menu'){document.body.classList.toggle('expanded');return}
  if(act==='close'){$('#details').close();return}
  if(act==='new'){kind='task';if(route()==='new'){drafts.delete(draftKey('new'));render()}return}
  if(act==='mode'){demo=!demo;sessionStorage.setItem('relay.demo',String(demo));lead='codex';location.hash='new';render();return}
  if(act==='lead'){lead=value;render();return}
  if(act==='kind'){kind=value;render();return}
  if(act==='copy'){await navigator.clipboard.writeText(value);notify('已复制');return}
  if(act==='detail'){detailsId=id;detail(room(id));$('#details').showModal();return}
  if(busy)return
  busy=true
  btn.disabled=true
  try {
    if(act==='smoke'&&!demo){
      const result=await request('create',{lead:'codex',kind:'task',goal:'双端自检。执行者计算 17 加 25 并交付算式和结果，主 Agent 核对算式后验收。双方均不要调用工具、读取或修改文件。',demo:false})
      location.hash=result.id
    }
    if(act==='check'){await request('check',{});notify('已重新检查客户端')}
    if(act==='sync'){await request('sync',{id});notify('已检查原生会话')}
    if(['retry','stop'].includes(act))await request('action',{action:act,id})
    if(act==='submit'||act==='assign'){
      const text=$('#input').value.trim()
      if(!text&&act==='submit'){notify('请先输入内容');$('#input').focus();return}
      const current=room(id)
      if(act==='assign'&&!confirm('将以'+(text?'输入框内容':'最初的消息')+'为目标，转给执行者进行协作。继续吗？'))return
      const result=current?await request('action',{action:act==='assign'?act:'send',id,text}):await request('create',{goal:text,lead,kind,demo})
      drafts.delete(draftKey(id))
      location.hash=result.id
    }
    await refresh(true)
  }finally{busy=false;if(btn.isConnected)btn.disabled=false}
}
document.addEventListener('click',e=>{
  const btn=e.target.closest('[data-act]')
  if(e.target.closest('a'))document.body.classList.remove('expanded')
  if(btn)handle(btn.dataset.act,btn).catch(e=>notify(e.message))
})
document.addEventListener('input',e=>{if(e.target.id==='input')drafts.set(draftKey(route()),e.target.value)})
document.addEventListener('keydown',e=>{
  if(e.key==='Enter'&&!e.isComposing&&(e.ctrlKey||e.metaKey)&&e.target.id==='input')$('[data-act=submit]')?.click()
})
window.addEventListener('hashchange',()=>{$('#details').close();render();$('#page').scrollTop=0;if($('.log'))$('.log').scrollTop=$('.log').scrollHeight})
try{await refresh(true)
  const linked=state.rooms.find(r=>r.id===route());if(linked){demo=linked.demo;render()}
}catch(e){notify(e.message)}
setInterval(()=>refresh().catch(()=>notify('无法连接本地服务，请检查启动窗口并刷新页面。')),1600)
