# Multi-Agent Dual-Core Orchestration, Zero-Copy Bus & Adversarial Audit Hub

[English](README.md) | [简体中文](README.zh-CN.md)

> **Privacy Statement**: All OAuth secrets, Feishu chat/app IDs, webhook tokens, and local credential paths have been redacted. This repository publishes **13 real, sanitized production orchestration modules, Node.js ESM bridge services, Python watchdogs, and multi-agent audit protocols**.

![Multi-Agent Orchestration Topology](docs/screenshots/01-multi-agent-topology.png)

---

## 1. Problem Solved: Orchestrating Multiple AI Agents Without Context Drift or Silent Bugs

Running a single LLM agent hits three hard ceilings in real production workflows: **(1) Quota/Rate-Limit Exhaustion**, **(2) Cloud-vs-Local Execution Split** (cloud planners cannot touch local files/browsers/daemons, while local runners lose macro context), and **(3) Self-Confirmation Bias** (an agent grading its own backtest or payment code misses subtle lookahead or concurrency bugs).

This hub solves all three with a **Four-Layer Multi-Agent Architecture**:

```mermaid
flowchart TB
    U["Human Principal (Single Natural-Language Entry)"] --> C["Cloud Brain Agent (Strategy, Architecture & 2nd-Pass Adversarial Review)"]
    C <--> BUS["Zero-Copy Shared State Bus (Master Task Ledger + Isolated Task-ID Specs: T01, T02...)"]
    BUS <--> L["Local Execution Core (Antigravity + Codex + CLI + Browser CDP :9222)"]
    L <--> FB["Feishu Real-Time Agent Bridge (60s Recorder, Token-Keeper, Signal Emitter)"]
    L <--> LD["45 macOS LaunchAgents (Quant, Market Radar, App Store Monitor, Proxy Watchdog)"]
```

---

## 2. Core Orchestration Mechanisms

### 2.1 Zero-Copy Dual-Core State Machine
- **Task-ID Isolation**: Every new request receives an immutable Task ID (`T01`, `T02`, ...) with its own spec file inside `in-progress/`, preventing parallel agent sessions from overwriting shared context.
- **Deterministic Lifecycle Transitions**:
  - `PENDING` → picked up by Local Execution Agent
  - `HUMAN_APPROVAL` → hard stop on real money, destructive deletes, or captcha/2FA
  - `QUOTA_PAUSE` → clean checkpoint so a secondary model/engine resumes with zero lost work
  - `READY_FOR_AUDIT` → triggers independent 2nd-pass review by the Cloud Brain Agent
  - `ARCHIVED` → verified output moved to archive + concise plain-language brief to user

### 2.2 Adversarial Red-Team Dual-Audit Gate (`protocols/ADVERSARIAL_AUDIT_PROTOCOL.md`)
- Builder Agent and Reviewer Agent are strictly separated.
- **Real Production Save**: When an earlier quant backtest reported `t = +1.96`, the independent adversarial reviewer audited line-by-line and caught **same-minute signal lookahead** plus **unmodeled conditional sell orders** — forcing a clean v2.4 rewrite with `25/25` regression tests and honest `t = +1.78 / p = 0.136` reporting.

### 2.3 Real-Time Feishu Agent Bridge (`bridge/src/*.mjs`)
- **`agent.mjs` & `signals.mjs`**: Continuous 60-second message ingestion, semantic signal parsing, and structured JSONL emission for downstream Python trading/alert engines.
- **`token-keeper.mjs` & `guard.mjs`**: Automated OAuth token refresh daemon + silent-failure alerting when APIs or local proxies drop.
- **`digest.mjs` & `archive.mjs`**: Hourly, daily, and weekly automated Markdown digest synthesis with deduplication cursors.
- **`orchestrator/agent_daemon.py`**: Python background agent daemon bridging local queues and automated job execution.

### 2.4 Quota-Balancing & 45-Service Launchd Topology
- Splits workloads cleanly across **Cloud Planning/Audit**, **Local Coding/Testing**, and **CLI Fallback**, keeping continuous unattended execution across **45 macOS `launchd` services** (10 Feishu bridge, 13 A-share quant, 6 App Store monitors, 1 full-market radar, 2 US trading/proxy watchdogs, 7 agent queue daemons) with atomic `.tmp + replace` writes and `0600` secret isolation.

---

## 3. Repository Structure (13 Real Sanitized Files)

```text
multi-agent-orchestration-hub/
├── bridge/
│   ├── src/
│   │   ├── agent.mjs             # Core Feishu agent dispatcher
│   │   ├── signals.mjs           # Structured JSONL signal emitter
│   │   ├── guard.mjs             # Health & silent-failure guard
│   │   ├── digest.mjs            # Hourly / daily / weekly digest builder
│   │   ├── archive.mjs           # Deduplicated message archiver
│   │   ├── filters.mjs           # Noise & duplicate filtering pipeline
│   │   ├── token-keeper.mjs      # OAuth token auto-refresh daemon
│   │   └── notify.mjs            # Multi-channel alert notifier
│   ├── tools/recorder_loop.py    # 60s resilient Python recorder loop
│   └── health_check.py           # End-to-end bridge liveness probe
├── orchestrator/
│   └── agent_daemon.py           # Multi-agent task queue daemon
├── protocols/
│   ├── AGENT_PROTOCOL.md         # Multi-agent collaboration contract
│   └── ADVERSARIAL_AUDIT_PROTOCOL.md # Independent red-team review checklist
└── docs/screenshots/
    └── 01-multi-agent-topology.png
```
