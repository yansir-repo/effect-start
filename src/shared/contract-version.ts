/**
 * Two builds run at once: during a deploy's propagation, and for as long as a
 * tab keeps the page an older build served. The RPC contract is where that
 * shows up: a client encodes payloads and decodes results with its build's
 * schemas. Every request names its contract; the RPC route refuses another
 * one with `CONTRACT_MISMATCH_STATUS` and its own contract, and the client
 * reloads once to get the server's build (docs/adr/0009-two-builds-coexist.md).
 *
 * A request without the header (a script, the E2E's machine client, the smoke)
 * is not judged: those speak the source contract of their checkout.
 */
export const RPC_CONTRACT: string = __RPC_CONTRACT__;

export const RPC_CONTRACT_HEADER = "x-rpc-contract";

export const CONTRACT_MISMATCH_STATUS = 409;

/**
 * Whether a request's `x-rpc-contract` names another build's contract. A
 * request without the header is not judged. The RPC route turns `true` into
 * a `CONTRACT_MISMATCH_STATUS` response carrying its own contract.
 */
export const speaksOtherContract = (sent: string | null, own: string = RPC_CONTRACT): boolean =>
  sent !== null && sent !== own;
