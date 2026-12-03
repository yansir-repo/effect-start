# ADR 0013 — The chat agent is a Think Durable Object whose tools are the RPC

Status: accepted
Trigger: the template should show an agent next to the board: tasks managed in plain language, with the same owner scoping, CAS and typed failures as the UI's writes.
Rule: [AGENTS.md › Boundaries](../../AGENTS.md) · code: `src/server.ts`, `src/core/server/agent.ts`, `src/app/server/chat-agent.ts`, `src/app/server/scripted-model.ts`, `src/tasks/server/agent-tools.ts`, `src/tasks/web/ChatPane.tsx`, `src/routes/chat.tsx` · enforced: `scripts/worker-smoke.mjs` (the chat socket on the built Worker), `src/core/server/agent.test.ts`, `src/tasks/server/agent-tools.test.ts`, `scripts/e2e/chat.spec.ts`, `scripts/bundle-budget.mjs`, `src/upstream-ledger.test.ts`

## Decision

**One `ChatAgent` (a `@cloudflare/think` `Think`) per user; its tools are `TasksRpcs`, run in-process.**

- **Transport is Think's.** The browser speaks Think's WebSocket chat protocol (`useAgentChat`, `@cloudflare/think/react`) on `/agents/chat-agent/me`. The RPC is still the only *data* endpoint: the agent reads and writes tasks only through the tools below, and the board still reads only `ListTasks`.
- **The conversation is owned by construction.** The Worker entry (`src/server.ts`) answers `/agents/*` itself, before Start: it runs `gate(request)` (the same verdict as every route), refuses a WebSocket upgrade or an unsafe method whose `Origin` is not this origin (403), and routes only `me` or the user's own conversation name, which it rewrites to that name (`routeAgent`, `src/core/server/agent.ts`); anything else is 404. The name is SHA-256 of the owner, so no email is in a URL or a log, and a client never names an object it does not own. Before each request the Worker hands the object its owner (`ChatAgent.claim`): the object accepts only the owner it is named after and keeps it in its own storage, so a turn recovered after a restart still runs its tools for that owner, and an object nobody claimed has no user (its tools are refused as `AccessDenied`).
- **Tools are the RPC.** `src/tasks/server/agent-tools.ts` turns each `TasksRpcs` call into an AI SDK tool whose input schema is the payload's JSON Schema (`Schema.toJsonSchemaDocument`), decoded with the same JSON codec (`Schema.toCodecJson`), and whose `execute` is `runRpc(owner, …)`: the handlers, owner scoping, CAS, `rpc.<Tag>` spans and typed failures of the HTTP route. A typed failure (`TaskConflict`, `TaskLocked`, …) and refused input are the tool's answer, not an exception, so the model can read again and retry. Writes carry `expectedVersion` from the model's last read; a create's `commandId` is the AI SDK's `toolCallId`, so a recovered tool call writes once. The tool names are `src/tasks/shared/agent-tools.ts`, which the browser reads too.
- **Think owns the turn.** Turns here are a few tool calls (`maxSteps` 8); the writes are already guarded by CAS and idempotency keys, so a cut or repeated turn cannot corrupt the board. Workspace tools, skills, MCP and sub-agents are not exposed (`activeTools` is the task tools).
- **The model is Workers AI** (`env.AI`, no key), named per target in `TARGETS` (`chatModel`, the `CHAT_MODEL` binding). `vp dev`, the built-Worker smoke and the local E2E run `src/app/server/scripted-model.ts`: a deterministic `LanguageModelV4` that reads the same sentences a real model reads. It changes the words only; the agent, its tools, the RPC and the owner's checks are the same, so it is not an auth bypass. `vp dev` has no `AI` binding and needs no Cloudflare credentials; `CHAT_LIVE=1 vp dev` runs the target's model through a remote `AI` binding (Workers AI has no local simulator; the account `cf login` holds pays for it), for trying the assistant in plain language. The smoke and the E2E's determinism never depend on it. The E2E asserts the server's state (the board, a row's version), never a reply's wording, so the same tests hold whichever model a target runs.
- **The browser runs no Effect** (ADR 0011): the assistant (`ChatPane`) imports Think's client and the AI SDK's React hook only, and loads after hydration in its own chunk (83 KB gzip), so it is in no route's first load: `/chat` is 164.9 KB of a 171 KB budget, `/` 164.4 (the nav link). The client-bundle check keeps `effect` out.
- **The board follows the agent.** When a turn ends live (`useAgentChat`'s `onTurnEnd`, not a replay), the route reloads (`router.invalidate({ sync: true })`) and the other tabs are told on `tasks-channel`, the same path as a UI write. Every turn that ends reloads, not only those that wrote: a reload is one `ListTasks` and cannot miss a write. Nothing is optimistic.

## Consequences

- No new executable edge: the Durable Object runs its Effect programs through `runtime.ts` (`runRequest`, `runRpc`), the one `Effect.run*` site. The agent route's native `Response`s are an `allowedAdapters` entry (`src/core/server/agent.ts`), like the sign-in routes; the security headers moved to `src/core/server/security-headers.ts`, shared by Start's middleware and the agent route.
- The conversation lives in the object's own SQLite, not in D1. An account deletion (none exists yet) must delete the object's storage too.
- A deploy restarts the object; a turn in flight is recovered by Think (durable chat recovery). Short turns make that rare; the writes it may repeat are idempotent.
- Telemetry carries no message, tool input or output (the existing telemetry rule).

## Versions and upstream defects

Built on agents 0.34.1 / think 0.24.0, pinned; staging and production wait for agents 0.35 / think 0.25 (cloudflare/agents PR 2929), which orders a message sent during a turn after it. Every workaround is an entry in `upstream-ledger.json`, held by `src/upstream-ledger.test.ts` (it fails when the installed version ships the fix):

- `just-bash` is resolved to a stub (`src/app/server/no-just-bash.ts`): Think imports a skill runner that imports it at the top level (cloudflare/agents issue 2842).
- The E2E takes chat turns one at a time: on agents 0.34 two users' tabs, or two tests, sending at once interleave their messages in the one conversation. This is also the product's behavior for one user writing from two tabs at once until 0.35.

Known, with no workaround here: a tab that reconnects mid-turn gets no transcript over the socket (cloudflare/agents issue 3547; `useAgentChat`'s HTTP history covers a first load); a provider stream that ends without a finish chunk reads as a completed turn (issue 2704); workerd's native `pipeThrough` keeps memory per chunk (cloudflare/workerd issue 9002), bounded here by `maxSteps`.

## Alternatives rejected

- **The platform owns the turn** (a turn log and driver, as the zeroY platform does): needed when turns are long or their outcome must be settled once (billing, publishing). Neither holds for a task assistant; it would be the largest part of this feature.
- **Sub-agents or agent tools**: most open upstream defects are there (cloudflare/agents#3548, #3549, #3550).
- **Our own chat transport over the RPC** (SSE or polling): reimplements streaming, resume and multi-tab broadcast that Think already ships.
- **A conversation per tab or per E2E test**: one per user is the product (the transcript is the user's); the E2E clears it before every run (`global-setup.ts`) and asserts only on its own rows.
- **A conversation id chosen by the client, authorized per request**: a check that every route must remember; a name derived from the user is one that cannot be wrong.
- **assistant-ui**: another component system beside Panda + Ark (ADR 0005), for a message list.

## Removal condition

A turn regularly needs more than `maxSteps`, or its outcome must be settled exactly once: the platform takes the turn over (a turn log beside the conversation). Several conversations per user: the name becomes the user plus a server-issued id registered in D1, still derived on the server.
