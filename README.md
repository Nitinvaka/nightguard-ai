# nightguard-ai
An autonomous multi-agent code maintenance system that discovers, prioritizes, fixes and verifies software quality issues overnight.

## Current milestone

The offline demo passes two synthetic findings through deterministic Scout and Strategist tools in an Omega workflow. Tirion generated the handoff functions and their tests. The demo makes no model requests, edits no code and publishes nothing. A decision to approve means a finding qualifies for a patch attempt. It does not certify a fix.

## Run locally

Use Node.js 22.24.0 and npm from the repository root.

    npm ci
    npm run check
    npm run demo

Expect one approved finding and one deferred finding. Run the demo again to see both marked already recorded. The default fixture database is in your home directory under .nightguard/demo.sqlite. Set NIGHTGUARD_HOME to an absolute directory outside the checkout to use another location.

Run `npm run api` and `npm run dashboard` in separate terminals after building. Open the local address printed by Vite. Its development server proxies /api/demo to the loopback API on port 4317. Use the same NIGHTGUARD_HOME for the demo and API.

## Workspace map

- apps/worker runs the offline Omega workflow.
- packages/contracts validates findings and summaries with Zod.
- packages/storage deduplicates decisions by repository, baseline and issue key.
- apps/api exposes health and read-only fixture counts.
- apps/dashboard shows the fixture summary and distinguishes disconnected roles.

The fixture supplies the boolean type flag. Live source verification, SonarQube ingestion, Engineer, Guardian and durable workflow recovery are pending. Node 22 may warn about experimental SQLite support. Omega may warn that replay repeats tool calls. Both demo tools are pure and the final SQLite insert is idempotent. This is not a crash recovery test.
