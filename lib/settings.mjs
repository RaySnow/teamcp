import { homedir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join, resolve, isAbsolute, delimiter } from 'node:path'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'

export const root = dirname(dirname(fileURLToPath(import.meta.url)))
export const version = readJSON(join(root,'package.json')).version
export const home = homedir()
export const dataDir = join(root, '.relay')
export const toolsDir = join(root, '.tools')
export const sideDir = join(home, '.gemini', 'config', 'sidecars', 'relay-desk')
export const bridge = join(dataDir, 'bridge')
export const labels = { codex: 'Codex', claude: 'Claude Code', antigravity: 'Antigravity' }
export const agents = Object.keys(labels)
export const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i
export const workspaceFor = arg => resolve(arg || process.env.RELAY_WORKSPACE || join(root,'work'))
export const workspaceUri = dir => pathToFileURL(dir).href
export function readJSON(file, fallback) {
  try { return JSON.parse(readFileSync(file,'utf8')) }
  catch (e) { if(e.code === 'ENOENT') return fallback; throw e }
}
export function save(file, value) {
  const tmp = file + '.' + randomUUID() + '.tmp'
  writeFileSync(tmp, JSON.stringify(value), {mode:0o600,flag:'wx',flush:true})
  renameSync(tmp,file)
}
const win = process.platform === 'win32'
function executable(name, candidates) {
  const paths = (process.env.PATH || '').split(delimiter).filter(isAbsolute)
  const file = name + (win ? '.exe' : '')
  return [...candidates,...paths.map(d=>join(d,file))].find(p=>p && isAbsolute(p) && existsSync(p))
}
const local = join(home,'AppData','Local')
const npm = join(process.env.APPDATA || join(home,'AppData','Roaming'),'npm','node_modules')
const arch=process.arch==='arm64'?'arm64':'x64'
function codexPaths(base){
  const suffix=join('@openai','codex-win32-'+arch,'vendor',(arch==='arm64'?'aarch64':'x86_64')+'-pc-windows-msvc')
  // npm can hoist the optional native package or leave it under @openai/codex.
  return [base,join(base,'@openai','codex','node_modules')].flatMap(dir=>
    ['bin','codex'].map(bin=>join(dir,suffix,bin,'codex.exe')))
}
const bundled=join(toolsDir,'codex-cli','node_modules')
export const localAgy=join(toolsDir,'antigravity-cli','agy.exe')
export function agyExecutable(){
  return executable('agy',[
    process.env.TEAMCP_AGY_EXE,join(process.env.LOCALAPPDATA||local,'agy','bin','agy.exe'),
    join(local,'agy','bin','agy.exe'),localAgy,
  ])
}
export const binaries = {
  codex: executable('codex', [
    process.env.TEAMCP_CODEX_EXE,
    process.env.RELAY_CODEX_EXE,
    ...codexPaths(npm),
    ...codexPaths(bundled),
  ]),
  claude: executable('claude', [
    process.env.RELAY_CLAUDE_EXE, join(home,'.local','bin','claude.exe'),
    join(toolsDir,'node_modules','@anthropic-ai','claude-code-win32-x64','claude.exe'),
  ]),
  antigravity: join(local,'Programs','antigravity','resources','bin','language_server.exe')
}
export function cleanEnv() {
  const env = {...process.env}
  for (const name of Object.keys(env)) {
    if (/^(CODEX_THREAD_ID|CODEX_INTERNAL_.*|CLAUDECODE|CLAUDE_CODE_SKIP_PROMPT_HISTORY|RELAY_.*|TEAMCP_.*|ANTIGRAVITY_LS_.*|NODE_OPTIONS)$/i.test(name)) delete env[name]
  }
  return env
}
