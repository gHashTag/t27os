#!/usr/bin/env node
// T27OS Ladder proxy -- node plumbing for specs/t27os/ladder.t27.
// Decisions (rung order, fail-closed, turn-sized) are the law's; this file
// only walks. Listens on 127.0.0.1:3131 (loopback only, law 4).
// Env: DSH_ZAI_POOL (comma keys), T27_DEEPSEEK_KEY (optional), port 3131.
// Deployed 2026-10-27, all three laws of specs/t27os/ladder_speed.t27:
//   V1 v1_holds/ZAI head -- glm-5.3-flash thinking-off (11.7 s real vs 45 s drain)
//   V2 sticky_start -- the walk begins at the last rung that answered 200
//   V3 hedgedServe -- the first two rungs of the order fire together, first 200 wins
import http from "node:http";
import https from "node:https";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ZAI_URL = "https://api.z.ai/api/coding/paas/v4/chat/completions";
const OLLAMA_URL = "http://127.0.0.1:11434/v1/chat/completions";
const DS_URL = "https://api.deepseek.com/chat/completions";
const ZAI_MODELS = ["glm-5.3-flash", "glm-4.5-flash"]; // V1 head first, measured fallback; sticky on success (v1_holds)
let zaiModel = ZAI_MODELS[0];
const OLLAMA_MODEL = "gemma4:31b-cloud";
const DS_MODEL = "deepseek-chat";
const PORT = 3131;

let zaiPool = (process.env.DSH_ZAI_POOL || "").split(",").map((s) => s.trim()).filter(Boolean);
try {
  const cred = fs.readFileSync(path.join(os.homedir(), ".dsh/.credentials.yaml"), "utf8");
  const m = cred.match(/DSH_ZAI_POOL: *([^\n]+)/);
  if (m) zaiPool = m[1].split(",").map((s) => s.trim()).filter(Boolean);
} catch {}

function post(url, headers, bodyObj) {
  return new Promise((resolve) => {
    const data = JSON.stringify(bodyObj);
    const mod = url.startsWith("https") ? https : http;
    const req = mod.request(url, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) },
    }, (r) => {
      let b = "";
      r.on("data", (c) => (b += c));
      r.on("end", () => resolve({ status: r.statusCode, body: b }));
    });
    req.on("error", (e) => resolve({ status: 0, body: String(e) }));
    req.setTimeout(90000, () => req.destroy(new Error("timeout")));
    req.write(data);
    req.end();
  });
}

async function tryRung(rung, body) {
  if (rung === 0) {
    const models = [zaiModel, ...ZAI_MODELS.filter((m) => m !== zaiModel)];
    for (const m of models) {
      for (const k of zaiPool) {
        const r = await post(ZAI_URL, { Authorization: "Bearer " + k },
          { ...body, model: m, thinking: { type: "disabled" } });
        if (r.status === 200) { zaiModel = m; return r; }
      }
    }
    return { status: 429, body: '{"error":"zai pool exhausted"}' };
  }
  if (rung === 1) {
    return post(OLLAMA_URL, {}, { ...body, model: OLLAMA_MODEL });
  }
  if (rung === 2) {
    const k = process.env.T27_DEEPSEEK_KEY;
    if (!k) return { status: 402, body: '{"error":"deepseek unfunded"}' };
    return post(DS_URL, { Authorization: "Bearer " + k }, { ...body, model: DS_MODEL });
  }
  return { status: 503, body: '{"error":"ladder exhausted"}' };
}

// V3 (hedged_tail): both rungs fire together, the first 200 wins; if both
// refuse, the walk continues from the last refusal named (fail-closed law).
async function hedgedServe(firstRung, secondRung, body) {
  let settle; const winner = new Promise((res) => (settle = res));
  const refusals = []; let won = false;
  const jobs = [firstRung, secondRung].map((rung) =>
    tryRung(rung, body).then((r) => {
      if (!won && r.status === 200) { won = true; settle({ rung, r }); }
      else refusals.push({ rung, r });
    })
  );
  await Promise.allSettled(jobs);
  if (won) return await winner;
  const lastRef = refusals[refusals.length - 1];
  return lastRef || { rung: -1, r: { status: 503, body: '{"error":"hedge refused"}' } };
}

let lastGood = 0; // V2 (sticky_start): the last rung that answered 200

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ladder: "up", rungs: ["zai", "ollama", "deepseek"], keys: zaiPool.length, head: zaiModel, lastGood, v: "V1+V2+V3" }));
    return;
  }
  if (req.method !== "POST" || !req.url.startsWith("/v1/chat/completions")) {
    res.writeHead(404);
    res.end('{"error":"post /v1/chat/completions"}');
    return;
  }
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    let parsed;
    try { parsed = JSON.parse(body); } catch { res.writeHead(400); res.end('{"error":"bad json"}'); return; }
    const t0 = Date.now();
    const order = [0, 1, 2].map((i) => (lastGood + i) % 3); // V2
    const h = await hedgedServe(order[0], order[1], parsed); // V3
    let last = h.r, served = h.rung;
    if (last.status !== 200) {
      for (const rung of order.slice(2)) {
        last = await tryRung(rung, parsed);
        served = rung;
        if (last.status === 200) break;
      }
    }
    if (last.status === 200) lastGood = served; // V2
    console.log(`[ladder] ${new Date().toISOString()} rung=${served} status=${last.status} ${Date.now() - t0}ms`);
    res.writeHead(last.status === 200 ? 200 : 503, { "Content-Type": "application/json" });
    res.end(last.body);
  });
});
server.listen(PORT, "127.0.0.1", () => console.log(`[ladder] listening on 127.0.0.1:${PORT}, zai keys: ${zaiPool.length}, head: ${zaiModel}, V1+V2+V3`));
