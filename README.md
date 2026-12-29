# One Memory, Every Coding Agent — Meko × Gemini (Antigravity) × OpenCode

**Hackathon:** [contextcon.](https://mekodata.ai) by Meko (YugabyteDB)  
**Theme:** `01` — One Memory, Every Coding Agent *(bonus overlap: `07` Auditability & `08` Token Efficiency)*

## The Problem
Every time I start a new project or switch between coding agents (**Gemini / Antigravity** and **OpenCode** via my local `yosh-bridge`), each agent starts from zero — forgetting past engineering standards, repeating mistakes, and forcing me to re-prompt the same rules over and over.

## The Solution
Connect **both** harnesses to **one Meko Context Engine datapack** (`https://mcp.mekodata.ai/mcp`):

```text
You
 │
 ▼
Antigravity (Gemini Helium) ──[ yosh-bridge ]──► OpenCode Build (+ builder / auditor)
            │                                                  │
            └──────────────────► [ Meko ] ◄────────────────────┘
                     Collective Memory (5) · Shared Knowledge (5)
```

- **Agent 1 (Gemini / Antigravity)** saves 5 team standards to Meko → promoted to **Collective Memory** + **Shared Knowledge**.
- **Agent 2 (OpenCode)** builds `POST /users` **blind** (zero rules in the prompt) by pulling all 5 standards live from Meko.
- **Agent 1 (Gemini / Antigravity)** adds `GET /users/:id` following the exact same standards.
- **Review Agent (OpenCode `auditor`)** performs an independent read-only audit comparing `before/` (no Meko) vs `after/` (with Meko).

## Before vs After Results

| Metric | BEFORE (`before/`, no Meko) | AFTER (`after/`, with Meko) |
|---|---|---|
| Team standards followed | **0 / 5** (5 violations) | **5 / 5** (0 violations) |
| Repeated rule prompts needed | **5** | **0** |
| Automated tests (`node --test`) | `6 pass / 0 fail` (wrong contract) | **`4 pass / 0 fail`** (`90.7ms`, verified contract) |
| Live context efficiency (Meko) | Full prompt baseline (~10.0K tokens/query) | **`90% saved`** (~1.0K sent/query) |

See [REVIEW_REPORT.md](./REVIEW_REPORT.md) for the full line-by-line **S1–S5 compliance matrix**.

## Project Structure
```text
meko-demo/
├── before/              # Baseline run WITHOUT Meko (0/5 standards)
│   ├── server.js
│   └── server.test.js
├── after/               # Run WITH Meko (5/5 standards, 2 agents)
│   ├── server.js        # POST /users (OpenCode) + GET /users/:id (Gemini)
│   ├── routes/users.js  # Thin route handlers
│   ├── services/users.js# Validation & in-memory store
│   └── server.test.js   # 4/4 tests passing
├── REVIEW_REPORT.md     # Independent auditor S1–S5 compliance matrix
└── README.md
```

## Automated GitHub Action PR Review Bot
Every Pull Request triggers [`.github/workflows/meko-pr-review.yml`](./.github/workflows/meko-pr-review.yml), which runs [`scripts/meko-review.js`](./scripts/meko-review.js) (zero dependencies, built-in Node.js only):
- Queries **live Meko MCP** (`https://mcp.mekodata.ai/mcp`) using `MEKO_API_KEY` + `MEKO_DATAPACK_ID` from GitHub Secrets.
- Checks changed files against all **5 Meko standards (`S1–S5`)**, citing the exact **Meko Memory ID** for every check.
- Posts an automatic **PASS/FAIL review comment** on the PR and **blocks merge** (exit code `1`) on any violation.
- **💉 Bug Vaccine (`--vaccinate`):** On any failure, automatically writes a negative memory (`BUG VACCINE [S1–S5]`) back to Meko so **one failed PR permanently immunizes every future agent session and repo**.

## Interactive Trace Dashboard (Theme 07 — Show Your Work)
Open [`dashboard/index.html`](./dashboard/index.html) directly in any browser (zero build step) to interactively inspect every standard (`S1–S5`), exact **before vs after** code, **Meko Memory ID**, **agent chain of custody**, **90% live token savings**, and the **0.00 → 0.50 → 0.70 (+ Memory)** Self-learning chart.

Test locally (offline dry-run):
```powershell
node scripts/meko-review.js --dir before --local-only --vaccinate  # 0/5 FAIL + Bug Vaccines
node scripts/meko-review.js --dir after  --local-only              # 5/5 PASS (exit 0)
```

## Run Tests Locally
No `npm install` required (built-in `node:http` and `node:test`):

```powershell
# Baseline (without Meko — 0/5 team standards)
node --test before/server.test.js

# With Meko (5/5 team standards, both agents)
node --test after/server.test.js
```

## Meko Evidence IDs
- **Datapack ID:** `11c8752a-f504-4b64-a61d-61cb533b248e`
- **Collective Memory / Shared Knowledge:** `5 / 5` promoted
- **Writer conversation (Gemini):** `409b87220a934953b9adb34f5ab7ec57`
- **Builder conversation (OpenCode blind `POST /users`):** `0c3614be77c846feb601ebd8d0802612`
- **Auditor session (read-only review):** `ses_d3dda3182ffet6uqXT4ILhJ1e4`

<!-- test PR bot run -->
