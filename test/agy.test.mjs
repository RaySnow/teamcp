import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync,readFileSync,readdirSync,rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { saveVerified } from '../lib/agy-install.mjs'
import { parseAgyModels,readAgyModels } from '../lib/agy-models.mjs'

test('Antigravity CLI 按真实制表符分隔格式解析，保留不同强度的独立 ID',()=>{
  const result=parseAgyModels([
    'Fetching available models...', 'first-high\tFirst (High)', 'first-low\tFirst (Low)',
    'first-high\tDuplicate', '\u001b[33msecond\u001b[0m\tSecond', 'bad id\tInvalid',
    '--bad\tInvalid', 'unknown\t', 'a\tb\tc'
  ].join('\r\n'))
  assert.deepEqual(result.models,[
    {id:'first-high',name:'First (High)'},{id:'first-low',name:'First (Low)'},{id:'second',name:'Second'}
  ])
  assert.throws(()=>parseAgyModels('Login required'),/可用模型/)
})

test('仅执行 agy models，缺少 CLI、超时和登录失败均有提示，避免泄漏诊断内容',async()=>{
  assert.equal((await readAgyModels(undefined)).setup,'install')
  let call
  const data=await readAgyModels('agy',async(...args)=>{
    call=args
    return {stdout:'alpha\tAlpha',stderr:'private fixture'}
  })
  assert.deepEqual(call.slice(0,2),['agy',['models']])
  assert.equal(call[2].windowsHide,true)
  assert.deepEqual(data,{models:[{id:'alpha',name:'Alpha'}]})
  await assert.rejects(readAgyModels('agy',async()=>{throw Error('private fixture')}),error=>
    /同一账号/.test(error.message)&&!error.message.includes('private fixture'))
  await assert.rejects(readAgyModels('agy',async()=>{throw {killed:true}}),/超时/)
})

test('CLI 下载校验失败不留可执行文件，校验通过才可用，已有文件不覆盖',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'teamcp-agy-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path=join(dir,'cli.fixture')
  const hash=createHash('sha512').update('verified').digest('hex')
  await assert.rejects(saveVerified([Buffer.from('partial')],path,hash),/校验/)
  assert.deepEqual(readdirSync(dir),[])
  await saveVerified([Buffer.from('veri'),Buffer.from('fied')],path,hash)
  await assert.rejects(saveVerified([Buffer.from('verified')],path,hash),{code:'EEXIST'})
  assert.equal(readFileSync(path,'utf8'),'verified')
  assert.deepEqual(readdirSync(dir),['cli.fixture'])
})
