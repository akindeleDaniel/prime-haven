// The same confirmation and in-flight guard protects both staff deletion controls.
export async function runConfirmedPropertyDeletion(options: {
  pending: { current: boolean };
  confirm: () => Promise<boolean>;
  setPending: (pending: boolean) => void;
  remove: () => Promise<unknown>;
  onDeleted: () => void;
  onError: (error: unknown) => void;
}) {
  if (options.pending.current || !await options.confirm() || options.pending.current)
    return;
  options.pending.current = true;
  options.setPending(true);
  try {
    await options.remove();
  } catch (error) {
    options.onError(error);
    return;
  } finally {
    options.pending.current = false;
    options.setPending(false);
  }
  options.onDeleted();
}
