"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useTransition, type FormEvent, type ReactNode } from "react";

type Props = {
  action: string;
  className: string;
  children: ReactNode;
  id?: string;
  query: string;
  submitAction?: string;
  onFilterChange?: () => void;
};

export function AutoFilterForm({ action, className, children, id, query, submitAction, onFilterChange }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRequested = useRef("");
  const filterChanged = useRef(onFilterChange);
  useEffect(() => () => {
    if (timer.current)
      clearTimeout(timer.current);
  }, []);
  useEffect(() => { filterChanged.current = onFilterChange; }, [onFilterChange]);
  useEffect(() => { lastRequested.current = ""; }, [query]);
  useEffect(() => {
    function sync(value: string, force = false) {
      const element = form.current;
      if (!element || (!force && element.contains(document.activeElement)))
        return;
      const current = new URLSearchParams(value);
      for (const control of Array.from(element.elements)) {
        if (!(control instanceof HTMLInputElement || control instanceof HTMLSelectElement) || !control.name || control.type === "hidden")
          continue;
        if (control instanceof HTMLInputElement && control.type === "checkbox")
          control.checked = current.getAll(control.name).includes(control.value);
        else
          control.value = current.get(control.name) ?? (control instanceof HTMLSelectElement ? control.options[0]?.value ?? "" : "");
      }
    }
    sync(query);
    const onPopState = () => {
      if (timer.current)
        clearTimeout(timer.current); sync(window.location.search, true); filterChanged.current?.();
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [query]);
  function navigate(element: HTMLFormElement, destination = action) {
    if (!element.checkValidity())
      return;
    const next = new URLSearchParams();
    for (const [name, value] of new FormData(element)) {
      if (typeof value === "string" && value.trim())
        next.append(name, value.trim());
    }
    const pageSize = new URLSearchParams(query).get("pageSize");
    if (pageSize && !next.has("pageSize"))
      next.set("pageSize", pageSize);
    next.set("page", "1");
    const target = `${destination}?${next}`;
    if (target === `${window.location.pathname}${window.location.search}` || target === lastRequested.current)
      return;
    lastRequested.current = target;
    onFilterChange?.();
    startTransition(() => router.push(target, { scroll: false }));
  }
  function change(event: FormEvent<HTMLFormElement>) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement))
      return;
    if (timer.current)
      clearTimeout(timer.current);
    if (target instanceof HTMLInputElement && ["text", "search", "number"].includes(target.type))
      return;
    navigate(event.currentTarget);
  }
  function input(event: FormEvent<HTMLFormElement>) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !["text", "search", "number"].includes(target.type))
      return;
    if (timer.current)
      clearTimeout(timer.current);
    const element = event.currentTarget;
    timer.current = setTimeout(() => navigate(element), 300);
  }
  return <form ref={form} id={id} className={className} action={action} method="get" onChange={change} onInput={input} aria-busy={pending} onClickCapture={event => {
    if (event.target instanceof Element && event.target.closest("a")) {
      if (timer.current)
        clearTimeout(timer.current);
      filterChanged.current?.();
    }
  }} onSubmit={event => {
    event.preventDefault(); if (timer.current)
      clearTimeout(timer.current); navigate(event.currentTarget, submitAction);
  }}>
    {children}
    {pending && <span className="auto-filter-progress" role="status">Updating results…</span>}
  </form>;
}
