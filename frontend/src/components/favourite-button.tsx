"use client";

import { useSyncExternalStore } from "react";

function favouriteSnapshot(id: string) {
  try {
    const ids: unknown = JSON.parse(localStorage.getItem("prime-haven-favourites") ?? "[]");
    return Array.isArray(ids) && ids.includes(id);
  } catch {
    return false;
  }
}

function subscribeFavourites(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener("prime-haven-favourites", callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener("prime-haven-favourites", callback);
  };
}

export function FavouriteButton({ id, title }: {
  id: string;
  title: string;
}) {
  const saved = useSyncExternalStore(subscribeFavourites, () => favouriteSnapshot(id), () => false);
  function toggle() {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem("prime-haven-favourites") ?? "[]");
      const ids = Array.isArray(stored) ? stored.filter((item): item is string => typeof item === "string") : [];
      if (saved)
        localStorage.setItem("prime-haven-favourites", JSON.stringify(ids.filter(item => item !== id)));
      else if (ids.length < 100)
        localStorage.setItem("prime-haven-favourites", JSON.stringify([...new Set([...ids, id])].slice(0, 100)));
      window.dispatchEvent(new Event("prime-haven-favourites"));
    } catch { /* Local storage can be disabled by the visitor's browser. */ }
  }
  return <button
    className={`favourite-button${saved ? " is-saved" : ""}`}
    type="button"
    aria-label={`${saved ? "Remove from" : "Add to"} favourites: ${title}`}
    aria-pressed={saved}
    onClick={toggle}
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" />
    </svg>
  </button>;
}
