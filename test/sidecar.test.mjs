import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, writeFileSync, readFileSync, existsSync, unlinkSync, rmdirSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import { randomUUID } from 'node:crypto'
import { root, save } from '../lib/settings.mjs'

test('桌面桥接收发、参数隔离、原会话续聊与越界保护',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'relay-test-'))
  const id=randomUUID()
  const mock=join(dir,'agentapi')
  const captured=join(dir,'arguments.json')
  writeFileSync(mock,[
    "require('node:fs').writeFileSync('arguments.json', JSON.stringify(process.argv.slice(2)))",
    "console.log(JSON.stringify({conversation_id:'"+id+"'}))"
  ].join('\n'))
  const side=spawn(process.execPath,[join(root,'sidecar.mjs'),dir,dir],{
    cwd:dir,windowsHide:true,env:{SystemRoot:process.env.SystemRoot,ANTIGRAVITY_LS_ADDRESS:'test-only',
      ANTIGRAVITY_AGENTAPI_EXE:process.execPath,ANTIGRAVITY_EXECUTABLE_DATA_DIR:dir}})
  const files=[mock,captured,join(dir,'ready.json'),join(dir,'relay-owned',id)]
  t.after(async()=>{
    if(side.exitCode===null){const exit=once(side,'exit');side.kill();await exit}
    for(const f of files)if(existsSync(f))unlinkSync(f)
    rmdirSync(join(dir,'relay-owned'))
    rmdirSync(dir)
  })
  async function read(f){
    for(let i=0;i<120;i++){
      if(existsSync(f))return JSON.parse(readFileSync(f,'utf8'))
      await wait(50)
    }
    assert.fail('未收到测试桥接应答')
  }
  const title='接力 · 测试 "B"'
  const prompt='【接力 test】 包含 & | " 双引号与换行\n第二行'
  async function send(session,model){
    const file=join(dir,randomUUID())
    save(file+'.job',{workspace:dir,expires:Date.now()+60000,title,prompt,session,model})
    files.push(file+'.result')
    return read(file+'.result')
  }
  assert.equal((await read(join(dir,'ready.json'))).workspace,dir)
  assert.equal((await read(join(dir,'ready.json'))).supportsModel,true)
  assert.equal((await send(undefined,'pro')).session,id)
  assert.deepEqual(await read(captured),['new-conversation','--title='+title,'--model=pro',prompt])
  assert.equal((await send(id)).session,id)
  assert.deepEqual(await read(captured),['send-message','--as-user',id,prompt])
  assert.equal((await send(id,'flash_lite')).session,id)
  assert.deepEqual(await read(captured),['send-message','--as-user','--model=flash_lite',id,prompt])
  assert.equal((await send(id,'gemini-4-neon-xhigh')).session,id)
  assert.deepEqual(await read(captured),['send-message','--as-user','--model=gemini-4-neon-xhigh',id,prompt])
  assert.match((await send(id,'--profile=test')).error,/模型/)
  assert.match((await send(randomUUID())).error,/拒绝/)
})
