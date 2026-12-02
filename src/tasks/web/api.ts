import type { TasksRpcs } from "../shared/rpc.ts";
import { rpcClient } from "../../core/web/rpc-client.ts";

/**
 * The browser's typed caller for the tasks contract. `TasksRpcs` is imported
 * as a type: the browser runs no Effect and no schema
 * (docs/adr/0011-effect-stays-on-the-server.md).
 */
export const tasksRpc = rpcClient<typeof TasksRpcs>("/api/rpc");
