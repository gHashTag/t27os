'use strict';
// DSH / pi-ai / OpenAI SDK: SDK timeoutMs is 3600000 ms, but Node's default
// undici headersTimeout is 300000 ms. A queued loopback request can wait longer
// than that for response headers and fails with UND_ERR_HEADERS_TIMEOUT during
// context compaction. Install one process-wide dispatcher at launch instead of
// replacing fetch: Node's built-in fetch resolves the global dispatcher, and
// an explicit per-request dispatcher still wins.
const { setGlobalDispatcher, Agent } = require('/Users/playom/dsh023/node_modules/undici');

const T27_TIMEOUT_MS = 3600000;

if (!globalThis.__T27_FETCH_DISPATCHER__) {
  const dispatcher = new Agent({
    headersTimeout: T27_TIMEOUT_MS,
    bodyTimeout: T27_TIMEOUT_MS,
    connectTimeout: 30000,
    keepAliveTimeout: 60000,
    connections: 64,
  });
  setGlobalDispatcher(dispatcher);
  globalThis.__T27_FETCH_DISPATCHER__ = dispatcher;
}
