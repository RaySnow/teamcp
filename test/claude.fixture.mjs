// Optional smoke test: real Claude Code CLI, local canned Messages stream, isolated config and project.
// No cloud model is called, no real account is used. Run with node --test test/claude.fixture.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { binaries, toolsDir } from '../lib/settings.mjs'
import { clients,logPath } from '../lib/clients.mjs'

test('官方 Claude Code 本地接口、命名持久化和原会话续聊',{skip:!binaries.claude,timeout:60000},async t=>{
  mkdirSync(toolsDir,{recursive:true})
  const base=mkdtempSync(join(toolsDir,'fixture-'))
  const folder=join(base,'workspace')
  mkdirSync(folder)
  const api=createServer(async(req,res)=>{
    req.resume()
    if(!req.url.startsWith('/v1/messages')){res.writeHead(404);res.end('{}');return}
    res.writeHead(200,{'Content-Type':'text/event-stream'})
    const send=(type,body)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,...body})+'\n\n')
    send('message_start',{message:{type:'message',id:'msg_'+Date.now(),role:'assistant',content:[],model:'claude-sonnet-4-6',stop_reason:null,stop_sequence:null,usage:{input_tokens:10,output_tokens:1}}})
    send('content_block_start',{index:0,content_block:{type:'text',text:''}})
    send('content_block_delta',{index:0,delta:{type:'text_delta',text:'已收到测试'}})
    send('content_block_stop',{index:0})
    send('message_delta',{delta:{stop_reason:'end_turn',stop_sequence:null},usage:{output_tokens:5}})
    send('message_stop',{})
    res.end()
  })
  api.listen(0,'127.0.0.1')
  await once(api,'listening')
  t.after(()=>{api.close();api.closeAllConnections()})
  for(const key of Object.keys(process.env))if(/^(ANTHROPIC|CLAUDE|AWS|GOOGLE|AZURE|MCP|HTTPS?_PROXY|ALL_PROXY)/i.test(key))delete process.env[key]
  Object.assign(process.env,{CLAUDE_CONFIG_DIR:join(base,'config'),ANTHROPIC_BASE_URL:'http://127.0.0.1:'+api.address().port,
    ANTHROPIC_API_KEY:'local-fixture-only',CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC:'1',NO_PROXY:'127.0.0.1',HOME:base,USERPROFILE:base})
  const cli=clients(folder)
  let session
  for(const n of [1,2]){
    const marker='【接力 测试'+n+'】'
    const result=await cli.run({agent:'claude',session,title:'接力测试会话',mode:'chat',marker,prompt:marker+' 请回复确认',signal:AbortSignal.timeout(26000),
      onSession:id=>{if(session)assert.equal(id,session);session=id}})
    assert.equal(result,'已收到测试')
    const log=await cli.history('claude',session)
    assert.equal(log.filter(x=>x.role==='user').length,n)
    const data=readFileSync(logPath('claude',session),'utf8')
    assert.ok(data.includes('接力测试会话'))
    const first=data.trim().split('\n').map(JSON.parse).find(m=>m.type==='user')
    assert.equal(first.entrypoint,'local-agent')
  }
})
