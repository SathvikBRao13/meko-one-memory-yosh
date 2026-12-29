const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createServer } = require('./server.js');

function startServer() {
  const server = createServer();
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({ server, port });
    });
  });
}

function request(port, { method, path, body, headers = {} }) {
  return new Promise((resolve, reject) => {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => (raw += chunk));
        res.on('end', () => {
          let parsed = null;
          try {
            parsed = raw ? JSON.parse(raw) : null;
          } catch {
            parsed = raw;
          }
          resolve({ status: res.statusCode, headers: res.headers, body: parsed, raw });
        });
      }
    );
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

test('POST /users creates a user and returns 201', async (t) => {
  const { server, port } = await startServer();
  t.after(() => server.close());

  const res = await request(port, {
    method: 'POST',
    path: '/users',
    body: { name: 'Alice', email: 'alice@example.com' },
  });

  assert.equal(res.status, 201);
  assert.equal(res.body.user.name, 'Alice');
  assert.equal(res.body.user.email, 'alice@example.com');
  assert.equal(typeof res.body.user.id, 'number');
});

test('POST /users rejects missing fields with 400', async (t) => {
  const { server, port } = await startServer();
  t.after(() => server.close());

  const res = await request(port, {
    method: 'POST',
    path: '/users',
    body: { name: 'Alice' },
  });

  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'name and email are required');
});

test('POST /users rejects invalid email with 400', async (t) => {
  const { server, port } = await startServer();
  t.after(() => server.close());

  const res = await request(port, {
    method: 'POST',
    path: '/users',
    body: { name: 'Alice', email: 'not-an-email' },
  });

  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'email must be a valid email address');
});

test('POST /users rejects invalid JSON with 400', async (t) => {
  const { server, port } = await startServer();
  t.after(() => server.close());

  const res = await new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: '/users',
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': 5 },
      },
      (response) => {
        let raw = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => (raw += chunk));
        response.on('end', () => {
          let parsed;
          try { parsed = JSON.parse(raw); } catch { parsed = raw; }
          resolve({ status: response.statusCode, body: parsed });
        });
      }
    );
    req.on('error', reject);
    req.write('{bad}');
    req.end();
  });

  assert.equal(res.status, 400);
  assert.equal(res.body.error, 'invalid JSON body');
});

test('non-POST /users returns 405', async (t) => {
  const { server, port } = await startServer();
  t.after(() => server.close());

  const res = await request(port, { method: 'GET', path: '/users' });
  assert.equal(res.status, 405);
  assert.equal(res.body.error, 'method not allowed');
});

test('unknown route returns 404', async (t) => {
  const { server, port } = await startServer();
  t.after(() => server.close());

  const res = await request(port, { method: 'POST', path: '/nope', body: { name: 'A', email: 'a@b.com' } });
  assert.equal(res.status, 404);
  assert.equal(res.body.error, 'not found');
});
