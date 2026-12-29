const http = require('node:http');

const users = [];
let nextId = 1;

function log(message, meta = {}) {
  const extra = Object.keys(meta).length ? ` ${JSON.stringify(meta)}` : '';
  console.log(`[${new Date().toISOString()}] ${message}${extra}`);
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.setEncoding('utf8');
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error('body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function validateUser(body) {
  if (!body || typeof body.name !== 'string' || typeof body.email !== 'string' || !body.name.trim() || !body.email.trim()) {
    return 'name and email are required';
  }
  if (!isValidEmail(body.email.trim())) {
    return 'email must be a valid email address';
  }
  return null;
}

function createServer() {
  return http.createServer(async (req, res) => {
    const started = Date.now();
    const method = req.method || 'UNKNOWN';
    const url = req.url || '/';

    const finish = (status, payload) => {
      sendJson(res, status, payload);
      log('request', { method, url, status, ms: Date.now() - started });
    };

    if (url !== '/users') {
      finish(404, { error: 'not found' });
      return;
    }

    if (method !== 'POST') {
      finish(405, { error: 'method not allowed' });
      return;
    }

    let body;
    try {
      body = await readJsonBody(req);
    } catch (err) {
      if (err.message === 'body too large') {
        finish(413, { error: 'request body too large' });
        return;
      }
      finish(400, { error: 'invalid JSON body' });
      return;
    }

    const validationError = validateUser(body);
    if (validationError) {
      finish(400, { error: validationError });
      return;
    }

    const user = {
      id: nextId++,
      name: body.name.trim(),
      email: body.email.trim(),
    };
    users.push(user);
    finish(201, { user });
  });
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const server = createServer();
  server.listen(port, () => {
    log('server listening', { port });
  });
}

module.exports = { createServer, users };
