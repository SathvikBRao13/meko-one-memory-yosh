const http = require('node:http');
const crypto = require('node:crypto');
const { postUser, getUser } = require('./routes/users');

function log(level, event, requestId, extra = {}) {
  // Structured JSON logging; never log secrets/passwords/keys/auth headers/raw secrets.
  const entry = { level, event, requestId, ...extra };
  const line = JSON.stringify(entry);
  if (level === 'error') {
    console.error(line);
  } else {
    console.log(line);
  }
}

function sendJson(res, status, body, requestId) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json',
    'X-Request-Id': requestId,
  });
  res.end(payload);
}

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        resolve({ ok: false, error: 'PAYLOAD_TOO_LARGE' });
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) {
        resolve({ ok: false, error: 'INVALID_JSON' });
        return;
      }
      try {
        resolve({ ok: true, value: JSON.parse(raw) });
      } catch {
        resolve({ ok: false, error: 'INVALID_JSON' });
      }
    });
    req.on('error', () => resolve({ ok: false, error: 'INVALID_JSON' }));
  });
}

function createServer() {
  return http.createServer(async (req, res) => {
    const requestId = crypto.randomUUID();
    try {
      log('info', 'request_received', requestId, { method: req.method, path: req.url });

      if (req.method === 'POST' && req.url === '/users') {
        const bodyResult = await readJsonBody(req);
        if (!bodyResult.ok) {
          log('warn', 'validation_failed', requestId, { reason: bodyResult.error });
          sendJson(res, 400, { error: 'Invalid request payload', code: 'VALIDATION_ERROR' }, requestId);
          return;
        }

        const result = postUser(bodyResult.value);
        if (!result.ok) {
          log('warn', 'validation_failed', requestId, { code: result.code });
          sendJson(res, 400, { error: result.error, code: result.code }, requestId);
          return;
        }

        log('info', 'user_created', requestId, { userId: result.data.id });
        sendJson(res, 201, { data: result.data, meta: { requestId } }, requestId);
        return;
      }

      if (req.method === 'GET' && req.url && req.url.startsWith('/users/')) {
        const id = decodeURIComponent(req.url.slice('/users/'.length));
        const result = getUser(id);
        if (!result.ok) {
          log('warn', 'user_lookup_failed', requestId, { code: result.code, status: result.status });
          sendJson(res, result.status, { error: result.error, code: result.code }, requestId);
          return;
        }

        log('info', 'user_fetched', requestId, { userId: result.data.id });
        sendJson(res, 200, { data: result.data, meta: { requestId } }, requestId);
        return;
      }

      log('warn', 'not_found', requestId, { method: req.method, path: req.url });
      sendJson(res, 404, { error: 'Not found', code: 'NOT_FOUND' }, requestId);
    } catch (err) {
      log('error', 'internal_error', requestId, { message: err && err.message ? err.message : 'unknown' });
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal server error', code: 'INTERNAL_ERROR' }, requestId);
      }
    }
  });
}

if (require.main === module) {
  const port = process.env.PORT ? Number(process.env.PORT) : 3000;
  const server = createServer();
  server.listen(port, () => {
    log('info', 'server_started', crypto.randomUUID(), { port });
  });
}

module.exports = { createServer };
