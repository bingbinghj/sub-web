import { spawnSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const upstreamUrl = 'https://github.com/CareyWang/sub-web.git'
const candidateRef = 'refs/upstream-sync/candidate'
const upstreamRef = 'refs/upstream-sync/upstream'
const baseRef = 'refs/upstream-sync/base'
const shaPattern = /^[a-f0-9]{40}$/
const protectedPaths = [
  '.github/workflows',
  'scripts/check-cloudflare-assets.mjs',
  'scripts/sync-upstream.mjs',
  'tests/subscription-workflows.test.mjs',
  'tests/sync-upstream.test.mjs',
  'e2e/fork-defaults.spec.js',
  'playwright.config.js',
  'wrangler.jsonc',
  'netlify.toml',
  'public/_redirects'
]

function git(repo, args, allowFailure = false) {
  const result = spawnSync('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
    cwd: repo,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }
  })
  if (result.error) throw result.error
  if (result.status !== 0 && !allowFailure) {
    throw new Error(`git ${args[0]} failed: ${result.stderr || result.stdout}`)
  }
  return result
}

function output(values) {
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(values).map(([key, value]) => `${key}=${value ?? ''}\n`).join(''))
  }
}

// Parse this data-only ES module without evaluating candidate JavaScript in a
// job that prepares or publishes commits. Expressions require a manual merge.
export function parseRemoteConfigs(source) {
  const prefix = /^\s*(?:(?:\/\/[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)\s*)*export\s+const\s+REMOTE_CONFIGS\s*=\s*/
  const match = source.match(prefix)
  if (!match) throw new Error('REMOTE_CONFIGS must remain a data-only exported array')
  const text = source.slice(match[0].length)
  let cursor = 0
  function space() {
    for (;;) {
      while (/\s/.test(text[cursor] || '') && cursor < text.length) cursor++
      if (text.startsWith('//', cursor)) {
        cursor = text.indexOf('\n', cursor)
        if (cursor < 0) cursor = text.length
      } else if (text.startsWith('/*', cursor)) {
        const end = text.indexOf('*/', cursor + 2)
        if (end < 0) throw new Error('Unterminated configuration comment')
        cursor = end + 2
      } else break
    }
  }
  function string() {
    const quote = text[cursor++]
    let value = ''
    while (cursor < text.length) {
      const char = text[cursor++]
      if (char === quote) return value
      if (char !== '\\') { value += char; continue }
      const escaped = text[cursor++]
      const escapes = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', '0': '\0' }
      if (escaped === 'u' || escaped === 'x') {
        const count = escaped === 'u' ? 4 : 2
        const hex = text.slice(cursor, cursor + count)
        if (!new RegExp(`^[a-fA-F0-9]{${count}}$`).test(hex)) throw new Error('Invalid configuration escape')
        value += String.fromCharCode(parseInt(hex, 16))
        cursor += count
      } else value += escapes[escaped] ?? escaped
    }
    throw new Error('Unterminated configuration string')
  }
  function value() {
    space()
    if (text[cursor] === '"' || text[cursor] === "'") return string()
    const open = text[cursor++]
    if (open !== '[' && open !== '{') throw new Error('Configuration contains a non-data expression')
    const close = open === '[' ? ']' : '}'
    const result = open === '[' ? [] : Object.create(null)
    space()
    while (text[cursor] !== close) {
      if (open === '[') result.push(value())
      else {
        space()
        let key
        if (text[cursor] === '"' || text[cursor] === "'") key = string()
        else {
          const identifier = text.slice(cursor).match(/^[A-Za-z_$][\w$]*/)
          if (!identifier) throw new Error('Invalid configuration property')
          key = identifier[0]
          cursor += key.length
        }
        space()
        if (text[cursor++] !== ':') throw new Error('Invalid configuration property value')
        if (Object.hasOwn(result, key)) throw new Error('Duplicate configuration property')
        result[key] = value()
      }
      space()
      if (text[cursor] === close) break
      if (text[cursor++] !== ',') throw new Error('Invalid configuration separator')
      space()
    }
    cursor++
    return result
  }
  const result = value()
  space()
  if (text[cursor] === ';') cursor++
  space()
  if (cursor !== text.length || !Array.isArray(result)) throw new Error('Configuration contains executable code')
  return result
}

export function assertRemoteConfigsPreserved(previous, candidate) {
  for (const group of previous) {
    if (typeof group.label !== 'string' || !Array.isArray(group.options)) throw new Error('Invalid original remote configuration group')
    const matches = candidate.filter(item => item.label === group.label && Array.isArray(item.options))
    if (!matches.some(next => group.options.every(option => next.options.some(item => item.label === option.label && item.value === option.value)))) {
      throw new Error(`Fork remote configuration group or option was removed: ${group.label}`)
    }
  }
}

export function assertCandidatePreservesFork(repo, base, candidate) {
  if (!shaPattern.test(base) || !shaPattern.test(candidate)) throw new Error('Invalid commit identifier')
  const protectedChanges = git(repo, ['diff', '--name-only', base, candidate, '--', ...protectedPaths]).stdout.trim()
  if (protectedChanges) throw new Error(`Protected workflow, deployment, or contract changed:\n${protectedChanges}`)
  // 保留 Cloudflare 直接构建所需的包管理器版本，避免上游合并后再次用 Yarn 4 迁移锁文件。
  const previousPackage = JSON.parse(git(repo, ['show', `${base}:package.json`]).stdout)
  const nextPackage = JSON.parse(git(repo, ['show', `${candidate}:package.json`]).stdout)
  if (previousPackage.packageManager && nextPackage.packageManager !== previousPackage.packageManager) {
    throw new Error('Fork package manager version changed or disappeared')
  }
  // 构建结束后检查 Cloudflare 产物，防止上游更新绕过部署兼容性检查。
  if (previousPackage.scripts?.postbuild && nextPackage.scripts?.postbuild !== previousPackage.scripts.postbuild) {
    throw new Error('Fork postbuild asset check changed or disappeared')
  }
  const rules = git(repo, ['ls-tree', '-r', '--name-only', base, '--', 'public/config/']).stdout.trim().split('\n').filter(Boolean)
  if (rules.length) {
    const changedRules = git(repo, ['diff', '--name-only', base, candidate, '--', ...rules]).stdout.trim()
    if (changedRules) throw new Error(`Fork local rule files changed or disappeared:\n${changedRules}`)
  }
  const configPath = 'src/config/remote-configs.js'
  const previous = parseRemoteConfigs(git(repo, ['show', `${base}:${configPath}`]).stdout)
  const next = parseRemoteConfigs(git(repo, ['show', `${candidate}:${configPath}`]).stdout)
  assertRemoteConfigsPreserved(previous, next)
}

function saveResult(artifacts, result) {
  writeFileSync(join(artifacts, 'manifest.json'), JSON.stringify(result, null, 2) + '\n')
  output({ status: result.status, base_sha: result.base, candidate_sha: result.candidate, upstream_sha: result.upstream })
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `Upstream synchronization: **${result.status}**\n\nFork: \`${result.base}\`\n\nUpstream: \`${result.upstream}\`\n\n${result.reason || 'The candidate must pass validation before master is updated.'}\n`)
  }
  return result
}

export function prepareSync({ repo, worktree, artifacts, upstream = upstreamUrl }) {
  repo = resolve(repo)
  worktree = resolve(worktree)
  artifacts = resolve(artifacts)
  mkdirSync(artifacts, { recursive: true })
  const base = git(repo, ['rev-parse', 'HEAD']).stdout.trim()
  if (git(repo, ['status', '--porcelain']).stdout.trim()) throw new Error('Preparation requires a clean fork checkout')
  git(repo, ['fetch', '--no-tags', upstream, `refs/heads/master:${upstreamRef}`])
  const upstreamSha = git(repo, ['rev-parse', upstreamRef]).stdout.trim()
  const result = { version: 1, status: 'noop', base, upstream: upstreamSha, candidate: null }
  if (git(repo, ['merge-base', '--is-ancestor', upstreamSha, base], true).status === 0) return saveResult(artifacts, result)
  git(repo, ['update-ref', baseRef, base])
  git(repo, ['worktree', 'add', '--detach', worktree, base])
  const merge = git(worktree, ['-c', 'user.name=github-actions[bot]', '-c', 'user.email=41898282+github-actions[bot]@users.noreply.github.com', 'merge', '--no-ff', '--no-edit', '-m', `Merge CareyWang/sub-web ${upstreamSha.slice(0, 12)}`, upstreamSha], true)
  writeFileSync(join(artifacts, 'merge.log'), merge.stdout + merge.stderr)
  writeFileSync(join(artifacts, 'changes.patch'), git(worktree, ['diff', '--binary', base]).stdout)
  if (merge.status !== 0) {
    result.status = 'conflict'
    result.reason = 'The three-way merge failed; master was not changed. Download the review artifact to resolve it.'
    writeFileSync(join(artifacts, 'conflicts.txt'), git(worktree, ['diff', '--name-only', '--diff-filter=U']).stdout)
    git(repo, ['bundle', 'create', join(artifacts, 'review.bundle'), baseRef, upstreamRef])
    return saveResult(artifacts, result)
  }
  result.candidate = git(worktree, ['rev-parse', 'HEAD']).stdout.trim()
  git(repo, ['update-ref', candidateRef, result.candidate])
  git(repo, ['bundle', 'create', join(artifacts, 'candidate.bundle'), candidateRef, baseRef, upstreamRef])
  result.status = 'ready'
  try { assertCandidatePreservesFork(repo, base, result.candidate) }
  catch (error) { result.status = 'blocked'; result.reason = error.message }
  return saveResult(artifacts, result)
}

function loadCandidate(repo, artifacts) {
  const result = JSON.parse(readFileSync(join(artifacts, 'manifest.json'), 'utf8'))
  if (result.version !== 1 || result.status !== 'ready' || ![result.base, result.upstream, result.candidate].every(sha => shaPattern.test(sha))) {
    throw new Error('Invalid ready-candidate manifest')
  }
  if (git(repo, ['rev-parse', 'HEAD']).stdout.trim() !== result.base) throw new Error('The trusted checkout does not match the original fork parent')
  git(repo, ['bundle', 'verify', join(artifacts, 'candidate.bundle')])
  git(repo, ['fetch', join(artifacts, 'candidate.bundle'), `${candidateRef}:${candidateRef}`])
  if (git(repo, ['rev-parse', candidateRef]).stdout.trim() !== result.candidate) throw new Error('Candidate bundle commit mismatch')
  const parents = git(repo, ['show', '-s', '--format=%P', result.candidate]).stdout.trim().split(' ')
  if (parents.length !== 2 || parents[0] !== result.base || parents[1] !== result.upstream) throw new Error('Candidate must be a merge of the exact fork and upstream parents')
  assertCandidatePreservesFork(repo, result.base, result.candidate)
  return result
}

export function validateSync({ repo, artifacts, worktree }) {
  const result = loadCandidate(resolve(repo), resolve(artifacts))
  git(repo, ['worktree', 'add', '--detach', resolve(worktree), result.candidate])
  // These files come from the trusted pre-merge parent, never the candidate.
  for (const path of ['tests/subscription-workflows.test.mjs', 'tests/sync-upstream.test.mjs', 'e2e/fork-defaults.spec.js', 'playwright.config.js']) {
    const trusted = git(repo, ['show', `${result.base}:${path}`]).stdout
    mkdirSync(dirname(join(worktree, path)), { recursive: true })
    writeFileSync(join(worktree, path), trusted)
  }
  return result
}

export function publishSync({ repo, artifacts, remote = 'origin' }) {
  const result = loadCandidate(resolve(repo), resolve(artifacts))
  const current = git(repo, ['ls-remote', remote, 'refs/heads/master']).stdout.split(/\s/)[0]
  if (current !== result.base) throw new Error('master changed during validation; rerun synchronization against the new parent')
  // No candidate code is executed in this job. Normal push rejects concurrent,
  // diverging changes, and no force option or "theirs" merge strategy is used.
  git(repo, ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential', 'push', remote, `${result.candidate}:refs/heads/master`])
  output({ updated: 'true', candidate_sha: result.candidate })
  return result
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [command, ...args] = process.argv.slice(2)
    const options = { repo: process.cwd() }
    for (let index = 0; index < args.length; index += 2) {
      if (!args[index].startsWith('--') || args[index + 1] === undefined) throw new Error('Arguments must be --name value pairs')
      options[args[index].slice(2)] = args[index + 1]
    }
    if (!options.artifacts || (command !== 'publish' && !options.worktree)) throw new Error('Supply --artifacts and --worktree paths')
    if (command === 'prepare') prepareSync(options)
    else if (command === 'validate') validateSync(options)
    else if (command === 'publish') publishSync(options)
    else throw new Error('Command must be prepare, validate, or publish')
  } catch (error) {
    process.stderr.write(`${error.message}\n`)
    process.exitCode = 1
  }
}
