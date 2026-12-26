import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { binaries, cleanEnv, dataDir } from './settings.mjs'

// Check the CLI's native Windows sandbox separately from the App Server
// response. Only a disposable workspace is used. Never retry outside Codex.
export function probeWindowsWrite(options,run=spawnSync,base=dataDir){
  let cwd
  try{
    mkdirSync(base,{recursive:true})
    cwd=mkdtempSync(join(base,'write-check-'))
    try{
      const powershell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
      const args=options.config?.['features.prefer_mxc']?['-c','features.prefer_mxc=true']:[]
      const child=run(binaries.codex,[...args,'sandbox','--include-managed-config','--permission-profile',':workspace',
        '--',powershell,'-NoProfile','-NonInteractive','-Command',
        "$ErrorActionPreference='Stop'; Set-Content -LiteralPath .\\probe.txt -Value 'TEAMCP_OK' -Encoding ascii -NoNewline"
      ],{cwd,env:cleanEnv(),windowsHide:true,timeout:30000,stdio:'ignore'})
      return child.status===0&&readFileSync(join(cwd,'probe.txt'),'ascii')==='TEAMCP_OK'
    }finally{
      const file=join(cwd,'probe.txt')
      if(existsSync(file))unlinkSync(file)
      rmdirSync(cwd)
    }
  }catch{return false}
}
