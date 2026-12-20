#!/usr/bin/env node
// ladder-reallm health watch (owner 2026-12-20): polls :3133/health and raises
// an alert (macOS notification + alert log line) when:
//   - inFlight < 0 (or not a number)            -> negative_inflight
//   - inFlight > concurrency                     -> inflight_over_cap
//   - inFlight > 0 for STUCK_MS without returning to 0 -> inflight_stuck
//   - /health unreachable 3 polls in a row       -> health_unreachable
// Run by LaunchAgent ai.t27.ladder-reallm-health (KeepAlive).
import http from 'node:http'
import fs from 'node:fs'
import { execFile } from 'node:child_process'
import { homedir } from 'node:os'
import { join } from 'node:path'

const HEALTH_URL = process.env.LADDER_REALLM_HEALTH_URL || 'http://127.0.0.1:3133/health'
const INTERVAL_MS = Math.max(1000, Number(process.env.HEALTH_WATCH_INTERVAL_MS || 5000))
const STUCK_MS = Math.max(10000, Number(process.env.HEALTH_WATCH_STUCK_MS || 180000))
const ALERT_REPEAT_MS = Math.max(60000, Number(process.env.HEALTH_WATCH_REPEAT_MS || 600000))
const BASE = join(homedir(), '.t27os')
const ALERT_LOG = join(BASE, 'ladder-reallm-health-alert.log')
const STATUS_LOG = join(BASE, 'ladder-reallm-health.log')

function append(file, line) {
  try { fs.appendFileSync(file, `${new Date().toISOString()} ${line}\n`) } catch { /* never crash */ }
}
function notify(msg) {
  append(ALERT_LOG, `ALERT ${msg}`)
  try {
    execFile('/usr/bin/osascript', ['-e', `display notification ${JSON.stringify(msg)} with title "ladder-reallm health" sound name "Basso"`], () => {})
  } catch { /* best effort */ }
}
const lastAlertAt = new Map()
function alertOnce(kind, msg) {
  const now = Date.now()
  if (now - (lastAlertAt.get(kind) || 0) < ALERT_REPEAT_MS) return
  lastAlertAt.set(kind, now)
  notify(`[${kind}] ${msg}`)
}

function getHealth() {
  return new Promise((resolve) => {
    const req = http.get(HEALTH_URL, { timeout: 2500 }, (res) => {
      let b = ''
      res.on('data', (c) => (b += c))
      res.on('end', () => {
        try { resolve({ ok: res.statusCode === 200, body: JSON.parse(b) }) } catch { resolve({ ok: false, body: null }) }
      })
    })
    req.on('error', () => resolve({ ok: false, body: null }))
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, body: null }) })
  })
}

let failStreak = 0
let positiveSince = 0
let ticks = 0
let maxInFlight = 0
let minInFlight = 0
let alerts = 0

async function tick() {
  ticks++
  const now = Date.now()
  const h = await getHealth()
  if (!h.ok || !h.body || h.body.ok !== true) {
    failStreak++
    append(STATUS_LOG, `UNREACHABLE failStreak=${failStreak}`)
    if (failStreak >= 3) { alerts++; alertOnce('health_unreachable', `GET ${HEALTH_URL} failed ${failStreak} times in a row`) }
    return
  }
  failStreak = 0
  const s = h.body.stats || {}
  const inFlight = Number(h.body.inFlight)
  const concurrency = Number(h.body.concurrency)
  if (Number.isFinite(inFlight)) {
    if (inFlight > maxInFlight) maxInFlight = inFlight
    if (inFlight < minInFlight) minInFlight = inFlight
    if (inFlight < 0) {
      alerts++
      alertOnce('negative_inflight', `inFlight=${h.body.inFlight} (must be >= 0); accepted=${s.accepted} refused=${s.refused} fallbacks=${s.fallbacks}`)
    }
    if (Number.isFinite(concurrency) && inFlight > concurrency) {
      alerts++
      alertOnce('inflight_over_cap', `inFlight=${inFlight} > concurrency=${concurrency}`)
    }
    if (inFlight > 0) {
      if (!positiveSince) positiveSince = now
      const heldMs = now - positiveSince
      if (heldMs > STUCK_MS) {
        alerts++
        alertOnce('inflight_stuck', `inFlight=${inFlight} for ${Math.round(heldMs / 1000)}s without returning to 0 (accepted=${s.accepted})`)
      }
    } else {
      positiveSince = 0
    }
  }
  append(STATUS_LOG, `ok inFlight=${h.body.inFlight} max=${maxInFlight} min=${minInFlight} concurrency=${concurrency} accepted=${s.accepted} nvidia200=${s.nvidia200} reallm200=${s.reallm200} refused=${s.refused} fallbacks=${s.fallbacks} busySkips=${s.busySkips} ticks=${ticks} alerts=${alerts}`)
}

append(STATUS_LOG, `WATCH START url=${HEALTH_URL} intervalMs=${INTERVAL_MS} stuckMs=${STUCK_MS}`)
tick()
setInterval(tick, INTERVAL_MS)
