/**
 * Cross-tab invalidation. The channel is created lazily and reused; a tab does
 * not receive its own post, so only the other tabs reload.
 */
const NAME = "effect-start/tasks";
let channel: BroadcastChannel | undefined;

const channelMaybe = (): BroadcastChannel | undefined => {
  if (typeof BroadcastChannel === "undefined") return undefined;
  channel ??= new BroadcastChannel(NAME);
  return channel;
};

export const notifyTasksChanged = (): void => {
  channelMaybe()?.postMessage("changed");
};

export const subscribeTasksChanged = (onChange: () => void): (() => void) => {
  const current = channelMaybe();
  if (current === undefined) return () => {};
  const handler = () => onChange();
  current.addEventListener("message", handler);
  return () => current.removeEventListener("message", handler);
};
