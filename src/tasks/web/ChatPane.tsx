import { useState, type FormEvent } from "react";
import { useRouter } from "@tanstack/react-router";
import { useAgent } from "agents/react";
import { useAgentChat } from "@cloudflare/think/react";
import type { UIMessage } from "ai";
import { css } from "styled-system/css";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { notifyTasksChanged } from "./tasks-channel.ts";

/**
 * The task assistant (docs/adr/0013-think-chat-agent.md): Think's chat protocol
 * over the user's own conversation (`me`; the Worker routes it), loaded only
 * after hydration. The board beside it is the server's answer to the URL: when
 * a turn ends here, the route reloads and the other tabs are told, the same path
 * as a write from the board. Nothing is optimistic; the transcript is the
 * server's.
 */

const pane = css({
  display: "flex",
  flexDirection: "column",
  gap: "3",
  borderWidth: "thin",
  borderRadius: "xl",
  p: "4",
});

const log = css({
  display: "flex",
  flexDirection: "column",
  gap: "2.5",
  flex: "1",
  overflowY: "auto",
  maxHeight: "chatLog",
});

const bubble = css({
  borderRadius: "lg",
  px: "3",
  py: "2",
  fontSize: "sm",
  whiteSpace: "pre-wrap",
  maxWidth: "xs",
  "&[data-role=user]": { alignSelf: "flex-end", bg: "primary", color: "primary.foreground" },
  "&[data-role=assistant]": { alignSelf: "flex-start", bg: "muted" },
});

const toolLine = css({ fontFamily: "mono", fontSize: "xs", color: "muted.foreground" });

type Part = UIMessage["parts"][number];

/** A tool part's one line: its name, then how it ended (the server's answer). */
const toolText = (part: Part): string | undefined => {
  if (!part.type.startsWith("tool-")) return undefined;
  const name = part.type.slice("tool-".length);
  const { state, output } = part as { state?: string; output?: unknown };
  if (state !== "output-available") return `${name} …`;
  const answer = output as { ok?: boolean; failure?: { _tag: string }; invalid?: string };
  return answer.ok === true
    ? `${name}: done`
    : `${name}: ${answer.failure?._tag ?? (answer.invalid === undefined ? "refused" : "invalid input")}`;
};

function Message({ message }: { readonly message: UIMessage }) {
  return (
    <div className={bubble} data-role={message.role} data-testid={`chat-${message.role}`}>
      {message.parts.map((part, index) => {
        if (part.type === "text") return <span key={index}>{part.text}</span>;
        const tool = toolText(part);
        return tool === undefined ? null : (
          <div key={index} className={toolLine} data-testid="chat-tool">
            {tool}
          </div>
        );
      })}
    </div>
  );
}

export function ChatPane() {
  const router = useRouter();
  const agent = useAgent({ agent: "chat-agent", name: "me" });
  const { messages, sendMessage, status, stop } = useAgentChat({
    agent,
    // A turn that ended live may have written: reload this board, tell the others.
    onTurnEnd: (event) => {
      if (event.replay) return;
      void router.invalidate({ sync: true });
      notifyTasksChanged();
    },
  });
  const [draft, setDraft] = useState("");
  const busy = status === "submitted" || status === "streaming";

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = draft.trim();
    if (text === "" || busy) return;
    setDraft("");
    void sendMessage({ text });
  };

  return (
    <section className={pane} aria-label="Assistant" data-testid="chat-pane">
      <div className={log} aria-live="polite" aria-busy={busy}>
        {messages.length === 0 ? (
          <p className={css({ fontSize: "sm", color: "muted.foreground" })}>
            Ask me to add, find, complete, lock or delete tasks.
          </p>
        ) : (
          messages.map((message) => <Message key={message.id} message={message} />)
        )}
      </div>
      <form onSubmit={submit} className={css({ display: "flex", gap: "2" })}>
        <Input
          aria-label="Message"
          data-testid="chat-input"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Add a task to water the plants on Friday"
          autoComplete="off"
        />
        {busy ? (
          <Button type="button" variant="outline" onClick={() => void stop()}>
            Stop
          </Button>
        ) : (
          <Button type="submit" data-testid="chat-send" disabled={draft.trim() === ""}>
            Send
          </Button>
        )}
      </form>
    </section>
  );
}
