export type NotificationTone = "success" | "warning" | "error";

export const notificationDuration = { success: 4000, warning: 6000, error: 7000 } as const;

export type ActionNotification = {
  id: number;
  tone: NotificationTone;
  title: string;
  message: string;
};

export function createNotificationStore() {
  let items: ActionNotification[] = [];
  let nextId = 1;
  const listeners = new Set<() => void>();
  const emit = () => listeners.forEach(listener => listener());

  return {
    getSnapshot: () => items,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    add(tone: NotificationTone, title: string, message: string) {
      const normalized = message.trim();
      if (!normalized || items.some(item => item.tone === tone && item.title === title && item.message === normalized))
        return null;
      const item = { id: nextId++, tone, title, message: normalized };
      items = [...items.slice(-2), item];
      emit();
      return item.id;
    },
    dismiss(id: number) {
      if (!items.some(item => item.id === id))
        return;
      items = items.filter(item => item.id !== id);
      emit();
    },
    clear() {
      items = [];
      emit();
    },
  };
}

export const actionNotifications = createNotificationStore();

const redirectKey = "prime-haven-action-notification";

export function queueNotificationForRedirect(message: string) {
  try {
    sessionStorage.setItem(redirectKey, message);
  } catch {
    // The destination still has its own status message when storage is unavailable.
  }
}

export function restoreRedirectNotification() {
  try {
    const message = sessionStorage.getItem(redirectKey);
    sessionStorage.removeItem(redirectKey);
    if (message)
      notifySuccess(message, "Password changed");
  } catch {
    // Storage is optional; never interrupt sign-in for a notification.
  }
}

export function notifySuccess(message: string, title = "Action completed") {
  return actionNotifications.add("success", title, message);
}

export function notifyWarning(message: string, title = "Action needs attention") {
  return actionNotifications.add("warning", title, message);
}

export function notifyError(message: string, title = "Action failed") {
  return actionNotifications.add("error", title, message);
}
