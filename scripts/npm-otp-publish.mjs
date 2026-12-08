#!/usr/bin/env node
/**
 * Publish a tarball, completing the interactive OTP challenge headlessly.
 *
 * `npm publish` can only finish the web-OTP flow when stdin is a TTY; in a
 * non-interactive shell it just prints EOTP and gives up. This script performs
 * the same two-step handshake by hand:
 *
 *   1. attempt the publish  -> EOTP whose body carries authUrl + doneUrl
 *   2. open authUrl, poll doneUrl until the owner approves with 2FA
 *   3. retry the publish with the returned one-time password
 *
 *   NPM_CLI_ROOT=<npm> node scripts/npm-otp-publish.mjs <tarball> [--open]
 */
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { homedir } from 'node:os'

const npmRoot = process.env['NPM_CLI_ROOT']
if (!npmRoot) throw new Error('set NPM_CLI_ROOT to the npm package directory')
const require = createRequire(join(npmRoot, 'package.json'))

const libnpmpublish = require('libnpmpublish')
const npmFetch = require('npm-registry-fetch')
const ssri = require('ssri')

/** registry-fetch does not read ~/.npmrc on its own, so lift the token out. */
function readNpmToken() {
  for (const path of [process.env['NPM_TOKEN_FILE'], join(homedir(), '.npmrc')]) {
    if (!path) continue
    let text
    try {
      text = readFileSync(path, 'utf8')
    } catch {
      continue
    }
    const match = text.match(/_authToken\s*=\s*(\S+)/)
    if (match) return match[1]
  }
  throw new Error('no _authToken found; run the login helper first')
}

const tarball = process.argv[2]
if (!tarball) throw new Error('usage: npm-otp-publish.mjs <tarball> [--open]')
const AUTO_OPEN = process.argv.includes('--open')
const URL_FILE = process.env['NPM_LOGIN_URL_FILE'] || 'CURRENT_URL.txt'
const TIMEOUT_MS = Number(process.env['NPM_OTP_TIMEOUT_MS'] || 15 * 60 * 1000)

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const manifest = JSON.parse(readFileSync('package.json', 'utf8'))
const tarballData = readFileSync(tarball)
const token = readNpmToken()
const opts = {
  access: 'public',
  defaultTag: 'latest',
  registry: 'https://registry.npmjs.org/',
  integrity: ssri.fromData(tarballData),
  // `forceAuth` makes registry-fetch send the token on a first-time publish;
  // without it the PUT is treated as anonymous and answered with 404.
  forceAuth: { token },
  // Both headers are required for the registry to answer the OTP challenge with
  // `authUrl`/`doneUrl` instead of a bare "upgrade your client" message.
  headers: { 'npm-auth-type': 'web', 'npm-command': 'publish' },
}

function openBrowser(url) {
  if (!AUTO_OPEN) return
  spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref()
}

let authUrl
let doneUrl
try {
  await libnpmpublish.publish(manifest, tarballData, opts)
  console.log('PUBLISHED without an OTP challenge')
  process.exit(0)
} catch (error) {
  if (error.code !== 'EOTP' || !error.body?.authUrl || !error.body?.doneUrl) throw error
  authUrl = error.body.authUrl
  doneUrl = error.body.doneUrl
}

writeFileSync(URL_FILE, `${authUrl}\n`, 'utf8')
console.log('=== APPROVE THIS URL WITH 2FA ===')
console.log(authUrl)
console.log('=================================')
openBrowser(authUrl)

const deadline = Date.now() + TIMEOUT_MS
const startedAt = Date.now()
let otp
while (Date.now() < deadline) {
  let poll
  try {
    poll = await npmFetch(doneUrl, { cache: false, headers: { 'npm-auth-type': 'web', 'npm-command': 'publish' } })
  } catch (error) {
    console.log(`poll error ${error.statusCode ?? error.code}`)
    await sleep(3000)
    continue
  }
  if (poll.status === 200) {
    otp = (await poll.json()).token
    break
  }
  const retry = Number(poll.headers.get('retry-after')) || 3
  console.log(`  waiting... ${Math.round((Date.now() - startedAt) / 1000)}s`)
  await sleep(retry * 1000)
}

if (!otp) throw new Error('timed out waiting for the 2FA approval')
console.log(`got OTP (${otp.length} chars), retrying publish`)

await libnpmpublish.publish(manifest, tarballData, { ...opts, otp })
console.log('PUBLISHED')
