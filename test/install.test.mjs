import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { root, readJSON, version } from '../lib/settings.mjs'
import { probeWindowsWrite } from '../lib/windows-check.mjs'

function sandbox(t){
  const base=mkdtempSync(join(tmpdir(),'teamcp-安装 测试-'))
  t.after(()=>rmSync(base,{recursive:true,force:true}))
  const cwd=join(base,'TeaMCP 测试'),home=join(base,'模拟 用户')
  const config=join(home,'.gemini','config','mcp_config.json')
  const route=join(cwd,'.relay','route.json')
  mkdirSync(join(home,'.gemini','config'),{recursive:true})
  mkdirSync(join(cwd,'lib'),{recursive:true})
  const lib=readdirSync(join(root,'lib')).filter(name=>name.endsWith('.mjs'))
  for(const file of [...lib.map(name=>join('lib',name)),'package.json','mcp.mjs','install.mjs','install.cmd','check.mjs'])
    copyFileSync(join(root,file),join(cwd,file))
  const env={...process.env,USERPROFILE:home,HOME:home,CODEX_HOME:join(home,'.codex'),
    APPDATA:join(home,'Roaming'),TEAMCP_CODEX_EXE:process.execPath,RELAY_CODEX_EXE:'',NODE_OPTIONS:'',TEAMCP_NO_OPEN:'1'}
  const run=(args,exe=process.execPath,vars=env)=>spawnSync(exe,args,{cwd,env:vars,windowsHide:true,timeout:15000,encoding:'utf8'})
  assert.equal(run(['-e',"process.stdout.write(require('node:os').homedir())"]).stdout,home)
  return {cwd,config,route,env,run,install:()=>run(['install.mjs'])}
}

test('Windows 自检核对文件内容，失败时只清理测试文件，不脱离沙箱重试',{skip:process.platform!=='win32'},t=>{
  const {cwd}=sandbox(t)
  const base=join(cwd,'检查 目录')
  for(const trial of ['ok','denied','empty','wrong','timeout']){
    const calls=[]
    const config=trial==='ok'?{'features.prefer_mxc':true}:undefined
    const result=probeWindowsWrite({config},(exe,args,{cwd,timeout})=>{
      calls.push({args,cwd,timeout})
      if(trial==='timeout')throw Error('timeout')
      if(trial!=='empty')writeFileSync(join(cwd,'probe.txt'),trial==='wrong'?'other':'TEAMCP_OK')
      return {status:trial==='denied'?1:0}
    },base)
    assert.equal(result,trial==='ok')
    assert.equal(calls.length,1)
    const call=calls[0]
    assert.equal(call.cwd.startsWith(join(base,'write-check-')),true)
    assert.equal(call.timeout>0,true)
    assert.equal(call.args.includes('features.prefer_mxc=true'),!!config)
    assert.deepEqual(call.args.slice(call.args.indexOf('sandbox'),call.args.indexOf('--')+1),
      ['sandbox','--include-managed-config','--permission-profile',':workspace','--'])
    assert.match(call.args[call.args.indexOf('--')+1],/powershell\.exe$/i)
    assert.deepEqual(readdirSync(base),[])
  }
})

test('安装文档、下载链接和 ZIP 目录使用本次发布的版本',()=>{
  const read=name=>readFileSync(join(root,name),'utf8')
  const docs=read('INSTALL.md')
  for(const text of [docs,read('README.md')]){
    assert.ok(text.includes('/blob/v'+version+'/INSTALL.md'))
    assert.ok(text.includes('/tags/v'+version+'.zip'))
  }
  assert.ok(docs.includes('--branch v'+version+' '))
  assert.ok(docs.includes("'teamcp-"+version+"'"))
  assert.ok(read('安装说明.txt').includes('TeaMCP '+version))
})

test('新安装合并配置，重新运行时保留用户的模型、权限和项目设置',t=>{
  const {install,cwd,config,route}=sandbox(t)
  const original={mcpServers:{other:{command:'keep'}}}
  writeFileSync(config,JSON.stringify(original))
  const first=install()
  assert.equal(first.status,0,first.stderr)
  assert.match(first.stdout,/http:\/\/127\.0\.0\.1:47631\//)
  assert.match(first.stdout,/start\.cmd/)
  const saved=readJSON(config)
  assert.deepEqual(saved.mcpServers.other,original.mcpServers.other)
  assert.deepEqual(readJSON(config+'.before-teamcp'),original)
  assert.equal(saved.mcpServers.teamcp.cwd.toLowerCase(),cwd.toLowerCase())
  assert.equal(saved.mcpServers.teamcp.args[1],'antigravity')
  assert.deepEqual(readJSON(route),{worker:'codex',autoProject:true,defaults:{}})
  const edited={worker:'codex',autoProject:false,defaults:{codex:{effort:'high'}}}
  writeFileSync(route,JSON.stringify(edited))
  saved.mcpServers.teamcp.tools.history.eager=false
  writeFileSync(config,JSON.stringify(saved))
  const second=install()
  assert.equal(second.status,0,second.stderr)
  assert.match(second.stdout,/start\.cmd/)
  assert.deepEqual(readJSON(route),edited)
  assert.deepEqual(readJSON(config),saved)
  assert.deepEqual(readJSON(config+'.before-teamcp'),original)
})

test('Windows 首次注册和升级都打开设置，可见后同版本复装不再打开',{skip:process.platform!=='win32'},t=>{
  const {cwd,env,install,config}=sandbox(t)
  env.TEAMCP_NO_OPEN='0'
  const marker=join(cwd,'opened')
  writeFileSync(join(cwd,'server.mjs'),`
    import {appendFileSync} from 'node:fs'
    import {recordPanelSeen} from './lib/panel.mjs'
    appendFileSync('opened', process.argv.slice(2).join(','))
    recordPanelSeen()
    process.send('panel-opened')
  `)
  const first=install()
  assert.equal(first.status,0,first.stderr)
  assert.equal(first.stderr,'')
  assert.equal(readFileSync(marker,'utf8'),'--open')
  assert.equal(install().status,0)
  assert.equal(readFileSync(marker,'utf8'),'--open')
  const saved=readJSON(config)
  writeFileSync(join(cwd,'.relay','panel-seen.json'),JSON.stringify({version:'0.1.0',at:Date.now()}))
  const upgrade=install()
  assert.equal(upgrade.status,0,upgrade.stderr)
  assert.match(upgrade.stdout,/浏览器已显示/)
  assert.equal(readFileSync(marker,'utf8'),'--open--open')
  assert.deepEqual(readJSON(config),saved)
  assert.equal(install().status,0)
  assert.equal(readFileSync(marker,'utf8'),'--open--open')
})

test('Windows 启动浏览器进程却未显示页面时提示入口，不记为已显示',{skip:process.platform!=='win32'},t=>{
  const {cwd,env,install}=sandbox(t)
  writeFileSync(join(cwd,'server.mjs'),"process.send('panel-opened')")
  const silent=install()
  assert.equal(silent.status,0)
  assert.match(silent.stdout,/未启用浏览器启动/)
  env.TEAMCP_NO_OPEN='0'
  const next=install()
  assert.equal(next.status,0,next.stderr)
  assert.match(next.stdout,/未确认浏览器已显示设置页/)
  assert.match(next.stdout,/start\.cmd/)
  assert.equal(existsSync(join(cwd,'.relay','panel-seen.json')),false)
})

test('原配置损坏、同名冲突和手动停用都不覆盖，不输出配置片段',t=>{
  const {install,config,route}=sandbox(t)
  for(const raw of ['{"secret":"local-fixture", invalid}',JSON.stringify({mcpServers:{teamcp:{command:'other'}}})]){
    writeFileSync(config,raw)
    const result=install()
    assert.equal(result.status,1)
    assert.doesNotMatch(result.stderr,/local-fixture/)
    assert.equal(readFileSync(config,'utf8'),raw)
    assert.ok(!existsSync(route))
  }
  writeFileSync(config,'{}')
  assert.equal(install().status,0)
  const disabled=readJSON(config)
  disabled.mcpServers.teamcp.disabled=true
  writeFileSync(config,JSON.stringify(disabled))
  assert.equal(install().status,1)
  assert.deepEqual(readJSON(config),disabled)
})

test('Windows 无依赖模式缺少 CLI 时中止且不修改配置',{skip:process.platform!=='win32'},t=>{
  const {config,route,run,env}=sandbox(t)
  const vars={...env,TEAMCP_CODEX_EXE:''}
  for(const name of Object.keys(vars))if(name.toUpperCase()==='PATH')delete vars[name]
  vars.PATH=[join(process.execPath,'..'),join(process.env.SystemRoot,'System32')].join(';')
  const result=run(['/d','/c','install.cmd','--no-deps'],process.env.ComSpec,vars)
  assert.equal(result.status,1,result.stdout+result.stderr)
  assert.match(result.stdout,/Codex CLI missing/)
  assert.ok(!existsSync(config)&&!existsSync(route))
})
