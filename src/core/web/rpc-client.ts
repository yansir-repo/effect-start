import type { Rpc, RpcGroup } from "effect/rpc";
import {
  CONTRACT_MISMATCH_STATUS,
  RPC_CONTRACT,
  RPC_CONTRACT_HEADER,
} from "../shared/contract-version.ts";
import { reloadForAuth, reloadOnce } from "./reload.ts";

/**
 * The browser's RPC client, whatever the group, without Effect at runtime
 * (docs/adr/0011-effect-stays-on-the-server.md). The group is imported as a
 * type only: payload, success and the typed failure are its schemas' encoded
 * types, checked at compile time; nothing is decoded here, because the server
 * decoded the payload and encoded the result with this build's schemas (a
 * client of another build is refused with 409 before that, ADR 0009).
 *
 * It speaks Effect RPC's HTTP JSON protocol (`RpcSerialization.json`): one
 * `Request` message in, one `Exit` message back. `rpc-client.test.ts` drives
 * it against the real RPC server, so an Effect upgrade that changes the wire
 * fails there, not in the browser.
 */

/** A call's outcome: the success, the RPC's typed failure, or anything else. */
export type RpcResult<A, E> =
  | { readonly _tag: "Success"; readonly value: A }
  | { readonly _tag: "Failure"; readonly error: E }
  | { readonly _tag: "Defect"; readonly message: string };

type Wire<R> =
  R extends Rpc.Rpc<infer _Tag, infer P, infer S, infer E, infer _Middleware, infer _Requires>
    ? {
        readonly payload: P["Encoded"];
        readonly success: S["Encoded"];
        readonly error: E["Encoded"];
      }
    : never;

type Of<G, T extends string> = Wire<Rpc.ExtractTag<RpcGroup.Rpcs<G>, T>>;

/** A typed caller of a group: `call("ListTasks", filter)`. */
export type RpcCaller<G> = <const T extends RpcGroup.Rpcs<G>["_tag"]>(
  tag: T,
  payload: Of<G, T>["payload"],
) => Promise<RpcResult<Of<G, T>["success"], Of<G, T>["error"]>>;

/** Abort a hung call after 15s; a slow or offline network is a `Defect` like any other. */
const TIMEOUT_MS = 15_000;
const FAILED = "The request failed. Please retry.";

/** A page that is going away (a reload) has nothing to settle. */
const never = <A>(): Promise<A> => new Promise<A>(() => {});

const defect = (message: string) => ({ _tag: "Defect", message }) as const;

interface ExitMessage {
  readonly _tag: "Exit";
  readonly exit:
    | { readonly _tag: "Success"; readonly value: unknown }
    | {
        readonly _tag: "Failure";
        readonly cause: ReadonlyArray<{ readonly _tag: string; readonly error?: unknown }>;
      };
}

const isExit = (message: unknown): message is ExitMessage =>
  typeof message === "object" &&
  message !== null &&
  (message as { _tag?: unknown })._tag === "Exit";

/** The one reply to one request: its value, its first typed failure, or a defect. */
const outcome = (messages: unknown): RpcResult<unknown, unknown> => {
  const exit = (Array.isArray(messages) ? messages : [messages]).find(isExit)?.exit;
  if (exit === undefined) return defect(FAILED);
  if (exit._tag === "Success") return { _tag: "Success", value: exit.value };
  const failure = exit.cause.find((reason) => reason._tag === "Fail");
  return failure === undefined ? defect(FAILED) : { _tag: "Failure", error: failure.error };
};

/**
 * A 401 means the session ended: the document reloads so the server can send
 * it to sign-in, and the call never settles (no caller reports an error for a
 * page that is going away). Another build's contract (409) reloads once to
 * get it; if this tab already reloaded for that contract (a deploy still
 * propagating), the refusal is a `Defect` instead of a reload loop.
 */
const reply = (response: Response): Promise<RpcResult<unknown, unknown>> => {
  if (response.status === 401) {
    reloadForAuth();
    return never();
  }
  if (response.status === CONTRACT_MISMATCH_STATUS) {
    const server = response.headers.get(RPC_CONTRACT_HEADER);
    return server !== null && reloadOnce("rpc-contract", server)
      ? never()
      : Promise.resolve(defect("This page is out of date. Reload to continue."));
  }
  return response.ok
    ? response.json().then(outcome, () => defect(FAILED))
    : Promise.resolve(defect(FAILED));
};

/** The caller for a group at `url`. The wire is untyped; the group's types are its contract. */
export const rpcClient = <G>(url: string): RpcCaller<G> =>
  ((tag: string, payload: unknown) =>
    fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", [RPC_CONTRACT_HEADER]: RPC_CONTRACT },
      body: JSON.stringify({ _tag: "Request", id: "0", tag, payload, headers: [] }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }).then(reply, () => defect(FAILED))) as RpcCaller<G>;

/** What to tell the user about a failed call: the typed failure's message, or a generic one. */
export const resultMessage = (result: RpcResult<unknown, unknown>): string | undefined => {
  if (result._tag === "Success") return undefined;
  if (result._tag === "Defect") return result.message;
  const error = result.error;
  return typeof error === "object" && error !== null && "message" in error
    ? String(error.message)
    : FAILED;
};
