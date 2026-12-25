import http from 'node:http';

const TARGET = 'http://127.0.0.1:3131';
const PORT = 3135;

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const headers = { ...req.headers };
    const hasAuth = Boolean(headers.authorization || headers['x-api-key']);
    const authLen = (headers.authorization || headers['x-api-key'] || '').length;
    console.log(new Date().toISOString(), req.method, req.url, 'auth:', hasAuth, 'authLen:', authLen, 'bodyLen:', body.length);
    // Local loopback router needs no credentials; strip anything the client sent.
    delete headers.authorization;
    delete headers['x-api-key'];
    const url = new URL(req.url, TARGET);
    const upstream = http.request(
      url,
      { method: req.method, headers, path: url.pathname + url.search, timeout: 120000 },
      (up) => {
        res.writeHead(up.statusCode, up.headers);
        up.pipe(res);
      }
    );
    upstream.on('timeout', () => upstream.destroy(new Error('upstream timeout')));
    upstream.on('error', (e) => {
      res.writeHead(502, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'upstream error', detail: String(e) }));
    });
    upstream.write(body);
    upstream.end();
  });
});

server.listen(PORT, '127.0.0.1', () => console.log(`strip-proxy listening on 127.0.0.1:${PORT} -> ${TARGET}`));