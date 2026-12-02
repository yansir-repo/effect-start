# Decisions

`AGENTS.md` states each rule in one sentence; the record here says why it holds and when it stops holding. Rationale lives only here.

Every ADR has: **Status**, **Trigger** (the failure that forced the decision), **Decision**, **Alternatives rejected**, and a **Removal condition** — the observable change after which the decision is superseded by a new ADR, not patched. Numbers are never reused; a superseded ADR stays and says so in its status.

| ADR | Pins |
| --- | --- |
| [0001 Per-request RPC runtime](0001-per-request-rpc-runtime.md) | One request's RPC fibers and D1 binding never serve another request |
| [0002 `/table` is data-only SSR](0002-table-data-only-ssr.md) | Superseded by 0008 |
| [0003 Provenance CSRF](0003-provenance-csrf.md) | `Sec-Fetch-Site` / `Origin` / `Referer`, not a cookie token |
| [0004 Window-count pagination](0004-window-count-pagination.md) | Rows and total come from one statement |
| [0005 Panda CSS + Ark UI](0005-panda-css-ark-ui.md) | Only tokens compile; part names come from Ark's anatomy |
| [0006 Effect spans as log lines](0006-effect-spans-as-log-lines.md) | One telemetry list; Effect spans are logged, not bridged to platform spans |
| [0007 First-load budget](0007-first-load-budget.md) | A route loads only its view; theme is a segment group; assets are immutable |
| [0008 `/table` is fully server-rendered](0008-table-full-ssr.md) | Pages are bounded, so the table renders every row, on the server too |
| [0009 Two builds coexist](0009-two-builds-coexist.md) | Stale documents and contracts reload once; migrations are expand/contract, proven on the previous build |
| [0010 Staging gate](0010-staging-gate.md) | One build; staging deploy + E2E before production, from GitHub Actions |
| [0011 Effect stays on the server](0011-effect-stays-on-the-server.md) | The server is the only decoder; no optimistic state; plain browser rules proven equal to the schemas |
| [0012 Better Auth](0012-better-auth.md) | Google sign-in, sessions in D1, one allowlist checked at sign-in and on every request; no bypass |
| [0013 Think chat agent](0013-think-chat-agent.md) | One conversation per user, owned by construction; its tools are the RPC; the assistant is in no first load |

## Generated (do not edit)

- [`../rpc-contract.md`](../rpc-contract.md) / `.json` — `vp run contract:update`
- [`../form.aria.yml`](../form.aria.yml) — `UPDATE_ARIA=1 vp run e2e`
