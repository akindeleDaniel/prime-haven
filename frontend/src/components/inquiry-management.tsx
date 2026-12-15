"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useConfirmation, ToastNotice } from "./portal-feedback";
import { ArchLoader } from "./arch-loader";
import { inquiryActions, inquiryError, inquiryRequest, inquiryStatuses, type Inquiry, type InquiryPage, type Note, type Notification } from "@/lib/inquiries";
import { AutoFilterForm } from "./auto-filter-form";

type Role = "agent" | "admin";

type Page<T> = {
  data: T[];
  pagination: InquiryPage["pagination"];
};

const date = (value: string) => new Date(value).toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" });

export function InquiryManagement({ role, query }: {
  role: Role;
  query: string;
}) {
  const admin = role === "admin", base = `/${role}/inquiries`;
  const params = new URLSearchParams(query);
  const confirmation = useConfirmation();
  const [list, setList] = useState<InquiryPage | null>(null);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<Inquiry | null>(null);
  const [detailError, setDetailError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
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
  }, [admin]);
  useEffect(() => {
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
  }, [role, query, revision]);
  useEffect(() => {
    if (!selectedId)
      return;
    const controller = new AbortController();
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
      if (!controller.signal.aborted)
        setDetailError(inquiryError(caught));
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
  function refresh() { setList(null); setError(""); setDetail(null); setNotes(null); setNotesPage(1); setNotifications(null); setNotificationError(""); setDetailError(""); setRevision(value => value + 1); }
  function select(id: string) { setSelectedId(id); setDetail(null); setNotes(null); setNotifications(null); setNotificationError(""); setDetailError(""); setNotesPage(1); setNoteBody(""); }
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
    <div className="admin-page-heading">
      <div>
        <p className="admin-eyebrow">
          {admin ? "AGENCY OVERSIGHT" : "YOUR PORTFOLIO"}
        </p>
        <h1>Inquiries</h1>
        <p>
          {admin ? "Review property and general contact inquiries across the agency." : "Respond to visitors interested in properties assigned to you."}
        </p>
      </div>
      <button type="button" className="admin-button secondary" onClick={refresh}>Refresh</button>
    </div>
    <section className="admin-card admin-roster" aria-label="Inquiry inventory">
      <AutoFilterForm
      className="admin-filters"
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
            <button
        type="button"
        className={selectedId === item.id ? "is-selected" : ""}
        onClick={() => select(item.id)}
        aria-pressed={selectedId === item.id}
      >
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
            </button>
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
    </section>
    {selectedId && <section className="admin-card inquiry-detail" aria-labelledby="inquiry-detail-title">
      <div className="admin-section-heading">
        <h2 id="inquiry-detail-title">Inquiry details</h2>
        <button type="button" className="admin-button secondary" onClick={refresh}>Reload details</button>
      </div>
      {detailError && <p className="admin-alert error" role="alert">
        {detailError}
      </p>}
      {!detail ? <div role="status">
        <ArchLoader label="Loading inquiry details" />
      </div> : <>
        <p className="admin-eyebrow">
          {detail.propertySnapshot?.reference ?? "GENERAL CONTACT"} · {inquiryStatuses[detail.status]} · {date(detail.createdAt)}
        </p>
        <div className="inquiry-detail-grid">
          <div>
            <h3>Visitor</h3>
            <p>
              {detail.name ?? "Contact details removed"}
            </p>
            {detail.phone && <p>
              <a href={`tel:${detail.phone}`}>
                {detail.phone}
              </a>
            </p>}
            {detail.email && <p>
              <a href={`mailto:${detail.email}`}>
                {detail.email}
              </a>
            </p>}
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
          <div className="agent-row-actions">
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
