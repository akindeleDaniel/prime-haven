"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Question = {
  title: string;
  message: string;
  confirmLabel: string;
  resolve: (accepted: boolean) => void;
};

export function useConfirmation() {
  const [question, setQuestion] = useState<Question | null>(null);
  const active = useRef<Question | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const ask = useCallback((title: string, message: string, confirmLabel = "Continue") => {
    if (active.current)
      return Promise.resolve(false);
    return new Promise<boolean>(resolve => {
      const next = { title, message, confirmLabel, resolve };
      active.current = next;
      setQuestion(next);
    });
  }, []);
  const finish = useCallback((accepted: boolean) => {
    const current = active.current;
    if (!current)
      return;
    active.current = null;
    dialog.current?.close();
    setQuestion(null);
    current.resolve(accepted);
  }, []);
  useEffect(() => {
    if (question && dialog.current && !dialog.current.open)
      dialog.current.showModal();
  }, [question]);
  useEffect(() => () => { active.current?.resolve(false); active.current = null; }, []);
  const element = <dialog ref={dialog} className="portal-confirm" aria-labelledby="portal-confirm-title" aria-describedby="portal-confirm-message" onCancel={event => { event.preventDefault(); finish(false); }} onClick={event => {
    if (event.target === event.currentTarget)
      finish(false);
  }}>
    {question && <div className="portal-confirm-body">
      <p className="admin-eyebrow">CONFIRM ACTION</p>
      <h2 id="portal-confirm-title">
        {question.title}
      </h2>
      <p id="portal-confirm-message">
        {question.message}
      </p>
      <div className="portal-confirm-actions">
        <button className="admin-button secondary" type="button" autoFocus onClick={() => finish(false)}>Cancel</button>
        <button className="admin-button" type="button" onClick={() => finish(true)}>
          {question.confirmLabel}
        </button>
      </div>
    </div>}
  </dialog>;
  return { ask, element };
}

export function ToastNotice({ message, onDismiss }: {
  message: string;
  onDismiss: () => void;
}) {
  useEffect(() => {
    if (!message)
      return;
    const timer = window.setTimeout(onDismiss, 6000);
    return () => window.clearTimeout(timer);
  }, [message, onDismiss]);
  if (!message)
    return null;
  return <div className="portal-toast" role="status">
    <span>
      {message}
    </span>
    <button type="button" onClick={onDismiss} aria-label="Dismiss notification">×</button>
  </div>;
}
