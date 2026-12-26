import { createHash, randomUUID } from 'node:crypto'
import { constants, copyFile, open, link, mkdir, unlink } from 'node:fs/promises'
import { dirname } from 'node:path'
import { agyExecutable, localAgy } from './settings.mjs'

// Antigravity CLI 1.6.4. Pinned URL and SHA-512 from Google's Windows manifests.
// Only installed on explicit request. No installer shell, global PATH changes or upgrades.
const base='https://storage.googleapis.com/antigravity-public/antigravity-cli/1.6.4-4620199824064512/'
const releases={
  x64:{url:base+'windows-x64/cli_windows_x64.exe',
    hash:'23a63ac81eac53b55b62f41638b684a38c80a961a875999e71a14279e6e338582264a270c1fa09871006522839c3af8dd1e22a980f14e6e6728c90fced14bb2c'},
  arm64:{url:base+'windows-arm/cli_windows_arm64.exe',
    hash:'341f64047dc01d631ff023af9f739989812cd476f9d5137e1e986a286154308f57fdf298b05fe659db6fb5d92cc0cde8ef722db683bce0fc1a2c5f8f05a6ab2d'}
}

export async function saveVerified(stream,path,expected){
  const tmp=path+'.'+randomUUID()+'.tmp'
  const file=await open(tmp,'wx',0o600)
  try{
    const hash=createHash('sha512')
    let bytes=0
    try{
      for await(const chunk of stream){
        bytes+=chunk.byteLength
        if(bytes>450*1024*1024)throw Error('超过文件大小限制')
        hash.update(chunk)
        await file.writeFile(chunk)
      }
    }finally{await file.close()}
    if(hash.digest('hex')!==expected)throw Error('SHA-512 校验失败')
    // Atomic, no replacement if a second instance installed it in the meantime.
    try{await link(tmp,path)}catch(e){
      if(!['EPERM','ENOTSUP','ENOSYS'].includes(e.code))throw e
      await copyFile(tmp,path,constants.COPYFILE_EXCL)
    }
  }finally{await unlink(tmp)}
}
let pending
export function installAgy(){
  if(agyExecutable())return {installed:true}
  if(process.platform!=='win32'||!releases[process.arch])throw Error('请在本机安装 Antigravity CLI。')
  if(!pending)pending=download(releases[process.arch]).finally(()=>{pending=null})
  return pending
}
async function download({url,hash}){
  try{
    const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(900000)})
    if(!response.ok||!response.body)throw Error()
    await mkdir(dirname(localAgy),{recursive:true})
    await saveVerified(response.body,localAgy,hash)
    return {installed:true}
  }catch{
    throw Error('Antigravity CLI 下载、校验或写入失败。请检查网络和目录权限，或自行安装官方 CLI 后刷新。')
  }
}
