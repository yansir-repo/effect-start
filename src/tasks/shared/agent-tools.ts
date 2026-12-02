/**
 * The chat agent's tool names (docs/adr/0013-think-chat-agent.md): the server
 * defines one tool per name (`src/tasks/server/agent-tools.ts`, typed against
 * this list), and the browser reloads the board when a write tool answers.
 */
export const TASK_TOOLS = [
  "list_tasks",
  "create_task",
  "toggle_task",
  "delete_task",
  "set_task_locked",
] as const;
export type TaskTool = (typeof TASK_TOOLS)[number];

/** Tools that change the board. */
export const TASK_WRITE_TOOLS: ReadonlyArray<TaskTool> = [
  "create_task",
  "toggle_task",
  "delete_task",
  "set_task_locked",
];
