#!/usr/bin/env node
// T27LAGGER -- cost-optimized model router for T27OS.
// Listens on 127.0.0.1:3131 (loopback only; law 4 of specs/t27os/ladder.t27).
//
// STAGE 2026-11-05 (owner order): SINGLE ACTIVE BACKEND.
//   Active:   qwen/qwen3-4b-thinking-2507 via LM Studio (127.0.0.1:1234) --
//             the only local model that produced a complete, compiling,
//             test-passing T27 code artifact (regression fixture
//             test_artifacts/regression/success_case_001.json).
//   Disabled: zai-org/glm-4.6v-flash, google/gemma-4-e4b, prism-ml/bonsai-27b,
//             and all cloud rungs -- no network calls, no silent fallback.
//   PAID:     disabled for this stage (PAID_ENABLED = false).
//
// TARGET spec (FREE-first, 8 rungs) remains specs/t27os/t27_lagger.t27.
// That target is NOT the active mode: this file implements the single-backend
// stage explicitly, and separates it from the target ladder.
//
// Compatibility: clients (OpenCode, DSH) hold legacy model ids in their
// configs. Any requested model id is accepted and ALWAYS served by the active
// Qwen backend; the response `model` field and every log line state the id
// that was requested AND the id that served it (no silent substitution at
// the protocol level), and GET /v1/models reports the active backend only.
//
// Env (optional):
//   T27_LAGGER_PORT      -- listen port (default 3131; 3132 used for the
//                           isolated test instance during the 2026-11-05 swap)
//   T27_LAGGER_TIMEOUT_MS -- upstream timeout (default 240000)
// ASCII only (L3). phi^2 + 1/phi^2 = 3 | TRINITY

import http from "node:http";
import https from "node:https";
import os from "node:os";
import { execFileSync } from "node:child_process";

// -- Active backend (single) --
const ACTIVE = {
    id: process.env.T27_LAGGER_ACTIVE_MODEL || "qwen/qwen3-4b-thinking-2507",
    endpoint: process.env.T27_LAGGER_UPSTREAM_URL
        ? process.env.T27_LAGGER_UPSTREAM_URL.replace(/\/chat\/completions$/, "")
        : "http://127.0.0.1:1234/v1",
    url: process.env.T27_LAGGER_UPSTREAM_URL || "http://127.0.0.1:1234/v1/chat/completions",
    max_tokens: Number(process.env.T27_LAGGER_MAX_TOKENS || 8192),
    temperature: 0,
};

// -- Disabled rungs (recorded, no network calls) --
// Kept here so the decision is auditable; the target ladder lives in
// specs/t27os/t27_lagger.t27 and is restored only after measured re-approval.
const DISABLED = [
    { id: "zai-org/glm-4.6v-flash", reason: "generated Rust/Chinese instead of T27 (measured 2026-11-05)" },
    { id: "google/gemma-4-e4b", reason: "no final content in this runtime (measured 2026-11-05)" },
    { id: "prism-ml/bonsai-27b", reason: "insufficient RAM on this machine (measured 2026-11-05)" },
    { id: "glm-5.3-flash", reason: "cloud rung excluded from single-backend stage" },
    { id: "gemma4:31b-cloud", reason: "cloud rung excluded from single-backend stage" },
    { id: "zai/glm-5.3-flash", reason: "cloud rung excluded from single-backend stage" },
    { id: "openrouter/free", reason: "cloud rung excluded from single-backend stage" },
];

const PAID_ENABLED = false; // paid fallback disabled for this stage
const PAID_DISABLED = ["gpt-4o-mini", "gpt-6-sol", "nvidia/gpt-4"];

const PORT = Number(process.env.T27_LAGGER_PORT || 3131);
const TIMEOUT_MS = Number(process.env.T27_LAGGER_TIMEOUT_MS || 240000);

// -- HTTP helper (accumulates the full upstream body) --
function post(url, headers, bodyObj, signal) {
    return new Promise((resolve) => {
        const data = JSON.stringify(bodyObj);
        const mod = url.startsWith("https") ? https : http;
        const req = mod.request(url, {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) },
            signal,
        }, (r) => {
            let b = "";
            r.on("data", (c) => (b += c));
            r.on("end", () => resolve({ status: r.statusCode, body: b }));
        });
        req.on("error", (e) => resolve({ status: 0, body: String(e) }));
        req.setTimeout(TIMEOUT_MS, () => req.destroy(new Error("timeout")));
        req.write(data);
        req.end();
    });
}

// -- Diagnostics helpers --
function summarize(r, streamRequested) {
    // Non-stream JSON: full summary. SSE (accumulated frames): regex summary.
    const out = { finish_reason: "unknown", content_len: 0, reasoning_len: 0, fragments: 0, warning: "" };
    if (streamRequested || r.body.startsWith("data:")) {
        const frames = r.body.split("\n").filter((l) => l.startsWith("data:") && !l.includes("[DONE]"));
        out.fragments = frames.length;
        const fr = r.body.match(/"finish_reason":"([a-z_]+)"/g);
        if (fr && fr.length) out.finish_reason = fr[fr.length - 1].split('"')[3];
        return out;
    }
    try {
        const d = JSON.parse(r.body);
        const ch = d.choices && d.choices[0];
        if (ch) out.finish_reason = ch.finish_reason || "unknown";
        const msg = ch && ch.message;
        if (msg) {
            out.content_len = (msg.content || "").length;
            out.reasoning_len = (msg.reasoning_content || "").length;
        }
        if (out.content_len === 0) {
            out.warning = out.finish_reason === "length" ? "output-budget-exhausted" : "empty-content";
        }
    } catch { out.warning = "unparseable-body"; }
    return out;
}

// -- Context preflight (ONE SHOT v4, 2026-11-05) ---------------------------
// LM Studio loaded_context_length counts INPUT + OUTPUT together. Before any
// upstream call we reserve output room; if the estimated input leaves too
// little output budget the request is BLOCKED and upstream is never called.
const LOADED_CONTEXT = 8192;              // actual loaded_context_length (verified via API)
const OUTPUT_CEILING = ACTIVE.max_tokens; // policy upper bound
const SAFETY_MARGIN = Number(process.env.T27_LAGGER_SAFETY_MARGIN || 256); // reserve for framing / undercount
const MIN_OUTPUT_TOKENS = Number(process.env.T27_LAGGER_MIN_OUTPUT || 4096); // measured reasoning floor ~4076

function estimateInputTokens(fwd) {
    // APPROXIMATE (no tokenizer): ~4 chars/token over the full serialized input.
    let chars = 0;
    for (const m of fwd.messages || []) {
        chars += String(m.role || "").length;
        chars += String(m.content || "").length;
        if (m.reasoning_content) chars += String(m.reasoning_content).length;
        if (m.tool_calls) chars += JSON.stringify(m.tool_calls).length;
        if (m.tool_call_id) chars += String(m.tool_call_id).length;
    }
    if (fwd.tools) chars += JSON.stringify(fwd.tools).length;
    if (fwd.system) chars += String(fwd.system).length;
    return Math.ceil(chars / 4);
}

// Read-only cache: the preflight policy is a DETERMINISTIC pure function, so
// its result is cached keyed by (inputs + policy binary hash). NOT a
// response-cache. Cap 128, cleared when full (no unbounded growth).
const policyCache = new Map();
let policyCacheHits = 0;
let policyProcessStarts = 0;   // physical spawns of the policy binary

function preflight(fwd) {
    // ADAPTER: estimate input tokens (tokenization stays here, not in the .t27
    // primitive -- the EXACT/APPROXIMATE marker is preserved).
    const inputTokens = estimateInputTokens(fwd);
    const cacheKey = [inputTokens, LOADED_CONTEXT, OUTPUT_CEILING, SAFETY_MARGIN, MIN_OUTPUT_TOKENS, POLICY_BIN_HASH].join("|");
    if (policyCache.has(cacheKey)) {
        policyCacheHits += 1;
        const [d, a, e] = policyCache.get(cacheKey);
        return { input_tokens: inputTokens, method: "APPROXIMATE", loaded_context: LOADED_CONTEXT,
            output_ceiling: OUTPUT_CEILING, available_output: a, effective_output: e,
            decision: d, cache: "HIT", blocked: d !== 0 };
    }
    // Identity re-check (no hot-reload): the policy artifact is immutable during
    // the process lifetime. A replacement on disk must fail-closed, never serve
    // a result under the OLD identity. Controlled restart -> new hash -> empty cache.
    if (fileSha(POLICY_BIN) !== POLICY_BIN_HASH) {
        return { input_tokens: inputTokens, method: "APPROXIMATE", loaded_context: LOADED_CONTEXT,
            output_ceiling: OUTPUT_CEILING, available_output: 0, effective_output: 0,
            decision: 2, policy_error: "IDENTITY_MISMATCH", blocked: true };
    }
    let decision, available, effective;
    try {
        policyProcessStarts += 1;
        const out = execFileSync(POLICY_BIN, [
            String(inputTokens), String(LOADED_CONTEXT), String(OUTPUT_CEILING),
            String(SAFETY_MARGIN), String(MIN_OUTPUT_TOKENS),
        ], { encoding: "utf8", timeout: 2000, maxBuffer: 4096 }).trim().split(/\s+/);
        decision = Number(out[0]); available = Number(out[1]); effective = Number(out[2]);
        if (out.length < 3 || ![0, 1, 2].includes(decision)
            || !Number.isFinite(available) || !Number.isFinite(effective)) {
            throw new Error("bad-format");
        }
    } catch (e) {
        // Fail-closed: T27 policy call failed -> BLOCKED, never fall back to a
        // JS formula (single decision source). Record the transport error kind.
        return {
            input_tokens: inputTokens, method: "APPROXIMATE",
            loaded_context: LOADED_CONTEXT, output_ceiling: OUTPUT_CEILING,
            available_output: 0, effective_output: 0,
            decision: 2, policy_error: e.code || e.signal || "bad-format", blocked: true,
        };
    }
    if (policyCache.size >= 128) policyCache.clear();
    policyCache.set(cacheKey, [decision, available, effective]);
    return {
        input_tokens: inputTokens,
        method: "APPROXIMATE",
        loaded_context: LOADED_CONTEXT,
        output_ceiling: OUTPUT_CEILING,
        available_output: available,
        effective_output: effective,
        decision,
        cache: "MISS",
        blocked: decision !== 0, // 0 = ALLOW
    };
}

// -- Resource guard (ONE SHOT v4) -------------------------------------------
// STOP when free memory < STOP_FREE_PCT; RESUME only after a LATER request sees
// free memory back above RESUME_FREE_PCT. No auto-resume, no background loop:
// each blocked request is answered WAIT and the caller decides when to retry.
const STOP_FREE_PCT = Number(process.env.T27_LAGGER_STOP_FREE_PCT || 10);
const RESUME_FREE_PCT = Number(process.env.T27_LAGGER_RESUME_FREE_PCT || 25);

// -- .t27 policy artifact (the executable decision source) --------------------
// The ALLOW/BLOCKED_CONTEXT/INVALID_INPUT formula lives ONLY in
// specs/.../preflight_policy.t27, compiled to C via `t27c gen-c` and called here
// as a native executable. The JS side only estimates input tokens and passes
// numeric inputs; there is NO JS formula and NO fallback to one.
const POLICY_BIN = process.env.T27_LAGGER_POLICY_BIN
    || "/Users/playra/.t27os/bin/preflight_bin";
const POLICY_SOURCE_HASH = "7bb177e7b30a1308"; // sha256 of preflight_policy.t27 (first 16 hex)
const T27C_VERSION = "0.5.2";                   // compiler version used for gen-c
const T27C_BIN_HASH = "91d90209e3c8f538";       // sha256 of the t27c binary (first 16 hex)
function fileSha(file) {
    try { return execFileSync("shasum", ["-a", "256", file], { encoding: "utf8", timeout: 3000 }).trim().split(/\s+/)[0].slice(0, 16); }
    catch { return "UNKNOWN"; }
}
const POLICY_BIN_HASH = fileSha(POLICY_BIN);    // hash of the ACTUAL executable (not the .h)

// macOS-correct available memory. os.freemem() reports only "free" pages, which
// macOS keeps near zero via file caching; the meaningful metric is memory_pressure's
// "System-wide memory free percentage" (free + reclaimable). Definition is recorded,
// not assumed.
function systemFreePct() {
    try {
        const out = execFileSync("memory_pressure", [], { encoding: "utf8", timeout: 3000 });
        const m = out.match(/System-wide memory free percentage:\s*(\d+)%/);
        if (m) return Number(m[1]);
    } catch { /* fall through */ }
    try {
        const vm = execFileSync("vm_stat", [], { encoding: "utf8", timeout: 3000 });
        const g = (re) => Number((vm.match(re) || [])[1] || 0);
        const avail = g(/Pages free:\s*(\d+)/) + g(/Pages inactive:\s*(\d+)/) + g(/Pages speculative:\s*(\d+)/);
        const totalPages = 16 * 1024 * 1024 * 1024 / 16384; // 16 GB machine, 16 KB pages
        return (avail / totalPages) * 100;
    } catch {
        return -1; // unknown
    }
}

function resourceGuard() {
    const freePct = systemFreePct();
    return { blocked: freePct >= 0 && freePct < STOP_FREE_PCT, free_pct: Math.round(freePct * 10) / 10 };
}

// -- Single-active gate + cancellation (state machine in .t27 cancel_state) --
const CANCEL_BIN = process.env.T27_LAGGER_CANCEL_BIN
    || "/Users/playra/.t27os/bin/cancel_bin";
const E_START = 0, E_CANCEL = 1, E_ABORT_CONFIRMED = 2, E_STOP_CONFIRMED = 3, E_FINISH_OK = 4, E_RESUME = 5;
let slotState = 0; // S_IDLE
let currentJobId = 0;            // increments each accepted request (== generation)
let stopConfirmed = false;       // true after a valid confirm-stop for the current job
let lastConfirmBasis = null;     // OPERATOR_CONFIRMED_STOP (BACKEND_STOP_OBSERVED not wired)
function loadAdminToken() {
    if (process.env.T27_LAGGER_ADMIN_TOKEN) return process.env.T27_LAGGER_ADMIN_TOKEN;
    try { return (execFileSync("cat", [os.homedir() + "/.t27os/admin-token"], { encoding: "utf8", timeout: 1000 }).trim()); }
    catch { return ""; }
}
const TEST_TOKEN = "test-token-123";
const ADMIN_TOKEN = loadAdminToken();
// admin enabled only with a non-empty, non-test token
const ADMIN_ENABLED = ADMIN_TOKEN !== "" && ADMIN_TOKEN !== TEST_TOKEN;

function transition(event) {
    try {
        const out = execFileSync(CANCEL_BIN, [String(slotState), String(event)],
            { encoding: "utf8", timeout: 1000, maxBuffer: 128 }).trim();
        slotState = Number(out);
        if (![0, 1, 2, 3, 4, 5].includes(slotState)) slotState = 5; // S_PAUSED
    } catch {
        slotState = 5; // S_PAUSED (fail-closed)
    }
    return slotState;
}

const server = http.createServer(async (req, res) => {
    if (req.method === "GET" && req.url === "/health") {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
            lagger: "up",
            mode: "single-backend",
            port: PORT,
            active: { id: ACTIVE.id, endpoint: ACTIVE.endpoint, max_tokens: ACTIVE.max_tokens, temperature: ACTIVE.temperature },
            disabled: DISABLED,
            paid: PAID_ENABLED ? "enabled" : "disabled",
            paid_models: PAID_ENABLED ? [] : PAID_DISABLED,
        }));
        return;
    }

    // Recovery after cancel. Access is token-gated and bound to the CURRENT
    // job_id/generation; localhost alone is NOT authority. The .t27 state
    // machine decides the transition; the adapter only checks access + carries
    // the basis into the receipt. OPERATOR_CONFIRMED_STOP is what a confirm
    // asserts, NOT proof the backend stopped (BACKEND_STOP_OBSERVED is unwired).
    if (req.method === "POST" && (req.url === "/admin/confirm-stop" || req.url === "/admin/resume")) {
        const auth = req.headers["x-t27-admin-token"] || "";
        if (!ADMIN_ENABLED) {
            res.writeHead(503, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "ADMIN_DISABLED" }));
            return;
        }
        if (auth !== ADMIN_TOKEN) {
            res.writeHead(403, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "FORBIDDEN", reason: "admin token missing or wrong" }));
            return;
        }
        // job id travels in a header (the admin path precedes the body reader).
        const jobId = Number(req.headers["x-t27-job-id"]);
        if (!Number.isInteger(jobId) || jobId !== currentJobId) {
            res.writeHead(409, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "STALE_OR_FOREIGN_JOB", expected_job_id: currentJobId, got: req.headers["x-t27-job-id"] }));
            return;
        }
        if (req.url === "/admin/confirm-stop") {
            if (stopConfirmed) {
                res.writeHead(409, { "Content-Type": "application/json" });
                res.end(JSON.stringify({ error: "ALREADY_CONFIRMED", job_id: currentJobId }));
                return;
            }
            const s = transition(E_STOP_CONFIRMED);
            stopConfirmed = true;
            lastConfirmBasis = "OPERATOR_CONFIRMED_STOP";
            res.writeHead(200, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ slot_state: s, job_id: currentJobId, basis: lastConfirmBasis }));
            return;
        }
        // resume
        if (!stopConfirmed) {
            res.writeHead(409, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "RESUME_BEFORE_CONFIRM", job_id: currentJobId }));
            return;
        }
        const s = transition(E_RESUME);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ slot_state: s, job_id: currentJobId, basis: lastConfirmBasis }));
        return;
    }

    if (req.method === "GET" && (req.url === "/v1/models" || req.url === "/models")) {
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({
            object: "list",
            data: [{ id: ACTIVE.id, object: "model", owned_by: "t27-lagger-active" }],
        }));
        return;
    }

    if (req.method !== "POST" || !req.url.startsWith("/v1/chat/completions")) {
        res.writeHead(404);
        res.end('{"error":"post /v1/chat/completions"}');
        return;
    }

    // single-active gate: one active upstream per process, no queue, no retry.
    if (slotState !== 0) {
        res.writeHead(429, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: "BUSY", slot_state: slotState }));
        return;
    }

    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
        let parsed;
        try { parsed = JSON.parse(body); } catch {
            res.writeHead(400); res.end('{"error":"bad json"}'); return;
        }

        const requestedModel = parsed.model || "(none)";
        const streamRequested = parsed.stream === true;
        const t0 = Date.now();

        // Forward to the single active backend. Client-provided generation
        // params pass through unchanged; defaults fill only when absent.
        const fwd = { ...parsed, model: ACTIVE.id };
        if (fwd.max_tokens == null) fwd.max_tokens = ACTIVE.max_tokens;
        if (fwd.temperature == null) fwd.temperature = ACTIVE.temperature;

        // PREFLIGHT + RESOURCE GUARD -- both BEFORE any upstream call.
        const pf = preflight(fwd);
        if (pf.blocked) {
            const errName = pf.policy_error ? "POLICY_CALL_FAILED"
                : (pf.decision === 2 ? "INVALID_INPUT" : "BLOCKED_CONTEXT");
            const status = pf.policy_error ? 503 : (pf.decision === 2 ? 400 : 413);
            console.log(`[lagger] ${new Date().toISOString()} BLOCK ${errName} input_est=${pf.input_tokens} avail_output=${pf.available_output} policy_err=${pf.policy_error || ""}`);
            res.writeHead(status, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: errName, ...pf, policy_process_starts: policyProcessStarts, upstream_calls: 0 }));
            return;
        }
        const rg = resourceGuard();
        if (rg.blocked) {
            console.log(`[lagger] ${new Date().toISOString()} BLOCK RESOURCE free_pct=${rg.free_pct} resume=${RESUME_FREE_PCT}`);
            res.writeHead(503, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: "WAIT_RESOURCE", ...rg, resume_free_pct: RESUME_FREE_PCT, upstream_calls: 0 }));
            return;
        }
        // Clamp the output ceiling to the reserved room (LOGGED in diag, not silent).
        if (fwd.max_tokens > pf.effective_output) {
            fwd.max_tokens = pf.effective_output;
        }

        // Claim the slot (IDLE -> IN_FLIGHT) and arm cancellation: client
        // disconnect or deadline requests CANCEL and aborts the upstream.
        transition(E_START);
        currentJobId += 1;
        stopConfirmed = false;
        lastConfirmBasis = null;
        const ac = new AbortController();
        let cancelRequested = false;
        const doCancel = () => {
            if (!cancelRequested) { cancelRequested = true; transition(E_CANCEL); ac.abort(); }
        };
        // Only a REAL early disconnect aborts: req.on("close") also fires after
        // the body is read, so gate on the response not yet being finished.
        res.on("close", () => { if (!res.writableEnded) doCancel(); });
        const deadline = setTimeout(doCancel, TIMEOUT_MS); // deadline

        const r = await post(ACTIVE.url, {}, fwd, ac.signal);
        clearTimeout(deadline);
        if (cancelRequested) { transition(E_ABORT_CONFIRMED); }
        else { transition(E_FINISH_OK); }                 // normal completion -> IDLE
        const elapsed = Date.now() - t0;
        const s = summarize(r, streamRequested);

        const diag = {
            requested: requestedModel,
            served: ACTIVE.id,
            stream: streamRequested,
            max_tokens: fwd.max_tokens,
            status: r.status,
            finish_reason: s.finish_reason,
            fragments: s.fragments,
            content_len: s.content_len,
            reasoning_len: s.reasoning_len,
            elapsed_ms: elapsed,
            input_tokens_est: pf.input_tokens,
            input_method: pf.method,
            effective_output: pf.effective_output,
            policy_decision: pf.decision,
            policy_source_hash: POLICY_SOURCE_HASH,
            policy_bin_hash: POLICY_BIN_HASH,
            t27c_version: T27C_VERSION,
            policy_error: pf.policy_error || null,
            policy_cache: pf.cache || null,
            policy_cache_hits: policyCacheHits,
            policy_process_starts: policyProcessStarts,
            slot_state: slotState,
            free_pct: rg.free_pct,
        };

        if (r.status !== 200) {
            // Fail CLOSED: no fallback, no retry loop, no silent success.
            console.log(`[lagger] ${new Date().toISOString()} FAIL ${JSON.stringify(diag)}`);
            res.writeHead(503, { "Content-Type": "application/json" });
            res.end(JSON.stringify({
                error: "ladder exhausted (single-backend)",
                active_backend: ACTIVE.id,
                upstream_status: r.status,
                upstream_body: r.body.slice(0, 400),
                diag,
            }));
            return;
        }

        console.log(`[lagger] ${new Date().toISOString()} OK ${JSON.stringify(diag)}`);
        const headers = { "Content-Type": r.body.startsWith("data:") ? "text/event-stream" : "application/json" };
        headers["x-t27-lagger-input-tokens"] = String(pf.input_tokens);
        headers["x-t27-lagger-effective-output"] = String(pf.effective_output);
        headers["x-t27-lagger-served-model"] = ACTIVE.id;
        headers["x-t27-lagger-requested-model"] = requestedModel;
        headers["x-t27-lagger-finish-reason"] = s.finish_reason;
        if (s.warning) headers["x-t27-lagger-warning"] = s.warning;
        res.writeHead(200, headers);
        res.end(r.body);
    });
});

server.listen(PORT, "127.0.0.1", () => {
    console.log(`[lagger] listening on 127.0.0.1:${PORT} -- mode=single-backend active=${ACTIVE.id} paid=disabled`);
});
