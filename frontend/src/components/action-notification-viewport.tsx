"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { actionNotifications, notificationDuration, restoreRedirectNotification, type ActionNotification } from "@/lib/action-notifications";

function NotificationCard({ item }: { item: ActionNotification }) {
  const [paused, setPaused] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const remaining = useRef<number>(notificationDuration[item.tone]);
  const started = useRef(0);

  useEffect(() => {
    if (paused || leaving)
      return;
    started.current = Date.now();
    const timer = window.setTimeout(() => setLeaving(true), remaining.current);
    return () => {
      window.clearTimeout(timer);
      remaining.current = Math.max(0, remaining.current - (Date.now() - started.current));
    };
  }, [paused, leaving]);

  useEffect(() => {
    if (!leaving)
      return;
    const timer = window.setTimeout(() => actionNotifications.dismiss(item.id), 180);
    return () => window.clearTimeout(timer);
  }, [item.id, leaving]);

  return <div
    className={`action-notification action-notification--${item.tone}${leaving ? " is-leaving" : ""}`}
    role={item.tone === "error" ? "alert" : "status"}
    onMouseEnter={() => setPaused(true)}
    onMouseLeave={() => setPaused(false)}
    onFocusCapture={() => setPaused(true)}
    onBlurCapture={event => {
      if (!event.currentTarget.contains(event.relatedTarget))
        setPaused(false);
    }}
  >
    <span className="action-notification-icon" aria-hidden="true">
      {item.tone === "success" ? <svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" /><path d="m8 12 2.5 2.5L16 9" /></svg>
        : <svg viewBox="0 0 24 24" fill="none"><path d="M12 3 2.5 20h19L12 3Z" /><path d="M12 9v5m0 3h.01" /></svg>}
    </span>
    <div className="action-notification-copy"><strong>{item.title}</strong><p>{item.message}</p></div>
    <button type="button" aria-label={`Dismiss ${item.title.toLowerCase()} notification`} onClick={() => setLeaving(true)}>×</button>
    <span className="action-notification-progress" aria-hidden="true" style={{ animationDuration: `${notificationDuration[item.tone]}ms`, animationPlayState: paused ? "paused" : "running" }} />
  </div>;
}

export function ActionNotificationViewport() {
  const items = useSyncExternalStore(actionNotifications.subscribe, actionNotifications.getSnapshot, actionNotifications.getSnapshot);
  useEffect(() => restoreRedirectNotification(), []);
  return <div className="action-notification-viewport" aria-label="Action notifications">
    {items.map(item => <NotificationCard key={item.id} item={item} />)}
  </div>;
}
