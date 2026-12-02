import type { LanguageModel } from "ai";

/**
 * A deterministic model for the targets that must not call a provider: `vp dev`,
 * the built-Worker smoke and the E2E (docs/adr/0013-think-chat-agent.md). It is a
 * model, not a bypass: the agent, its tools, the RPC and the owner's checks run
 * exactly as with Workers AI; only the words are scripted.
 *
 * The script reads the last message, in sentences a real model reads the same way
 * (the E2E runs against either, `scripts/e2e/chat.spec.ts`):
 * - a tool's result → one sentence naming the tool and how it ended;
 * - `Create a task titled "<title>"` → `create_task` (due 2099-12-31, medium);
 * - `Mark the task "<title>" as done` → `list_tasks` for the title, then
 *   `toggle_task` on the match, with the version it listed;
 * - `List my tasks` → `list_tasks`;
 * - anything else → a sentence saying what the script understands.
 */

type Part = Record<string, unknown> & { readonly type: string };
type Message = { readonly role: string; readonly content: unknown };

const USAGE = {
  inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
  outputTokens: { total: 0, text: 0, reasoning: 0 },
};

const textParts = (text: string): ReadonlyArray<Part> => [
  { type: "text-start", id: "t" },
  { type: "text-delta", id: "t", delta: text },
  { type: "text-end", id: "t" },
  { type: "finish", usage: USAGE, finishReason: { unified: "stop", raw: "stop" } },
];

const call = (toolName: string, input: unknown, n: number): ReadonlyArray<Part> => [
  {
    type: "tool-call",
    toolCallId: `scripted-${n}-${toolName}`,
    toolName,
    input: JSON.stringify(input),
  },
  { type: "finish", usage: USAGE, finishReason: { unified: "tool-calls", raw: "tool_calls" } },
];

const textOf = (message: Message | undefined): string =>
  Array.isArray(message?.content)
    ? message.content
        .filter((part: Part) => part.type === "text")
        .map((part: Part) => String(part.text))
        .join("")
    : typeof message?.content === "string"
      ? message.content
      : "";

/** The tool results in a tool message: `{ toolName, value }`. */
const resultsOf = (message: Message): ReadonlyArray<{ toolName: string; value: unknown }> =>
  Array.isArray(message.content)
    ? message.content
        .filter((part: Part) => part.type === "tool-result")
        .map((part: Part) => ({
          toolName: String(part.toolName),
          value: (part.output as { value?: unknown } | undefined)?.value,
        }))
    : [];

/** One sentence naming the tool, how it ended and the task it touched (tests read it by title). */
const answerFor = (toolName: string, value: unknown): string => {
  const answer = value as
    | { ok?: boolean; failure?: { _tag: string }; value?: { title?: string } }
    | undefined;
  const title = answer?.value?.title === undefined ? "" : ` "${answer.value.title}"`;
  return answer?.ok === true
    ? `${toolName}: done${title}.`
    : `${toolName}: ${answer?.failure?._tag ?? "refused"}.`;
};

const CREATE = /^create a task titled "([^"]+)"/i;
const DONE = /^mark the task "([^"]+)" as done/i;
const LIST = /^list my tasks/i;

const script = (prompt: ReadonlyArray<Message>): ReadonlyArray<Part> => {
  const last = prompt.at(-1);
  const turn = prompt.length;
  if (last?.role === "tool") {
    const [result] = resultsOf(last);
    const value = result?.value as
      | {
          ok?: boolean;
          value?: { tasks?: ReadonlyArray<{ id: string; version: number; title: string }> };
        }
      | undefined;
    const lastUser = textOf([...prompt].reverse().find((message) => message.role === "user"));
    const done = DONE.exec(lastUser.trim());
    const match =
      result?.toolName === "list_tasks" && done !== null
        ? value?.value?.tasks?.find((task) => task.title === done[1]!.trim())
        : undefined;
    return match === undefined
      ? textParts(answerFor(result?.toolName ?? "tool", result?.value))
      : call("toggle_task", { id: match.id, expectedVersion: match.version }, turn);
  }
  const text = textOf(last).trim();
  const create = CREATE.exec(text);
  if (create !== null)
    return call("create_task", { title: create[1], due: "2099-12-31", priority: "medium" }, turn);
  const done = DONE.exec(text);
  if (done !== null) return call("list_tasks", { q: done[1] }, turn);
  if (LIST.test(text)) return call("list_tasks", {}, turn);
  return textParts(
    'I am a scripted model: say Create a task titled "…", Mark the task "…" as done, or List my tasks.',
  );
};

export const scriptedModel: LanguageModel = {
  specificationVersion: "v4",
  provider: "scripted",
  modelId: "scripted",
  supportedUrls: {},
  doGenerate: () => Promise.reject(Error("the scripted model only streams")),
  doStream: ({ prompt }: { prompt: ReadonlyArray<Message> }) =>
    Promise.resolve({
      stream: new ReadableStream({
        start: (controller) => {
          controller.enqueue({ type: "stream-start", warnings: [] });
          for (const part of script(prompt)) controller.enqueue(part);
          controller.close();
        },
      }),
    }),
} as unknown as LanguageModel;
