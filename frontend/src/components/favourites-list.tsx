"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PropertyGrid } from "./site";

type Card = Parameters<typeof PropertyGrid>[0]["properties"][number];

type State = {
  kind: "loading";
} | {
  kind: "storage-unavailable";
} | {
  kind: "error";
} | {
  kind: "ready";
  cards: Card[];
};

const storageKey = "prime-haven-favourites";

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function savedIds(): string[] | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
    return Array.isArray(value) ? [...new Set(value.filter((id): id is string => typeof id === "string" && uuid.test(id)))].slice(0, 100) : [];
  } catch {
    return null;
  }
}

export function FavouritesList() {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const update = () => setRevision(value => value + 1);
    window.addEventListener("storage", update);
    window.addEventListener("prime-haven-favourites", update);
    return () => { window.removeEventListener("storage", update); window.removeEventListener("prime-haven-favourites", update); };
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const ids = savedIds();
      if (ids === null) {
        setState({ kind: "storage-unavailable" });
        return;
      }
      if (!ids.length) {
        setState({ kind: "ready", cards: [] });
        return;
      }
      setState({ kind: "loading" });
      try {
        const batches = Array.from({ length: Math.ceil(ids.length / 12) }, (_, index) => ids.slice(index * 12, (index + 1) * 12));
        const results = await Promise.all(batches.map(async (batch) => {
          const query = new URLSearchParams({ page: "1", pageSize: "12" });
          batch.forEach(id => query.append("id", id));
          const response = await fetch(`/api/v1/public/properties?${query}`, { cache: "no-store", signal: controller.signal });
          if (!response.ok)
            throw new Error("Saved listings could not be checked.");
          const payload: unknown = await response.json();
          if (!payload || typeof payload !== "object" || !("data" in payload) || !Array.isArray(payload.data))
            throw new Error("Saved listings could not be checked.");
          return payload.data as Card[];
        }));
        if (controller.signal.aborted)
          return;
        const available = new Map(results.flat().map(card => [card.id, card]));
        const kept = ids.filter(id => available.has(id));
        if (kept.length !== ids.length) {
          try {
            localStorage.setItem(storageKey, JSON.stringify(kept));
          } catch { /* The visible results remain usable. */ }
        }
        setState({ kind: "ready", cards: kept.map(id => available.get(id)!) });
      } catch {
        if (!controller.signal.aborted)
          setState({ kind: "error" });
      }
    }
    void load();
    return () => controller.abort();
  }, [revision]);
  if (state.kind === "loading")
    return <div className="favourites-state" role="status">
      <h2>Checking your saved homes…</h2>
      <p>We’re finding the listings that are currently available.</p>
    </div>;
  if (state.kind === "storage-unavailable")
    return <div className="favourites-state" role="status">
      <h2>Favourites are unavailable here.</h2>
      <p>Your browser is not allowing this site to read saved listings. You can still browse properties normally.</p>
      <Link className="public-page-action" href="/properties">Browse properties ↗</Link>
    </div>;
  if (state.kind === "error")
    return <div className="favourites-state" role="alert">
      <h2>We couldn’t check your favourites.</h2>
      <p>Your saved list is unchanged. Check your connection and try again.</p>
      <button className="public-page-action" type="button" onClick={() => setRevision(value => value + 1)}>Try again ↗</button>
    </div>;
  if (!state.cards.length)
    return <div className="favourites-state">
      <h2>No saved homes yet.</h2>
      <p>Tap the heart on a listing to keep it here in this browser. Homes that are no longer public are removed from this view.</p>
      <Link className="public-page-action" href="/properties">Explore properties ↗</Link>
    </div>;
  return <>
    <p className="favourites-count">
      {state.cards.length} saved {state.cards.length === 1 ? "property" : "properties"}
    </p>
    <PropertyGrid properties={state.cards} />
  </>;
}
