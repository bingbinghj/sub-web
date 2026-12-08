import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

// Workers 已使用原生 SPA 回退；禁止发布旧的 Netlify 通配重写文件。
// Cloudflare 会对 HTML 地址进行规范化，该重写会在部署阶段被判为循环。
const redirectsPath = resolve('dist/_redirects')
if (existsSync(redirectsPath)) {
  process.stderr.write('Cloudflare assets must not contain _redirects. Keep Netlify rules in netlify.toml.\n')
  process.exitCode = 1
}
