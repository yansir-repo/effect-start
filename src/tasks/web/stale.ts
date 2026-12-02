/** Failures that mean "the page is stale": reload it, then explain. */
export const isStale = (error: { readonly _tag: string }): boolean =>
  error._tag === "TaskConflict" || error._tag === "TaskNotFound";
