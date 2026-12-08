import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { assertRemoteConfigsPreserved, parseRemoteConfigs, prepareSync, publishSync, validateSync } from '../scripts/sync-upstream.mjs'

// A fixture must not append outputs or summaries to its enclosing Actions job.
delete process.env.GITHUB_OUTPUT
delete process.env.GITHUB_STEP_SUMMARY

function git(repo, ...args) {
  return execFileSync('git', ['-c', 'user.name=Sync test', '-c', 'user.email=sync-test@example.invalid', ...args], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

function write(repo, path, content) {
  mkdirSync(dirname(join(repo, path)), { recursive: true })
  writeFileSync(join(repo, path), content)
}

const configs = [{ label: 'fork', options: [{ label: 'Full.ini', value: 'https://config.example/Full.ini' }] }]
const configModule = groups => `export const REMOTE_CONFIGS = ${JSON.stringify(groups, null, 2)}\n`

function fixture(t) {
  const prefix = join(tmpdir(), 'sub-web-sync-test-')
  const root = mkdtempSync(prefix)
  t.after(() => {
    assert.ok(root.startsWith(prefix))
    rmSync(root, { recursive: true, force: true })
  })
  const upstream = join(root, 'upstream')
  const repo = join(root, 'fork')
  mkdirSync(upstream)
  git(upstream, 'init', '-b', 'master')
  git(upstream, 'config', 'core.autocrlf', 'false')
  write(upstream, 'src/config/remote-configs.js', configModule(configs))
  write(upstream, 'public/config/local.ini', '[custom]\nvalue=preserved\n')
  write(upstream, 'package.json', JSON.stringify({ name: 'sync-fixture', version: '1.0.0', packageManager: 'yarn@1.22.22', scripts: { postbuild: 'node scripts/check-cloudflare-assets.mjs' } }) + '\n')
  for (const path of ['.github/workflows/build.yml', 'scripts/check-cloudflare-assets.mjs', 'scripts/sync-upstream.mjs', 'tests/subscription-workflows.test.mjs', 'tests/sync-upstream.test.mjs', 'e2e/fork-defaults.spec.js', 'playwright.config.js', 'wrangler.jsonc', 'netlify.toml']) {
    write(upstream, path, `trusted ${path}\n`)
  }
  write(upstream, 'shared.txt', 'original\n')
  git(upstream, 'add', '.')
  git(upstream, 'commit', '-m', 'common parent')
  git(root, 'clone', '--config=core.autocrlf=false', upstream, repo)
  write(repo, 'fork.txt', 'fork customization\n')
  git(repo, 'add', '.')
  git(repo, 'commit', '-m', 'fork customization')
  return { repo, upstream, worktree: join(root, 'candidate'), artifacts: join(root, 'artifacts'), root }
}

function updateUpstream(f, path = 'upstream.txt', content = 'upstream change\n') {
  write(f.upstream, path, content)
  git(f.upstream, 'add', '.')
  git(f.upstream, 'commit', '-m', 'upstream change')
}

test('configuration parser handles comments, URLs, escapes, and trailing commas without evaluating code', () => {
  const value = parseRemoteConfigs("// choices\nexport const REMOTE_CONFIGS = [{ label: 'fork', options: [{label: 'Full\\u002eini', value: 'https://config.example/Full.ini'},], },]; // end\n")
  assert.equal(value[0].options[0].label, 'Full.ini')
  assert.equal(value[0].options[0].value, 'https://config.example/Full.ini')
  assert.throws(() => parseRemoteConfigs('export const REMOTE_CONFIGS = []; process.exit(0)'), /executable code/)
  assert.throws(() => parseRemoteConfigs('export const REMOTE_CONFIGS = [process.env]'), /non-data expression/)
})

test('remote groups and label/value pairs survive while upstream additions are allowed', () => {
  assert.doesNotThrow(() => assertRemoteConfigsPreserved(configs, [{ ...configs[0], options: [...configs[0].options, { label: 'new', value: 'new.ini' }] }]))
  assert.throws(() => assertRemoteConfigsPreserved(configs, [{ label: 'fork', options: [] }]), /removed/)
  assert.throws(() => assertRemoteConfigsPreserved(configs, [{ label: 'renamed', options: configs[0].options }]), /removed/)
})

test('clean three-way candidate leaves fork HEAD untouched and uses trusted parent contracts', t => {
  const f = fixture(t)
  const original = git(f.repo, 'rev-parse', 'HEAD')
  updateUpstream(f)
  const result = prepareSync(f)
  assert.equal(result.status, 'ready')
  assert.equal(git(f.repo, 'rev-parse', 'HEAD'), original)
  assert.equal(readFileSync(join(f.worktree, 'fork.txt'), 'utf8'), 'fork customization\n')
  assert.equal(git(f.repo, 'show', '-s', '--format=%P', result.candidate), `${original} ${result.upstream}`)
  const validatedTree = join(f.root, 'validated')
  validateSync({ ...f, worktree: validatedTree })
  assert.equal(readFileSync(join(validatedTree, 'tests/subscription-workflows.test.mjs'), 'utf8'), 'trusted tests/subscription-workflows.test.mjs\n')
})

for (const path of ['public/config/local.ini', '.github/workflows/build.yml', 'tests/subscription-workflows.test.mjs', 'scripts/check-cloudflare-assets.mjs', 'netlify.toml']) {
  test(`nonconflicting upstream overwrite of ${path} is blocked before publishing`, t => {
    const f = fixture(t)
    const original = git(f.repo, 'rev-parse', 'HEAD')
    updateUpstream(f, path, 'upstream replacement\n')
    const result = prepareSync(f)
    assert.equal(result.status, 'blocked')
    assert.equal(git(f.repo, 'rev-parse', 'HEAD'), original)
    assert.ok(existsSync(join(f.artifacts, 'candidate.bundle')))
  })
}

test('loss of a remote option is blocked and added remote options can merge', t => {
  const f = fixture(t)
  updateUpstream(f, 'src/config/remote-configs.js', configModule([{ label: 'fork', options: [] }]))
  assert.equal(prepareSync(f).status, 'blocked')
})

test('an upstream remote option addition is accepted', t => {
  const f = fixture(t)
  updateUpstream(f, 'src/config/remote-configs.js', configModule([...configs, { label: 'upstream', options: [{ label: 'new', value: 'new.ini' }] }]))
  assert.equal(prepareSync(f).status, 'ready')
})

test('upstream cannot replace the pinned package manager used by Cloudflare', t => {
  const f = fixture(t)
  updateUpstream(f, 'package.json', JSON.stringify({ name: 'sync-fixture', packageManager: 'yarn@4.18.1' }) + '\n')
  const result = prepareSync(f)
  assert.equal(result.status, 'blocked')
  assert.match(result.reason, /package manager version/)
})

test('ordinary package updates remain allowed when the package manager pin survives', t => {
  const f = fixture(t)
  updateUpstream(f, 'package.json', JSON.stringify({ name: 'sync-fixture', version: '1.1.0', packageManager: 'yarn@1.22.22', scripts: { postbuild: 'node scripts/check-cloudflare-assets.mjs' } }) + '\n')
  assert.equal(prepareSync(f).status, 'ready')
})

test('upstream cannot restore a redirects file that breaks Cloudflare deployment', t => {
  const f = fixture(t)
  updateUpstream(f, 'public/_redirects', '/* /index.html 200\n')
  const result = prepareSync(f)
  assert.equal(result.status, 'blocked')
  assert.match(result.reason, /public\/_redirects/)
})

test('upstream cannot remove or replace the postbuild asset check', t => {
  const f = fixture(t)
  updateUpstream(f, 'package.json', JSON.stringify({ name: 'sync-fixture', packageManager: 'yarn@1.22.22', scripts: { postbuild: 'echo skipped' } }) + '\n')
  const result = prepareSync(f)
  assert.equal(result.status, 'blocked')
  assert.match(result.reason, /postbuild asset check/)
})

test('merge conflicts keep master and save a review bundle and conflict list', t => {
  const f = fixture(t)
  write(f.repo, 'shared.txt', 'fork value\n')
  git(f.repo, 'add', '.')
  git(f.repo, 'commit', '-m', 'fork conflict')
  const original = git(f.repo, 'rev-parse', 'HEAD')
  updateUpstream(f, 'shared.txt', 'upstream value\n')
  const result = prepareSync(f)
  assert.equal(result.status, 'conflict')
  assert.equal(git(f.repo, 'rev-parse', 'HEAD'), original)
  assert.ok(existsSync(join(f.artifacts, 'review.bundle')))
  assert.match(readFileSync(join(f.artifacts, 'conflicts.txt'), 'utf8'), /shared.txt/)
  assert.match(readFileSync(join(f.artifacts, 'changes.patch'), 'utf8'), /fork value/)
})

test('an already merged upstream is a successful no-op', t => {
  const f = fixture(t)
  assert.equal(prepareSync(f).status, 'noop')
  assert.equal(existsSync(f.worktree), false)
})

test('publisher rejects a concurrent master change', t => {
  const f = fixture(t)
  updateUpstream(f)
  assert.equal(prepareSync(f).status, 'ready')
  assert.throws(() => publishSync(f), /master changed during validation/)
})

test('publisher can fast-forward only the exact validated candidate', t => {
  const f = fixture(t)
  const remote = join(f.root, 'publication.git')
  git(f.root, 'clone', '--bare', f.repo, remote)
  updateUpstream(f)
  const candidate = prepareSync(f)
  const published = publishSync({ ...f, remote })
  assert.equal(published.candidate, candidate.candidate)
  assert.equal(git(f.root, '--git-dir', remote, 'rev-parse', 'master'), candidate.candidate)
  assert.equal(git(f.repo, 'rev-parse', 'HEAD'), candidate.base)
})
