"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from "react";

type Props = {
  action: string;
  className: string;
  children: ReactNode;
  id?: string;
  query: string;
  submitAction?: string;
  clearClassName?: string;
  clearLabel?: string;
  mobileFilters?: boolean;
  filterContentClassName?: string;
};

function controls(form: HTMLFormElement) {
  return Array.from(form.elements).filter((control): control is HTMLInputElement | HTMLSelectElement =>
    (control instanceof HTMLInputElement || control instanceof HTMLSelectElement)
    && !!control.name && control.type !== "hidden");
}

function defaultValue(control: HTMLInputElement | HTMLSelectElement) {
  return control instanceof HTMLSelectElement ? control.options[0]?.value ?? "" : "";
}

function sync(form: HTMLFormElement, search: string) {
  const params = new URLSearchParams(search);
  for (const control of controls(form)) {
    if (control instanceof HTMLInputElement && control.type === "checkbox")
      control.checked = params.getAll(control.name).includes(control.value);
    else
      control.value = params.get(control.name) ?? defaultValue(control);
  }
}

function activeCount(form: HTMLFormElement) {
  return controls(form).filter(control => control instanceof HTMLInputElement && control.type === "checkbox"
    ? control.checked : control.value.trim() !== defaultValue(control)).length;
}

function criteria(form: HTMLFormElement, params: URLSearchParams) {
  return controls(form).every(control => {
    if (control instanceof HTMLInputElement && control.type === "checkbox")
      return control.checked === params.getAll(control.name).includes(control.value);
    return control.value.trim() === (params.get(control.name) ?? defaultValue(control));
  });
}

export function AutoFilterForm({ action, className, children, id, query, submitAction, clearClassName, clearLabel = "Clear", mobileFilters = false, filterContentClassName = "" }: Props) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const currentSearch = searchParams.toString();
  const [pending, startTransition] = useTransition();
  const [count, setCount] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRequested = useRef("");

  useEffect(() => () => {
    if (timer.current)
      clearTimeout(timer.current);
  }, []);

  useEffect(() => {
    if (!form.current)
      return;
    const url = `${window.location.pathname}${window.location.search}`;
    // A slower navigation must not overwrite controls changed again while it was in flight.
    if (pending && lastRequested.current && url !== lastRequested.current)
      return;
    sync(form.current, currentSearch);
    setCount(activeCount(form.current));
    lastRequested.current = "";
  }, [currentSearch, query, pending]);

  useEffect(() => {
    const onPopState = () => {
      lastRequested.current = "";
      if (form.current) {
        sync(form.current, window.location.search);
        setCount(activeCount(form.current));
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  function navigate(element: HTMLFormElement, destination = action) {
    if (!element.checkValidity())
      return;
    if (!lastRequested.current && destination === window.location.pathname
      && criteria(element, new URLSearchParams(window.location.search)))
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
    if (target === lastRequested.current)
      return;
    lastRequested.current = target;
    startTransition(() => router.push(target, { scroll: false }));
  }

  function change(event: FormEvent<HTMLFormElement>) {
    const target = event.target;
    if (!(target instanceof HTMLInputElement || target instanceof HTMLSelectElement))
      return;
    setCount(activeCount(event.currentTarget));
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
    setCount(activeCount(event.currentTarget));
    if (timer.current)
      clearTimeout(timer.current);
    const element = event.currentTarget;
    timer.current = setTimeout(() => navigate(element), 300);
  }

  function clear() {
    if (!form.current || count === 0)
      return;
    if (timer.current)
      clearTimeout(timer.current);
    sync(form.current, "");
    setCount(0);
    if (!lastRequested.current && criteria(form.current, new URLSearchParams(window.location.search)))
      return;
    lastRequested.current = action;
    startTransition(() => router.push(action, { scroll: false }));
  }

  return <form
    ref={form}
    id={id}
    className={className}
    action={action}
    method="get"
    onChange={change}
    onInput={input}
    aria-busy={pending}
    onSubmit={event => {
      event.preventDefault();
      if (timer.current)
        clearTimeout(timer.current);
      navigate(event.currentTarget, submitAction);
    }}
  >
    {mobileFilters && <button
      className="auto-filter-toggle"
      type="button"
      aria-expanded={expanded}
      aria-controls={panelId}
      onClick={() => setExpanded(value => !value)}
    >Filters{count > 0 && <span className="auto-filter-count" aria-label={`${count} active filters`}>{count}</span>}<span className="auto-filter-chevron" aria-hidden="true" /></button>}
    {mobileFilters ? <div id={panelId} className={`auto-filter-fields ${filterContentClassName}`} data-expanded={expanded}>
      {children}
      {clearClassName && <button className={clearClassName} type="button" disabled={count === 0} onClick={clear}>{clearLabel}</button>}
    </div> : <>
      {children}
      {clearClassName && <button className={clearClassName} type="button" disabled={count === 0} onClick={clear}>{clearLabel}</button>}
    </>}
    {pending && <span className="auto-filter-progress" role="status">Updating results…</span>}
  </form>;
}
