import { jsonSchema, tool, type Tool, type ToolSet } from "ai";
import { Effect, Schema } from "effect";
import type { RpcClient } from "effect/rpc";
import type { TasksRpcs } from "../shared/rpc.ts";
import type { TaskTool } from "../shared/agent-tools.ts";
import {
  CreateTaskInput,
  DeleteTaskInput,
  SetTaskLockedInput,
  TaskFilter,
  ToggleTaskInput,
} from "../shared/tasks.ts";

/**
 * The chat agent's tools are the tasks RPC (docs/adr/0013-think-chat-agent.md).
 *
 * Each tool is one `TasksRpcs` call. The model sees the payload's JSON Schema
 * (the JSON codec's: an absent optional field may be `null`), and its input is
 * decoded with that same codec, so the server stays the only decoder. The call
 * runs through `run`, which the composition gives the conversation's owner
 * (`runRpc`): the handlers, owner scoping, CAS and `rpc.<Tag>` spans of the HTTP
 * route. A typed failure is the tool's answer, not an exception, so the model
 * can read the board again and retry with the current version.
 */

export type Client = RpcClient.FromGroup<typeof TasksRpcs>;

/** Runs one RPC call for the conversation's owner. */
export type RunCall = <A>(call: (client: Client) => Effect.Effect<A>) => Promise<A>;

/** What a tool answers. */
export type ToolAnswer =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly failure: { readonly _tag: string; readonly message: string } }
  | { readonly ok: false; readonly invalid: string };

/** A payload schema that decodes without services. */
type Payload = Schema.Top & { readonly DecodingServices: never };

interface Spec<S extends Payload> {
  readonly description: string;
  readonly payload: S;
  /** `toolCallId` is the idempotency key of a create: a re-run call writes once. */
  readonly call: (
    client: Client,
    input: S["Type"],
    toolCallId: string,
  ) => Effect.Effect<unknown, { readonly _tag: string; readonly message: string }>;
}

/** One tool: what the model reads, and its answer as an Effect over the RPC client. */
export interface TaskToolSpec {
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
  readonly answer: (
    input: unknown,
    toolCallId: string,
  ) => (client: Client) => Effect.Effect<ToolAnswer>;
}

const define = <S extends Payload>(spec: Spec<S>): TaskToolSpec => {
  const decode = Schema.decodeUnknownEffect(Schema.toCodecJson(spec.payload));
  return {
    description: spec.description,
    inputSchema: Schema.toJsonSchemaDocument(spec.payload).schema as Record<string, unknown>,
    answer: (input, toolCallId) => (client) =>
      decode(input).pipe(
        Effect.matchEffect({
          onFailure: (issue): Effect.Effect<ToolAnswer> =>
            Effect.succeed({ ok: false, invalid: String(issue) }),
          onSuccess: (decoded) =>
            spec.call(client, decoded as S["Type"], toolCallId).pipe(
              Effect.match({
                onSuccess: (value): ToolAnswer => ({ ok: true, value }),
                onFailure: ({ _tag, message }): ToolAnswer => ({
                  ok: false,
                  failure: { _tag, message },
                }),
              }),
            ),
        }),
      ),
  };
};

export const TASK_TOOL_SPECS: Record<TaskTool, TaskToolSpec> = {
  list_tasks: define({
    description:
      "List the user's tasks, newest last, one page at a time. Filter by status (open, done) and by text in the title (q). Each task carries its id and its version: a write needs both.",
    payload: TaskFilter,
    call: (client, filter) => client.ListTasks(filter),
  }),
  create_task: define({
    description:
      "Create a task. due is a calendar date, YYYY-MM-DD; priority is low, medium or high.",
    payload: CreateTaskInput,
    call: (client, input, toolCallId) => client.CreateTask({ input, commandId: toolCallId }),
  }),
  toggle_task: define({
    description:
      "Mark an open task done, or a done task open. expectedVersion is the task's version from your last read; a TaskConflict means it changed since: list again and retry.",
    payload: ToggleTaskInput,
    call: (client, input) => client.ToggleTask(input),
  }),
  delete_task: define({
    description:
      "Delete a task. expectedVersion is the task's version from your last read. A locked task cannot be deleted.",
    payload: DeleteTaskInput,
    call: (client, input) => client.DeleteTask(input),
  }),
  set_task_locked: define({
    description:
      "Lock or unlock a task (locked: the target state). A locked task cannot be toggled or deleted. expectedVersion is the task's version from your last read.",
    payload: SetTaskLockedInput,
    call: (client, input) => client.SetTaskLocked(input),
  }),
};

/** The AI SDK tools, each answering through `run` (the conversation owner's RPC). */
export const taskTools = (run: RunCall): ToolSet =>
  Object.fromEntries(
    Object.entries(TASK_TOOL_SPECS).map(([name, spec]): [string, Tool] => [
      name,
      tool({
        description: spec.description,
        inputSchema: jsonSchema(spec.inputSchema),
        execute: (input: unknown, { toolCallId }: { readonly toolCallId: string }) =>
          run(spec.answer(input, toolCallId)),
      }),
    ]),
  );
