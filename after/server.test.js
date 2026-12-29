const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createServer } = require('./server');

function request(port, { method, path, body, headers = {} }) {
  return new Promise((resolve, reject) => {
    const data = body ? JSON.stringify(body) : undefined;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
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

async function withServer(fn) {
  const server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  try {
    await fn(port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('POST /users returns success envelope and X-Request-Id', async () => {
  await withServer(async (port) => {
    const res = await request(port, {
      method: 'POST',
      path: '/users',
      body: { name: 'Ada', email: 'ada@example.com' },
    });

    assert.equal(res.status, 201);
    assert.equal(typeof res.headers['x-request-id'], 'string');
    assert.ok(res.headers['x-request-id'].length > 0);

    assert.equal(typeof res.body, 'object');
    assert.ok(res.body.data, 'missing data envelope');
    assert.ok(res.body.meta, 'missing meta envelope');
    assert.equal(res.body.meta.requestId, res.headers['x-request-id']);
    assert.equal(res.body.data.name, 'Ada');
    assert.equal(res.body.data.email, 'ada@example.com');
    assert.equal(typeof res.body.data.id, 'string');
  });
});

test('POST /users rejects missing name with 400 VALIDATION_ERROR', async () => {
  await withServer(async (port) => {
    const res = await request(port, {
      method: 'POST',
      path: '/users',
      body: { email: 'ada@example.com' },
    });

    assert.equal(res.status, 400);
    assert.deepEqual(res.body, { error: 'Invalid request payload', code: 'VALIDATION_ERROR' });
    assert.equal(typeof res.headers['x-request-id'], 'string');
  });
});

test('GET /users/:id returns success envelope and X-Request-Id', async () => {
  await withServer(async (port) => {
    const created = await request(port, {
      method: 'POST',
      path: '/users',
      body: { name: 'Grace', email: 'grace@example.com' },
    });
    const res = await request(port, {
      method: 'GET',
      path: `/users/${created.body.data.id}`,
    });

    assert.equal(res.status, 200);
    assert.equal(typeof res.headers['x-request-id'], 'string');
    assert.equal(res.body.meta.requestId, res.headers['x-request-id']);
    assert.deepEqual(res.body.data, created.body.data);
  });
});

test('GET /users/:id returns 404 NOT_FOUND for unknown id', async () => {
  await withServer(async (port) => {
    const res = await request(port, {
      method: 'GET',
      path: '/users/does-not-exist',
    });

    assert.equal(res.status, 404);
    assert.deepEqual(res.body, { error: 'User not found', code: 'NOT_FOUND' });
    assert.equal(typeof res.headers['x-request-id'], 'string');
  });
});
