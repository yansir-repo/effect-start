# Decisions

`AGENTS.md` states each rule in one sentence; the record here says why it holds and when it stops holding. Rationale lives only here.

Every ADR has: **Status**, **Trigger** (the failure that forced the decision), **Decision**, **Alternatives rejected**, and a **Removal condition** — the observable change after which the decision is superseded by a new ADR, not patched. Numbers are never reused; a superseded ADR stays and says so in its status.

| ADR | Pins |
| --- | --- |
| [0001 Per-request RPC runtime](0001-per-request-rpc-runtime.md) | One request's RPC fibers and D1 binding never serve another request |
| [0002 `/table` is data-only SSR](0002-table-data-only-ssr.md) | Loader on the server, virtualized table on the client |
| [0003 Provenance CSRF](0003-provenance-csrf.md) | `Sec-Fetch-Site` / `Origin` / `Referer`, not a cookie token |
| [0004 Window-count pagination](0004-window-count-pagination.md) | Rows and total come from one statement |

## Generated (do not edit)

- [`../rpc-contract.md`](../rpc-contract.md) / `.json` — `vp run contract:update`
- [`../form.aria.yml`](../form.aria.yml) — `UPDATE_ARIA=1 vp run e2e`
