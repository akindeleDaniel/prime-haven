type TraversalEvent = Event & { navigationType?: string };
type NavigationEvents = {
  addEventListener(type: "navigate", listener: (event: TraversalEvent) => void): void;
  removeEventListener(type: "navigate", listener: (event: TraversalEvent) => void): void;
};

/** Guard browser history traversal; ordinary links are handled by the shell's click guard. */
export function guardUnsavedHistory(
  navigation: NavigationEvents | undefined,
  isDirty: () => boolean,
  confirmLeave: () => boolean,
): () => void {
  if (!navigation) return () => {};
  const onNavigate = (event: TraversalEvent) => {
    if (event.navigationType === "traverse" && event.cancelable && isDirty() && !confirmLeave()) {
      event.preventDefault();
    }
  };
  navigation.addEventListener("navigate", onNavigate);
  return () => navigation.removeEventListener("navigate", onNavigate);
}
