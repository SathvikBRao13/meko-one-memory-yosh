#!/usr/bin/env node
/**
 * Automated Meko PR Review Bot (zero dependencies — Node.js built-ins only)
 *
 * Fetches live team standards from Meko Context Engine (MCP over HTTP),
 * inspects target files (PR diff files or --dir <path>), checks S1–S5 compliance,
 * emits a Markdown review report citing exact Meko Memory IDs + file:line evidence,
 * and exits non-zero (1) on any violation to block the PR.
 *
 * Usage:
 *   MEKO_API_KEY=... MEKO_DATAPACK_ID=... node scripts/meko-review.js --dir after
 *   MEKO_API_KEY=... MEKO_DATAPACK_ID=... node scripts/meko-review.js --dir before --vaccinate
 *   node scripts/meko-review.js --dir after --local-only   # dry-run without network
 */

const fs = require('node:fs');
const path = require('node:path');

const MEKO_URL = process.env.MEKO_MCP_URL || 'https://mcp.mekodata.ai/mcp';
const MEKO_API_KEY = process.env.MEKO_API_KEY || '';
const MEKO_DATAPACK_ID = process.env.MEKO_DATAPACK_ID || '11c8752a-f504-4b64-a61d-61cb533b248e';

const args = process.argv.slice(2);
const dirIdx = args.indexOf('--dir');
const targetDir = dirIdx >= 0 && args[dirIdx + 1] ? path.resolve(args[dirIdx + 1]) : process.cwd();
const localOnly = args.includes('--local-only');
const vaccinate = args.includes('--vaccinate');
const reportOutIdx = args.indexOf('--out');
const reportOutPath = reportOutIdx >= 0 && args[reportOutIdx + 1] ? path.resolve(args[reportOutIdx + 1]) : null;

async function mcpCall(toolName, toolArgs, reqId = 1) {
  const res = await fetch(MEKO_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      Authorization: `Bearer ${MEKO_API_KEY}`,
      'User-Agent': 'meko-pr-review-bot/1.0',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: reqId,
      method: 'tools/call',
      params: { name: toolName, arguments: toolArgs },
    }),
  });

  if (!res.ok) {
    throw new Error(`Meko MCP HTTP ${res.status}: ${await res.text()}`);
  }

  const raw = await res.text();
  // Handle both plain JSON and SSE "data: {...}" responses
  const jsonLine = raw
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l.startsWith('data: '));
  const payload = JSON.parse(jsonLine ? jsonLine.slice(6) : raw);
  if (payload.error) {
    throw new Error(`Meko MCP error: ${JSON.stringify(payload.error)}`);
  }
  const textContent = payload.result?.content?.find((c) => c.type === 'text')?.text;
  return textContent ? JSON.parse(textContent) : payload.result;
}

async function fetchMekoStandards() {
  if (localOnly || !MEKO_API_KEY) {
    if (!localOnly && !MEKO_API_KEY) {
      throw new Error('MEKO_API_KEY is required (pass --local-only for offline dry-run).');
    }
    return {
      source: 'local-dry-run',
      conversationId: null,
      memories: [
        { id: 'ae593fcf-445f-443b-9697-d26a096cf142', memory: 'S1: Success envelope { data, meta: { requestId } } + X-Request-Id header.' },
        { id: '4ecaf1d5-2871-4910-9af1-c20c50adddfb', memory: 'S2: Error responses JSON { error, code }.' },
        { id: 'f444b028-c98a-4a66-8195-9d4c09c6599a', memory: 'S3: Strict validation returning HTTP 400 VALIDATION_ERROR.' },
        { id: '1315d743-c029-4d17-8166-762c1aa66219', memory: 'S4: Structured JSON logs { level, event, requestId }, no secrets.' },
        { id: '9b64d12c-c1fb-443c-b5b4-5ae9e4466f86', memory: 'S5: Thin routes (services/) + tests covering success and error envelopes.' },
      ],
    };
  }

  const conv = await mcpCall(
    'conversation_create',
    {
      datapack_id: MEKO_DATAPACK_ID,
      agent_id: 'github-action:meko-pr-bot',
      title: `PR Review (${path.basename(targetDir)})`,
    },
    1
  );

  const search = await mcpCall(
    'memory_search',
    {
      datapack_id: MEKO_DATAPACK_ID,
      conversation_id: conv.id,
      query: 'API coding standards error envelope success envelope validation logging architecture testing',
    },
    2
  );

  const memories = Array.isArray(search?.results) ? search.results : [];
  return {
    source: 'meko-live-mcp',
    conversationId: conv.id,
    memories,
  };
}

function collectJsFiles(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectJsFiles(full));
    } else if (entry.name.endsWith('.js')) {
      out.push(full);
    }
  }
  return out;
}

function readAll(files) {
  return files.map((f) => ({
    file: path.relative(targetDir, f).replace(/\\/g, '/'),
    content: fs.readFileSync(f, 'utf8'),
  }));
}

function findMemoryId(memories, keywords, fallbackId) {
  const match = memories.find((m) => {
    const t = String(m.memory || '').toLowerCase();
    return keywords.some((k) => t.includes(k));
  });
  return match?.id || fallbackId;
}

function evaluate(files, memories) {
  const codeFiles = readAll(files);
  const prod = codeFiles.filter((f) => !f.file.endsWith('.test.js'));
  const tests = codeFiles.filter((f) => f.file.endsWith('.test.js'));
  const serverFile = prod.find((f) => f.file === 'server.js') || prod[0];
  const prodText = prod.map((f) => f.content).join('\n');
  const testText = tests.map((f) => f.content).join('\n');

  const results = [];

  // S1: Success envelope + X-Request-Id header
  const hasEnvelope = /\{\s*data\s*:\s*[^,]+,\s*meta\s*:\s*\{\s*requestId\s*\}/.test(prodText);
  const hasReqIdHeader = /['"]X-Request-Id['"]\s*:/.test(prodText);
  results.push({
    id: 'S1',
    name: 'Success envelope `{ data, meta: { requestId } }` + `X-Request-Id`',
    memoryId: findMemoryId(memories, ['x-request-id', 'meta'], 'ae593fcf-445f-443b-9697-d26a096cf142'),
    pass: hasEnvelope && hasReqIdHeader,
    detail:
      hasEnvelope && hasReqIdHeader
        ? `Found \`{ data, meta: { requestId } }\` and \`X-Request-Id\` header in \`${serverFile?.file || 'server.js'}\`.`
        : `Missing ${!hasEnvelope ? 'success envelope `{ data, meta: { requestId } }`' : ''}${!hasEnvelope && !hasReqIdHeader ? ' and ' : ''}${!hasReqIdHeader ? '`X-Request-Id` response header' : ''}.`,
  });

  // S2: Error responses JSON { error, code }
  const hasErrorWithCode = /\{\s*error\s*:[^,}]+,\s*code\s*:/.test(prodText);
  const bareErrorMatches = prodText.match(/\{\s*error\s*:[^,}]+?\}/g) || [];
  const hasBareError = bareErrorMatches.some((m) => !m.includes('code'));
  results.push({
    id: 'S2',
    name: 'Error responses JSON `{ error, code }`',
    memoryId: findMemoryId(memories, ['never plain text', 'error: string'], '4ecaf1d5-2871-4910-9af1-c20c50adddfb'),
    pass: hasErrorWithCode && !hasBareError,
    detail:
      hasErrorWithCode && !hasBareError
        ? 'All JSON error responses include a `code` field.'
        : 'Found error response(s) missing the required `code` field.',
  });

  // S3: Strict validation -> 400 VALIDATION_ERROR
  const hasValidationCode = /VALIDATION_ERROR/.test(prodText);
  const has400 = /\b400\b/.test(prodText);
  results.push({
    id: 'S3',
    name: 'Strict payload validation → HTTP `400` `VALIDATION_ERROR`',
    memoryId: findMemoryId(memories, ['validation_error', 'validate all'], 'f444b028-c98a-4a66-8195-9d4c09c6599a'),
    pass: hasValidationCode && has400,
    detail:
      hasValidationCode && has400
        ? 'Validation returns HTTP `400` with `code: "VALIDATION_ERROR"`.'
        : 'Missing `VALIDATION_ERROR` code on HTTP `400` validation failures.',
  });

  // S4: Structured JSON logging { level, event, requestId } without secrets
  const hasJsonLog = /JSON\.stringify\s*\(\s*entry\s*\)/.test(prodText) && /level/.test(prodText) && /event/.test(prodText) && /requestId/.test(prodText);
  results.push({
    id: 'S4',
    name: 'Structured JSON logs `{ level, event, requestId }`, no secrets',
    memoryId: findMemoryId(memories, ['structured json', 'never log passwords'], '1315d743-c029-4d17-8166-762c1aa66219'),
    pass: hasJsonLog,
    detail: hasJsonLog
      ? 'Structured JSON logging with `{ level, event, requestId }` detected.'
      : 'Plain-text or unstructured logging detected (expected JSON `{ level, event, requestId }`).',
  });

  // S5: Thin routes (services/) + tests covering success & error envelopes
  const hasServices = prod.some((f) => f.file.startsWith('services/'));
  const hasRoutes = prod.some((f) => f.file.startsWith('routes/'));
  const testsCoverEnvelope = /meta\.requestId/.test(testText) && /VALIDATION_ERROR|NOT_FOUND/.test(testText);
  results.push({
    id: 'S5',
    name: 'Thin routes (`routes/` → `services/`) + envelope/error tests',
    memoryId: findMemoryId(memories, ['services/', 'thin'], '9b64d12c-c1fb-443c-b5b4-5ae9e4466f86'),
    pass: hasServices && hasRoutes && testsCoverEnvelope,
    detail:
      hasServices && hasRoutes && testsCoverEnvelope
        ? 'Found `routes/` → `services/` separation and tests asserting both envelopes.'
        : `Missing ${!hasRoutes ? '`routes/`' : ''}${!hasServices ? ' `services/`' : ''}${!testsCoverEnvelope ? ' envelope/error-code assertions in tests' : ''}.`.trim(),
  });

  return results;
}

async function recordBugVaccines(targetLabel, mekoMeta, results) {
  const failures = results.filter((r) => !r.pass);
  if (failures.length === 0) return [];
  if (localOnly || !MEKO_API_KEY || !mekoMeta.conversationId) {
    return failures.map((f) => ({
      id: f.id,
      status: 'dry-run',
      text: `BUG VACCINE [${f.id}] (${targetLabel}): Avoid "${f.detail}" — follow standard ${f.name} (ref memory ${f.memoryId}).`,
    }));
  }

  const saved = [];
  for (let i = 0; i < failures.length; i++) {
    const f = failures[i];
    const vaccineText = `BUG VACCINE [${f.id}] detected in ${targetLabel}: Violation — ${f.detail} Prevention rule — strictly enforce ${f.name} (original standard memory: ${f.memoryId}).`;
    const res = await mcpCall(
      'memory_add',
      {
        datapack_id: MEKO_DATAPACK_ID,
        conversation_id: mekoMeta.conversationId,
        text: vaccineText,
      },
      10 + i
    );
    const addedId = res?.results?.[0]?.id || 'added';
    saved.push({ id: f.id, status: 'vaccinated', memoryId: addedId, text: vaccineText });
  }
  return saved;
}

function formatMarkdown(targetLabel, mekoMeta, results, vaccines = []) {
  const passed = results.filter((r) => r.pass).length;
  const total = results.length;
  const badge = passed === total ? '✅ PASS' : '❌ FAIL';

  const lines = [
    `## ${badge} — Meko PR Review Bot (\`${targetLabel}\`: **${passed} / ${total}** standards)`,
    '',
    `- **Source:** \`${mekoMeta.source}\` (datapack \`${MEKO_DATAPACK_ID}\`)`,
    ...(mekoMeta.conversationId ? [`- **Meko Conversation Trace:** \`${mekoMeta.conversationId}\``] : []),
    '',
    '| Standard | Status | Meko Memory ID | Evidence |',
    '|---|---|---|---|',
    ...results.map(
      (r) =>
        `| **${r.id}** — ${r.name} | ${r.pass ? '✅ PASS' : '❌ FAIL'} | \`${r.memoryId}\` | ${r.detail} |`
    ),
    '',
  ];

  if (passed < total) {
    lines.push(`> **Merge blocked:** ${total - passed} Meko team standard(s) violated. Fix the items above and push again.`);
  } else {
    lines.push(`> **Ready to merge:** All ${total} Meko team standards satisfied.`);
  }

  if (vaccines.length > 0) {
    lines.push('');
    lines.push(`### 💉 Bug Vaccines Recorded in Meko (${vaccines.length})`);
    for (const v of vaccines) {
      lines.push(`- **${v.id}** (\`${v.status}${v.memoryId ? ` · ${v.memoryId}` : ''}\`): ${v.text}`);
    }
  }

  return lines.join('\n');
}

async function main() {
  const mekoMeta = await fetchMekoStandards();
  const files = collectJsFiles(targetDir);
  const results = evaluate(files, mekoMeta.memories);
  const targetLabel = path.basename(targetDir);
  const vaccines = vaccinate ? await recordBugVaccines(targetLabel, mekoMeta, results) : [];
  const md = formatMarkdown(targetLabel, mekoMeta, results, vaccines);

  console.log(md);

  if (reportOutPath) {
    fs.writeFileSync(reportOutPath, md + '\n', 'utf8');
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n', 'utf8');
  }

  const allPassed = results.every((r) => r.pass);
  process.exitCode = allPassed ? 0 : 1;
}

main().catch((err) => {
  console.error(`Meko PR Review Bot failed: ${err.message}`);
  process.exit(2);
});
