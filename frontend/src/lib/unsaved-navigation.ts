type TraversalEvent = Event & { navigationType?: string; destination?: { key: string } };
type NavigationEvents = {
  addEventListener(type: "navigate", listener: (event: TraversalEvent) => void): void;
  removeEventListener(type: "navigate", listener: (event: TraversalEvent) => void): void;
  traverseTo?(key: string): void;
};

/** Guard browser history traversal; ordinary links are handled by the shell's click guard. */
export function guardUnsavedHistory(
  navigation: NavigationEvents | undefined,
  isDirty: () => boolean,
  confirmLeave: () => Promise<boolean>,
): () => void {
  if (!navigation) return () => {};
  let replayingKey: string | null = null;
  let asking = false;
  const onNavigate = (event: TraversalEvent) => {
    if (event.navigationType === "traverse" && event.destination?.key === replayingKey) { replayingKey = null; return; }
    const key = event.destination?.key;
    if (event.navigationType !== "traverse" || !event.cancelable || !isDirty() || !key || !navigation.traverseTo) return;
    event.preventDefault();
    if (asking) return;
    asking = true;
    void confirmLeave().then(accepted => {
      if (accepted) { replayingKey = key; navigation.traverseTo!(key); }
    }).finally(() => { asking = false; });
  };
  navigation.addEventListener("navigate", onNavigate);
  return () => navigation.removeEventListener("navigate", onNavigate);
}
