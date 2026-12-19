"use client";

import { useEffect, useRef, type PointerEvent, type ReactNode } from "react";
import { shouldCloseDrawerSwipe } from "@/lib/mobile-drawer-swipe";

type Gesture = {
  pointerId: number;
  startX: number;
  startY: number;
  horizontal: boolean;
};

export function PortalDrawerCloseButton({ label, onClick }: {
  label: string;
  onClick: () => void;
}) {
  return <button
    className="admin-drawer-close"
    type="button"
    autoFocus
    aria-label={label}
    onClick={onClick}
  >
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 5 19 19M19 5 5 19" />
    </svg>
  </button>;
}

export function MobilePortalDrawer({ id, label, open, onClose, children }: {
  id: string;
  label: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const drawer = useRef<HTMLDialogElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clickTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClick = useRef(false);
  const closing = useRef(false);

  useEffect(() => {
    const dialog = drawer.current;
    if (!dialog || !open)
      return;

    dialog.showModal();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const desktop = window.matchMedia("(min-width: 741px)");
    const onResize = () => {
      if (desktop.matches)
        onClose();
    };
    desktop.addEventListener("change", onResize);

    return () => {
      desktop.removeEventListener("change", onResize);
      document.body.style.overflow = previousOverflow;
      gesture.current = null;
      closing.current = false;
      if (settleTimer.current)
        clearTimeout(settleTimer.current);
      settleTimer.current = null;
      if (clickTimer.current)
        clearTimeout(clickTimer.current);
      clickTimer.current = null;
      suppressClick.current = false;
      dialog.style.transition = "";
      dialog.style.transform = "";
      dialog.classList.remove("is-dragging");
      if (dialog.open)
        dialog.close();
    };
  }, [open, onClose]);

  function settle(close: boolean) {
    const dialog = drawer.current;
    if (!dialog || closing.current)
      return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (close && reducedMotion) {
      onClose();
      return;
    }

    closing.current = close;
    dialog.classList.add("is-dragging");
    dialog.style.transition = reducedMotion ? "none" : "transform var(--motion-base) var(--motion-ease)";
    dialog.style.transform = close ? "translateX(-100%)" : "translateX(0)";
    if (settleTimer.current)
      clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      settleTimer.current = null;
      if (close)
        onClose();
      else
        dialog.style.transition = "";
    }, reducedMotion ? 0 : Number.parseFloat(getComputedStyle(dialog).getPropertyValue("--motion-base")) || 220);
  }

  function pointerDown(event: PointerEvent<HTMLDialogElement>) {
    if (event.pointerType !== "touch" || closing.current || event.target === event.currentTarget)
      return;
    if (settleTimer.current)
      clearTimeout(settleTimer.current);
    settleTimer.current = null;
    gesture.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      horizontal: false,
    };
  }

  function pointerMove(event: PointerEvent<HTMLDialogElement>) {
    const current = gesture.current;
    const dialog = drawer.current;
    if (!current || !dialog || current.pointerId !== event.pointerId)
      return;

    const dx = event.clientX - current.startX;
    const dy = event.clientY - current.startY;
    if (!current.horizontal) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx))
        gesture.current = null;
      else if (dx < -10 && Math.abs(dx) > Math.abs(dy) * 1.4)
        current.horizontal = true;
    }
    if (!current.horizontal)
      return;

    dialog.classList.add("is-dragging");
    dialog.style.transition = "none";
    dialog.style.transform = `translateX(${Math.max(-dialog.clientWidth, Math.min(0, dx))}px)`;
  }

  function pointerEnd(event: PointerEvent<HTMLDialogElement>) {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId)
      return;
    gesture.current = null;
    if (!current.horizontal)
      return;
    // A swipe that starts over a navigation link must not also activate that link.
    suppressClick.current = true;
    if (clickTimer.current)
      clearTimeout(clickTimer.current);
    clickTimer.current = setTimeout(() => { suppressClick.current = false; }, 350);
    const dialog = drawer.current;
    if (dialog)
      settle(shouldCloseDrawerSwipe(
        event.clientX - current.startX,
        event.clientY - current.startY,
        dialog.clientWidth,
      ));
  }

  function pointerCancel() {
    if (gesture.current?.horizontal)
      settle(false);
    gesture.current = null;
  }

  return <dialog
    ref={drawer}
    id={id}
    className="admin-drawer"
    aria-label={label}
    onCancel={() => onClose()}
    onClose={onClose}
    onClick={event => {
      if (event.target === event.currentTarget)
        onClose();
    }}
    onClickCapture={event => {
      if (suppressClick.current) {
        event.preventDefault();
        event.stopPropagation();
        suppressClick.current = false;
      }
    }}
    onPointerDown={pointerDown}
    onPointerMove={pointerMove}
    onPointerUp={pointerEnd}
    onPointerCancel={pointerCancel}
  >
    {children}
  </dialog>;
}
