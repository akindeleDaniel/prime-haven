"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useConfirmation, ToastNotice } from "./portal-feedback";
import { notifyError } from "@/lib/action-notifications";
import { ArchLoader } from "./arch-loader";
import { inquiryActions, inquiryDetailHref, inquiryError, inquiryRequest, inquiryStatuses, InquiryRequestError, type Inquiry, type InquiryPage, type Note, type Notification } from "@/lib/inquiries";
import { AutoFilterForm } from "./auto-filter-form";

type Role = "agent" | "admin";

type Page<T> = {
  data: T[];
  pagination: InquiryPage["pagination"];
};

const date = (value: string) => new Date(value).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });

function VisitorIcon({ kind }: { kind: "person" | "phone" | "email" }) {
  const path = {
    person: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20c.4-3.6 2.8-5.5 7-5.5s6.6 1.9 7 5.5" /></>,
    phone: <path d="M6.5 3.5h3l1.3 4-2 1.8a15 15 0 0 0 5.9 5.9l1.8-2 4 1.3v3A2.5 2.5 0 0 1 18 20C10.3 19.6 4.4 13.7 4 6a2.5 2.5 0 0 1 2.5-2.5Z" />,
    email: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m4 7 8 6 8-6" /></>,
  }[kind];

  return <svg className="inquiry-visitor-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {path}
  </svg>;
}

export function InquiryManagement({ role, query, id, returnHref }: {
  role: Role;
  query: string;
  id?: string;
  returnHref?: string;
}) {
  const admin = role === "admin", base = `/${role}/inquiries`;
  const params = new URLSearchParams(query);
  const confirmation = useConfirmation();
  const [list, setList] = useState<InquiryPage | null>(null);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<Inquiry | null>(null);
  const [detailError, setDetailError] = useState("");
  const [detailUnavailable, setDetailUnavailable] = useState(false);
  const selectedId = id ?? null;
  const [notes, setNotes] = useState<Page<Note> | null>(null);
  const [notesPage, setNotesPage] = useState(1);
  const [notifications, setNotifications] = useState<Notification[] | null>(null);
  const [notificationError, setNotificationError] = useState("");
  const [noteBody, setNoteBody] = useState("");
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);
  const [propertyChoices, setPropertyChoices] = useState<{
    id: string;
    reference: string;
  }[]>([]);
  const [agentChoices, setAgentChoices] = useState<{
    id: string;
    name: string;
  }[]>([]);
  const busy = useRef(false);
  useEffect(() => {
    if (id)
      return;
    const controller = new AbortController();
    const properties = admin ? "/api/v1/admin/properties?page=1&pageSize=50" : "/api/v1/agent/properties?page=1&pageSize=50";
    fetch(properties, { cache: "no-store", credentials: "same-origin", signal: controller.signal }).then(response => response.json()).then(payload => {
      if (!controller.signal.aborted && Array.isArray(payload?.data))
        setPropertyChoices(payload.data.filter((item: {
          id?: unknown;
          reference?: unknown;
        }) => typeof item.id === "string" && typeof item.reference === "string").map((item: {
          id: string;
          reference: string;
        }) => ({ id: item.id, reference: item.reference })));
    }).catch(() => { });
    if (admin)
      fetch("/api/v1/admin/agents?page=1&pageSize=50", { cache: "no-store", credentials: "same-origin", signal: controller.signal }).then(response => response.json()).then(payload => {
        if (!controller.signal.aborted && Array.isArray(payload?.data))
          setAgentChoices(payload.data.filter((item: {
            id?: unknown;
            name?: unknown;
          }) => typeof item.id === "string" && typeof item.name === "string").map((item: {
            id: string;
            name: string;
          }) => ({ id: item.id, name: item.name })));
      }).catch(() => { });
    return () => controller.abort();
  }, [admin, id]);
  useEffect(() => {
    if (id)
      return;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setList(null);
        setError("");
      }
    });
    inquiryRequest<InquiryPage>(`/api/v1/${role}/inquiries?${query}`, undefined, controller.signal)
      .then(({ payload }) => {
        if (!controller.signal.aborted)
          setList(payload);
      })
      .catch(caught => {
        if (!controller.signal.aborted)
          setError(inquiryError(caught));
      });
    return () => controller.abort();
  }, [role, query, revision, id]);
  useEffect(() => {
    if (!selectedId)
      return;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setDetail(null);
        setNotes(null);
        setNotifications(null);
        setDetailError("");
        setDetailUnavailable(false);
      }
    });
    void Promise.all([
      inquiryRequest<{
        data: Inquiry;
      }>(`/api/v1/inquiries/${selectedId}`, undefined, controller.signal),
      inquiryRequest<Page<Note>>(`/api/v1/inquiries/${selectedId}/notes?page=1&pageSize=50`, undefined, controller.signal),
    ]).then(([item, noteResult]) => {
      if (controller.signal.aborted)
        return;
      const inquiry = item.payload as {
        data: Inquiry;
      };
      setDetail({ ...inquiry.data, etag: item.etag ?? inquiry.data.etag });
      setNotes(noteResult.payload as Page<Note>);
    }).catch(caught => {
      if (!controller.signal.aborted) {
        setDetailUnavailable(true);
        setDetailError(caught instanceof InquiryRequestError && caught.status === 404
          ? "This inquiry is unavailable or is no longer assigned to you."
          : inquiryError(caught));
      }
    });
    if (admin)
      void inquiryRequest<{
        data: Notification[];
      }>(`/api/v1/admin/inquiries/${selectedId}/notifications`, undefined, controller.signal)
        .then(({ payload }) => {
          if (!controller.signal.aborted)
            setNotifications(payload.data);
        })
        .catch(caught => {
          if (!controller.signal.aborted)
            setNotificationError(inquiryError(caught));
        });
    return () => controller.abort();
  }, [selectedId, admin, revision]);
  function refresh() {
    setList(null);
    setError("");
    setDetail(null);
    setNotes(null);
    setNotesPage(1);
    setNotifications(null);
    setNotificationError("");
    setDetailError("");
    setDetailUnavailable(false);
    setRevision(value => value + 1);
  }
  function pageHref(page: number) { const next = new URLSearchParams(query); next.set("page", String(page)); return `${base}?${next}`; }
  async function changeStatus(action: ReturnType<typeof inquiryActions>[number]) {
    if (!detail || busy.current)
      return;
    const message = action.viewingAgreed ? "Confirm that a viewing time has already been agreed with the visitor. A request alone is not an appointment."
      : `Change this inquiry to ${inquiryStatuses[action.status]}?`;
    if (!await confirmation.ask(action.label, message, action.label) || busy.current)
      return;
    busy.current = true;
    setPending(true);
    setDetailError("");
    try {
      await inquiryRequest(`/api/v1/inquiries/${detail.id}/status`, { method: "PATCH", body: { status: action.status, ...(action.viewingAgreed ? { viewingAgreed: true } : {}) }, etag: detail.etag });
      setNotice(`Inquiry marked ${inquiryStatuses[action.status]}.`);
      refresh();
    } catch (caught) {
      setDetailError(`${inquiryError(caught)} Refresh the inquiry before trying again.`);
      notifyError("Could not confirm the inquiry status. Refresh details before retrying.", "Inquiry update unconfirmed");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  async function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail || busy.current || !noteBody.trim() || noteBody.trim().length > 2000)
      return;
    busy.current = true;
    setPending(true);
    setDetailError("");
    try {
      await inquiryRequest(`/api/v1/inquiries/${detail.id}/notes`, { method: "POST", body: { body: noteBody.trim() } });
      setNoteBody("");
      setNotice("Private note added.");
      refresh();
    } catch (caught) {
      setDetailError(inquiryError(caught));
      notifyError("Could not confirm the private note. Refresh notes before retrying.", "Note save unconfirmed");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  async function loadNotes(page: number) {
    if (!detail)
      return;
    try {
      const { payload } = await inquiryRequest<Page<Note>>(`/api/v1/inquiries/${detail.id}/notes?page=${page}&pageSize=50`);
      setNotes(payload);
      setNotesPage(page);
    } catch (caught) {
      setDetailError(inquiryError(caught));
    }
  }
  const propertyOptions = [...new Map([...propertyChoices.map(item => [item.id, item.reference] as const), ...(list?.data ?? []).filter(item => item.propertyId).map(item => [item.propertyId!, item.propertySnapshot?.reference ?? item.propertyId!] as const)]).entries()];
  return <>
    {confirmation.element}
    <ToastNotice message={notice} onDismiss={() => setNotice("")} />
    <div className="admin-page-heading inquiry-page-heading">
      <div>
        <p className="admin-eyebrow">
          {admin ? "AGENCY OVERSIGHT" : "YOUR PORTFOLIO"}
        </p>
        <h1>{id ? "Inquiry details" : "Inquiries"}</h1>
        <p>
          {id ? <Link className="admin-text-link" href={returnHref ?? base}>← Back to inquiries</Link>
            : admin ? "Review property and general contact inquiries across the agency." : "Respond to visitors interested in properties assigned to you."}
        </p>
      </div>
      <button type="button" className="admin-button secondary" onClick={refresh} disabled={pending}>
        {id ? "Refresh details" : "Refresh"}
      </button>
    </div>
    {!id && <section className="admin-card admin-roster" aria-label="Inquiry inventory">
      <AutoFilterForm
      className="admin-filters"
      mobileFilters
      action={base}
      query={query}
      clearClassName="admin-text-link"
    >
        <label className="admin-field">Status<select name="status" defaultValue={params.get("status") ?? ""}>
            <option value="">All statuses</option>
            {Object.entries(inquiryStatuses).map(([value, label]) => <option key={value} value={value}>
              {label}
            </option>)}
          </select>
        </label>
      <label className="admin-field">Property ID<input name="propertyId" list="inquiry-properties" defaultValue={params.get("propertyId") ?? ""} placeholder="All properties" />
        </label>
        <datalist id="inquiry-properties">
          {propertyOptions.map(([id, reference]) => <option key={id} value={id} label={reference} />)}
        </datalist>
      {admin && <>
          <label className="admin-field">Agent ID<input name="agentId" list="inquiry-agents" defaultValue={params.get("agentId") ?? ""} placeholder="All agents" />
          </label>
          <datalist id="inquiry-agents">
            {agentChoices.map(item => <option key={item.id} value={item.id} label={item.name} />)}
          </datalist>
          <label className="admin-field">Type<select name="inquiryType" defaultValue={params.get("inquiryType") ?? ""}>
              <option value="">All types</option>
              <option value="GENERAL">General inquiry</option>
              <option value="VIEWING_REQUEST">Viewing request</option>
            </select>
          </label>
        </>}
      </AutoFilterForm>
      {error ? <div className="admin-state" role="alert">
        <h2>Inquiries unavailable</h2>
        <p>
          {error}
        </p>
        <button className="admin-button secondary" type="button" onClick={refresh}>Retry</button>
      </div> : !list ? <div className="admin-state" role="status">
        <ArchLoader label="Loading inquiries" />
        <p>Loading inquiries…</p>
      </div> : !list.data.length ? <div className="admin-state">
        <h2>No matching inquiries</h2>
        <p>Try another filter or check back later.</p>
      </div> : <>
        <p className="admin-table-summary">
          {list.pagination.total.toLocaleString("en-NG")} matching inquiries</p>
        <ul className="inquiry-list">
          {list.data.map(item => <li key={item.id}>
            <Link href={inquiryDetailHref(role, item.id, query)} aria-label={`View inquiry from ${item.name ?? "a visitor"}`}>
              <span className="inquiry-list-top">
                <strong>
                  {item.propertySnapshot?.title || (item.propertyId ? "Property inquiry" : "General contact")}
                </strong>
                <span className="admin-badge">
                  {inquiryStatuses[item.status]}
                </span>
              </span>
              <span>
                {item.name ?? "Contact details removed"} · {item.inquiryType === "VIEWING_REQUEST" ? "Viewing request" : "General inquiry"}
              </span>
              <small>
                {date(item.createdAt)} · {item.propertySnapshot?.reference ?? "Agency"}
              </small>
            </Link>
          </li>)}
        </ul>
        <nav className="admin-pagination" aria-label="Inquiry pages">
          <span>Page {list.pagination.page} of {Math.max(1, list.pagination.totalPages)}
          </span>
          <div>
            {list.pagination.page > 1 && <Link className="admin-button secondary" href={pageHref(list.pagination.page - 1)}>Previous</Link>}
            {list.pagination.page < list.pagination.totalPages && <Link className="admin-button secondary" href={pageHref(list.pagination.page + 1)}>Next</Link>}
          </div>
        </nav>
      </>}
    </section>}
    {selectedId && <section className="admin-card inquiry-detail" aria-label="Inquiry details">
      {detailError && <p className="admin-alert error" role="alert">
        {detailError}
      </p>}
      {!detail ? detailUnavailable ? <div className="admin-state">
        <h3>Inquiry unavailable</h3>
        <p>Return to the list or retry if the connection was interrupted.</p>
      </div> : <div role="status">
        <ArchLoader label="Loading inquiry details" />
      </div> : <>
        <div className="inquiry-detail-meta">
          <strong className="inquiry-detail-reference">{detail.propertySnapshot?.reference ?? "General contact"}</strong>
          <span className="admin-badge">{inquiryStatuses[detail.status]}</span>
          <time dateTime={detail.createdAt}>{date(detail.createdAt)}</time>
        </div>
        <div className="inquiry-detail-grid">
          <div>
            <h3>Visitor</h3>
            <div className="inquiry-visitor-info">
              <p><VisitorIcon kind="person" /><span>{detail.name ?? "Contact details removed"}</span></p>
              {detail.phone && <p>
                <VisitorIcon kind="phone" />
                <a href={`tel:${detail.phone}`}>{detail.phone}</a>
              </p>}
              {detail.email && <p>
                <VisitorIcon kind="email" />
                <a href={`mailto:${detail.email}`}>{detail.email}</a>
              </p>}
            </div>
          </div>
          <div>
            <h3>Request</h3>
            <p>
              {detail.inquiryType === "VIEWING_REQUEST" ? "Viewing request" : "General inquiry"}
            </p>
            {detail.preferredViewingDate && <p>Preferred {detail.preferredViewingDate} · {detail.preferredViewingTimeSlot}
            </p>}
            {detail.inquiryType === "VIEWING_REQUEST" && <small>A viewing request is not a confirmed appointment.</small>}
          </div>
        </div>
        <h3>Message</h3>
        <p className="inquiry-message">
          {detail.message ?? "Message removed under the privacy retention rule."}
        </p>
        {!detail.anonymizedAt && detail.name !== null && <div className="inquiry-status-actions">
          <h3>Update status</h3>
          <div className="agent-row-actions inquiry-status-buttons">
            {inquiryActions(detail.status).map(action => <button key={action.status} type="button" className="admin-button secondary" disabled={pending} onClick={() => void changeStatus(action)}>
              {action.label}
            </button>)}
          </div>
        </div>}
        <div className="inquiry-notes">
          <h3>Private follow-up notes</h3>
          {notes?.data.length ? <ul>
            {notes.data.map(note => <li key={note.id}>
              <strong>
                {note.author.name} · {date(note.createdAt)}
              </strong>
              <p>
                {note.body ?? "Note removed under the privacy retention rule."}
              </p>
            </li>)}
          </ul> : <p>No notes yet.</p>}
          {notes && <div className="agent-row-actions">
            {notesPage > 1 && <button type="button" className="admin-button secondary" onClick={() => void loadNotes(notesPage - 1)}>Previous notes</button>}
            {notesPage < notes.pagination.totalPages && <button type="button" className="admin-button secondary" onClick={() => void loadNotes(notesPage + 1)}>More notes</button>}
          </div>}
          {!detail.anonymizedAt && detail.name !== null && <form onSubmit={event => void addNote(event)}>
            <label className="admin-field">Add a private note<textarea value={noteBody} maxLength={2000} rows={3} onChange={event => setNoteBody(event.target.value)} />
            </label>
            <button className="admin-button" type="submit" disabled={pending || !noteBody.trim() || noteBody.trim().length > 2000}>Save note</button>
          </form>}
        </div>
        {admin && <div className="inquiry-notifications">
          <h3>Email provider status</h3>
          <p>Provider acceptance does not confirm delivery to an inbox.</p>
          {notificationError ? <p role="alert">
            {notificationError}
          </p> : notifications === null ? <p>Loading delivery records…</p> : notifications.length ? <ul>
            {notifications.map(item => <li key={item.id}>
              <strong>
                {item.recipientKind.replaceAll("_", " ")}
              </strong>
              <span>
                {item.status === "SENT" ? "Accepted by provider" : item.status}
                {item.lastErrorCode ? ` · ${item.lastErrorCode}` : ""}
              </span>
              {item.sentAt && <small>Provider accepted {date(item.sentAt)}
              </small>}
            </li>)}
          </ul> : <p>No delivery records available.</p>}
        </div>}
      </>}
    </section>}
  </>;
}
