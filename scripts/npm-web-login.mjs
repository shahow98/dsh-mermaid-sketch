#!/usr/bin/env node
/**
 * Rolling npm web login.
 *
 * npm's device-authorization session is recycled after ~5 minutes, which is far
 * shorter than the time a human may take to switch windows. This helper keeps a
 * fresh session on disk at all times: when a session lapses it opens the next
 * one and rewrites CURRENT_URL.txt, so whatever link the user clicks last is
 * still live.
 *
 *   NPM_CLI_ROOT=<npm> node scripts/npm-web-login.mjs
 *
 * On approval the token is written to ~/.npmrc and the process exits 0.
 */
import { createRequire } from 'node:module'
import { readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const npmRoot = process.env['NPM_CLI_ROOT']
if (!npmRoot) throw new Error('set NPM_CLI_ROOT to the npm package directory')
const require = createRequire(join(npmRoot, 'package.json'))
const registryFetch = require('npm-registry-fetch')

const URL_FILE = process.env['NPM_LOGIN_URL_FILE'] || 'CURRENT_URL.txt'
const TOTAL_MS = Number(process.env['NPM_LOGIN_TOTAL_MS'] || 30 * 60 * 1000)
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function storeToken(token) {
  const path = join(homedir(), '.npmrc')
  let text = ''
  try {
    text = readFileSync(path, 'utf8')
  } catch {
    // first login on this machine
  }
  const kept = text
    .split(/\r?\n/)
    .filter((l) => l.trim() && !l.startsWith('//registry.npmjs.org/:_authToken'))
  kept.push(`//registry.npmjs.org/:_authToken=${token}`)
  writeFileSync(path, `${kept.join('\n')}\n`, 'utf8')
  return path
}

const deadline = Date.now() + TOTAL_MS
let session = 0

while (Date.now() < deadline) {
  session += 1
  const res = await registryFetch('/-/v1/login', {
    method: 'POST',
    body: {},
    // Selects the device-authorization flow; without it the registry answers 401.
    headers: { 'npm-auth-type': 'web' },
  })
  const { loginUrl, doneUrl } = await res.json()
  if (!loginUrl || !doneUrl) throw new Error('unexpected login response')

  writeFileSync(URL_FILE, `${loginUrl}\n`, 'utf8')
  console.log(`[session ${session}] ${new Date().toISOString()} ${loginUrl}`)
  // The session lives for only a few minutes; open the browser immediately so
  // the approval happens while the link is still valid.
  try {
    const { spawn } = await import('node:child_process')
    spawn('cmd', ['/c', 'start', '', loginUrl], { detached: true, stdio: 'ignore' }).unref()
  } catch (error) {
    console.log(`[session ${session}] could not auto-open: ${error.message}`)
  }

  let expired = false
  while (Date.now() < deadline) {
    let poll
    try {
      poll = await registryFetch(doneUrl, { cache: false })
    } catch (error) {
      // The registry recycles the device session; a 4xx/5xx here means this
      // link is dead, so fall through and open a fresh one.
      console.log(`[session ${session}] poll error ${error.statusCode ?? error.code}, reopening`)
      expired = true
      break
    }
    if (poll.status === 200) {
      const { token } = await poll.json()
      const path = storeToken(token)
      writeFileSync(URL_FILE, `APPROVED ${path}\n`, 'utf8')
      console.log(`[session ${session}] APPROVED, token written to ${path}`)
      process.exit(0)
    }
    if (poll.status !== 202) {
      expired = true
      break
    }
    await sleep((Number(poll.headers.get('retry-after')) || 3) * 1000)
  }
  if (!expired && Date.now() >= deadline) break
  console.log(`[session ${session}] lapsed, opening a fresh link`)
}

writeFileSync(URL_FILE, 'EXPIRED\n', 'utf8')
console.log('gave up without approval')
process.exit(1)
