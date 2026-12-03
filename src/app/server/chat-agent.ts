import { Think, type TurnConfig } from "@cloudflare/think";
import type { ToolSet } from "ai";
import { DateTime, Effect } from "effect";
import { conversationName } from "../../core/server/agent.ts";
import type { User } from "../../core/server/user.ts";
import { TASK_TOOLS } from "../../tasks/shared/agent-tools.ts";
import { NEW_TASK_DEFAULTS } from "../../tasks/shared/rules.ts";
import { taskTools } from "../../tasks/server/agent-tools.ts";
import { runRequest, runRpc } from "./runtime.ts";
import { scriptedModel } from "./scripted-model.ts";

/** The key under which the object keeps its owner (the object's own KV). */
const OWNER = "owner";

/** A turn is a few tool calls; the cap also bounds what one turn holds in memory. */
const MAX_STEPS = 8;

const SYSTEM_PROMPT = [
  "You manage the user's task list through the tools; you have no other way to see or change it.",
  "Read before you write: a write needs the task's id and its current version, from list_tasks.",
  "When a write answers TaskConflict, the task changed since you read it: list it again and retry once.",
  "When it answers TaskLocked, tell the user the task is locked; do not unlock it unless asked.",
  "Answer briefly. Never invent tasks, ids or versions.",
].join("\n");

/** Today, and the due date of a new task the user gave none (the create form's default). */
const dates = DateTime.now.pipe(
  Effect.map((now) => ({
    today: DateTime.formatIsoDateUtc(now),
    due: DateTime.formatIsoDateUtc(DateTime.add(now, { days: NEW_TASK_DEFAULTS.dueInDays })),
  })),
);

/**
 * One user's conversation (docs/adr/0013-think-chat-agent.md). Its name is
 * `conversationName(owner)`; the Worker routes only the signed-in user to it
 * and hands it its owner (`claim`) before every request, so a turn, also one
 * recovered after a restart, runs its tools for that owner and nobody else.
 * This class only wires: the model, the prompt and the task tools.
 */
export class ChatAgent extends Think<Cloudflare.Env> {
  override maxSteps = MAX_STEPS;

  /** The target's model; the built-Worker smoke binds `CHAT_MODEL` to "scripted" (`scripts/built-worker.mjs`). */
  override getModel() {
    const model: string = this.env.CHAT_MODEL;
    return model === "scripted" ? scriptedModel : model;
  }

  override getSystemPrompt(): string {
    return SYSTEM_PROMPT;
  }

  override getTools(): ToolSet {
    const owner = this.ctx.storage.kv.get<string>(OWNER);
    const user: User | undefined = owner === undefined ? undefined : { id: owner };
    return taskTools((call) => runRpc(user, call));
  }

  /** Only the task tools (no workspace, skills or MCP), today's date and a new task's defaults. */
  override beforeTurn(): Promise<TurnConfig> {
    return runRequest(dates).then(({ today, due }) => ({
      activeTools: [...TASK_TOOLS],
      instructions: [
        SYSTEM_PROMPT,
        `Today is ${today}.`,
        `A new task the user gives no due date is due ${due}; with no priority it is ${NEW_TASK_DEFAULTS.priority}. Create it with those instead of asking.`,
      ].join("\n"),
    }));
  }

  /**
   * The Worker hands the object its verified owner. True when the owner is the
   * one this object is named after; the first claim records it.
   */
  claim(owner: string): Promise<boolean> {
    return conversationName(owner).then((name) => {
      if (name !== this.name) return false;
      if (this.ctx.storage.kv.get<string>(OWNER) === undefined)
        this.ctx.storage.kv.put(OWNER, owner);
      return this.ctx.storage.kv.get<string>(OWNER) === owner;
    });
  }
}
