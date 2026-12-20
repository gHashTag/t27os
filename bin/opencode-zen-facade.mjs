#!/usr/bin/env node
// OpenCode Zen facade: an OpenAI-compatible endpoint on 127.0.0.1:3132 that
// serves the free OpenCode models to clients that are not OpenCode.
//
// Why it exists: Zen free models are served only through the OpenCode client
// (a raw bearer key on https://opencode.ai/inference returns 401, measured
// 2026-11-24). This process asks the local OpenCode service to generate text
// with a free model and re-shapes the answer into the OpenAI chat format.
//
// What it is NOT: a coding agent. The upstream primitive
// (POST /api/experimental/generate/text) carries no tool calling, so a model
// reached through this facade answers text only. Tool definitions sent by a
// client are ignored, never executed.
//
// Endpoints:
//   GET  /health              { ok, service, models, lastError }
//   GET  /v1/models           the free models this facade serves
//   POST /v1/chat/completions OpenAI chat completions (stream and non-stream)
//
// Loopback only. No key is read, written or logged here: the facade uses the
// OpenCode service password from ~/.config/opencode/service.json.

import { createServer } from 'node:http'
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const PORT = Number(process.env.ZEN_FACADE_PORT || 3132)
const HOST = '127.0.0.1'
const OPENCODE_BIN = process.env.OPENCODE_BIN || join(homedir(), '.opencode', 'bin', 'opencode')
const SERVICE_FILE = join(homedir(), '.config', 'opencode', 'service.json')

// The free tier this account can reach (probed one by one on 2026-11-24).
// glm-5.3-flash-free is listed by the catalog but answers "Model is unavailable".
const FREE_MODELS = [
  { id: 'deepseek-v4.1-flash-free', name: 'DeepSeek V4.1 Flash Free', context: 131072 },
  { id: 'flint-40b-free', name: 'Flint 40B Free', context: 131072 },
  { id: 'beam-free', name: 'Beam Free', context: 131072 },
  { id: 'big-pickle', name: 'Big Pickle', context: 131072 },
  { id: 'mimo-v2.6-flash-free', name: 'MiMo-V2.6-Flash Free', context: 131072 },
  { id: 'nemotron-3.5-lightning-free', name: 'Nemotron 3.5 Lightning Free', context: 262144 },
  { id: 'nemotron-3.5-super-vl-free', name: 'Nemotron 3.5 Super VL Free', context: 262144 },
]
const DEFAULT_MODEL = FREE_MODELS[0].id

let cachedService = null // { url, password, at }
let lastError = null

function log(...args) {
  console.log(new Date().toISOString(), ...args)
}

function servicePassword() {
  return JSON.parse(readFileSync(SERVICE_FILE, 'utf8')).password
}

function discoverService() {
  return new Promise((resolve, reject) => {
    execFile(OPENCODE_BIN, ['service', 'status'], { timeout: 15000 }, (err, stdout) => {
      if (err) return reject(new Error(`opencode service status failed: ${err.message}`))
      const url = String(stdout).trim().split(/\s+/).find((t) => t.startsWith('http'))
      if (!url) return reject(new Error('opencode service status printed no URL'))
      try {
        resolve({ url, password: servicePassword(), at: Date.now() })
      } catch (e) {
        reject(new Error(`cannot read the OpenCode service password: ${e.message}`))
      }
    })
  })
}

async function service(force = false) {
  if (!force && cachedService && Date.now() - cachedService.at < 30000) return cachedService
  cachedService = await discoverService()
  return cachedService
}

async function opencodePost(path, body, { forceDiscover = false } = {}) {
  const s = await service(forceDiscover)
  const auth = 'Basic ' + Buffer.from(`opencode:${s.password}`).toString('base64')
  const res = await fetch(`${s.url}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: auth },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    /* keep raw text */
  }
  return { status: res.status, json, text }
}

// OpenAI messages -> one prompt. The upstream primitive takes a single string.
function flattenMessages(messages) {
  const lines = []
  for (const m of messages) {
    const content = typeof m.content === 'string'
      ? m.content
      : Array.isArray(m.content)
        ? m.content.filter((p) => p && p.type === 'text').map((p) => p.text).join('\n')
        : ''
    if (!content) continue
    if (m.role === 'system') lines.push(`System: ${content}`)
    else if (m.role === 'assistant') lines.push(`Assistant: ${content}`)
    else if (m.role === 'tool') lines.push(`Tool result: ${content}`)
    else lines.push(`User: ${content}`)
  }
  lines.push('Assistant:')
  return lines.join('\n\n')
}

function modelRef(requested) {
  const raw = String(requested || DEFAULT_MODEL)
  const known = FREE_MODELS.find((m) => m.id === raw || `opencode/${m.id}` === raw)
  if (known) return { providerID: 'opencode', id: known.id }
  const slash = raw.indexOf('/')
  if (slash > 0) return { providerID: raw.slice(0, slash), id: raw.slice(slash + 1) }
  return { providerID: 'opencode', id: raw }
}

function openaiError(res, status, message, code) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ error: { message, type: code || 'upstream_error', code: code || 'upstream_error' } }))
}

function sse(res, model, text) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  })
  const id = `chatcmpl-${Date.now().toString(36)}`
  const created = Math.floor(Date.now() / 1000)
  const chunk = (delta, finish) => ({
    id,
    object: 'chat.completion.chunk',
    created,
    model,
    choices: [{ index: 0, delta, finish_reason: finish }],
  })
  res.write(`data: ${JSON.stringify(chunk({ role: 'assistant', content: '' }, null))}\n\n`)
  res.write(`data: ${JSON.stringify(chunk({ content: text }, null))}\n\n`)
  res.write(`data: ${JSON.stringify(chunk({}, 'stop'))}\n\n`)
  res.write('data: [DONE]\n\n')
  res.end()
}

async function handleChat(req, res, body) {
  const model = body.model || DEFAULT_MODEL
  const ref = modelRef(model)
  const prompt = flattenMessages(body.messages || [])
  if (!prompt.trim() || prompt.trim() === 'Assistant:') {
    return openaiError(res, 400, 'messages are empty', 'invalid_request')
  }

  let out
  try {
    out = await opencodePost('/api/experimental/generate/text', { prompt, model: ref })
  } catch (e) {
    lastError = { at: Date.now(), message: e.message }
    return openaiError(res, 503, `OpenCode service unreachable: ${e.message}`, 'service_unavailable')
  }

  if (out.status !== 200) {
    const detail = out.json || {}
    const message = detail.message || out.text.slice(0, 500) || `upstream HTTP ${out.status}`
    lastError = { at: Date.now(), status: out.status, reason: detail.reason, message }
    const retry = detail.retryAfterMs ? Math.ceil(detail.retryAfterMs / 1000) : null
    const headers = { 'Content-Type': 'application/json' }
    if (retry) headers['Retry-After'] = String(retry)
    res.writeHead(out.status === 502 ? 429 : out.status, headers)
    res.end(JSON.stringify({ error: { message, type: detail.reason || 'upstream_error', code: String(out.status) } }))
    return
  }

  const text = out.json?.data?.text ?? ''
  lastError = null
  if (body.stream) return sse(res, model, text)

  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({
    id: `chatcmpl-${Date.now().toString(36)}`,
    object: 'chat.completion',
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, message: { role: 'assistant', content: text }, finish_reason: 'stop' }],
  }))
}

const server = createServer((req, res) => {
  const url = new URL(req.url, `http://${HOST}:${PORT}`)

  if (req.method === 'GET' && url.pathname === '/health') {
    return service()
      .then((s) => {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          ok: !lastError,
          service: s.url,
          models: FREE_MODELS.map((m) => m.id),
          lastError,
        }))
      })
      .catch((e) => {
        res.writeHead(503, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ ok: false, error: e.message }))
      })
  }

  if (req.method === 'GET' && url.pathname === '/v1/models') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    return res.end(JSON.stringify({
      object: 'list',
      data: FREE_MODELS.map((m) => ({
        id: m.id,
        object: 'model',
        owned_by: 'opencode-zen-free',
        context_window: m.context,
      })),
    }))
  }

  if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
    let raw = ''
    req.on('data', (c) => {
      raw += c
      if (raw.length > 4 * 1024 * 1024) req.destroy()
    })
    req.on('end', () => {
      let body
      try {
        body = JSON.parse(raw || '{}')
      } catch {
        return openaiError(res, 400, 'body is not valid JSON', 'invalid_request')
      }
      handleChat(req, res, body).catch((e) => {
        lastError = { at: Date.now(), message: e.message }
        if (!res.headersSent) openaiError(res, 500, e.message, 'internal_error')
        else res.end()
      })
    })
    return
  }

  openaiError(res, 404, `no route ${req.method} ${url.pathname}`, 'not_found')
})

server.listen(PORT, HOST, () => log(`zen facade on http://${HOST}:${PORT}`))
