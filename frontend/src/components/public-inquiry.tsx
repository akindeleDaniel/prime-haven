"use client";

import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from "react";

type InquiryType = "GENERAL" | "VIEWING_REQUEST";

type Field = "name" | "phone" | "email" | "message" | "preferredViewingDate" | "preferredViewingTimeSlot" | "consent";

const empty = { name: "", phone: "", email: "", message: "", preferredViewingDate: "", preferredViewingTimeSlot: "", consent: false, website: "" };

function viewingDates() {
  const today = new Date(Date.now() + 3600000).toISOString().slice(0, 10);
  const max = new Date(Date.parse(today) + 60 * 86400000).toISOString().slice(0, 10);
  const min = new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10);
  return { min, max };
}

export function InquiryForm({ propertyId, type, onTypeChange }: {
  propertyId?: string;
  type: InquiryType;
  onTypeChange?: (type: InquiryType) => void;
}) {
  const [values, setValues] = useState(empty);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const dates = viewingDates();
  function update<K extends keyof typeof empty>(key: K, value: (typeof empty)[K]) {
    setValues(previous => ({ ...previous, [key]: value }));
    setErrors(previous => ({ ...previous, [key]: undefined }));
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current)
      return;
    const next: Partial<Record<Field, string>> = {};
    if (!values.name.trim())
      next.name = "Enter your name.";
    if (!values.phone.trim())
      next.phone = "Enter your phone number.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()))
      next.email = "Enter a valid email address.";
    if (values.message.trim().length < 10 || values.message.trim().length > 1000)
      next.message = "Enter a message of 10–1,000 characters.";
    if (!values.consent)
      next.consent = "Consent is required to send your inquiry.";
    if (type === "VIEWING_REQUEST") {
      if (!values.preferredViewingDate || values.preferredViewingDate < dates.min || values.preferredViewingDate > dates.max)
        next.preferredViewingDate = "Choose a date within the next 60 days.";
      if (!values.preferredViewingTimeSlot)
        next.preferredViewingTimeSlot = "Choose a preferred time.";
    }
    setErrors(next);
    setError("");
    if (Object.keys(next).length)
      return;
    busy.current = true;
    setPending(true);
    try {
      const response = await fetch("/api/v1/public/inquiries", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Prime-Haven-CSRF": "1" },
        body: JSON.stringify({
          propertyId: propertyId ?? null, name: values.name.trim(), phone: values.phone.trim(), email: values.email.trim(), message: values.message.trim(),
          inquiryType: type, ...(type === "VIEWING_REQUEST" ? { preferredViewingDate: values.preferredViewingDate, preferredViewingTimeSlot: values.preferredViewingTimeSlot } : {}),
          consent: values.consent, website: values.website
        })
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        if (Array.isArray(payload?.error?.fields))
          setErrors(Object.fromEntries(payload.error.fields.filter((item: unknown) => !!item && typeof item === "object" && "path" in item && "message" in item).map((item: {
            path: string;
            message: string;
          }) => [item.path, item.message])));
        setError(typeof payload?.error?.message === "string" ? payload.error.message : "Your inquiry could not be sent. Please try again.");
        return;
      }
      setSuccess(true);
      setValues(empty);
    } catch {
      setError("The connection was interrupted. Please check before sending again.");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  if (success)
    return <div className="inquiry-success" role="status">
      <h3>Inquiry received</h3>
      <p>Thank you. Your message has been saved. A viewing request is not a confirmed appointment; the agent will contact you to agree on a time.</p>
      <button type="button" onClick={() => setSuccess(false)}>Send another inquiry</button>
    </div>;
  return <form className="public-inquiry-form" onSubmit={event => void submit(event)} noValidate>
    {onTypeChange && <label>Inquiry type<select value={type} onChange={event => onTypeChange(event.target.value as InquiryType)}>
        <option value="GENERAL">General inquiry</option>
        <option value="VIEWING_REQUEST" disabled={!propertyId}>Request a viewing</option>
      </select>
    </label>}
    <div className="inquiry-form-grid">
      <label>Your name *<input
        autoComplete="name"
        value={values.name}
        maxLength={120}
        required
        aria-invalid={!!errors.name}
        onChange={event => update("name", event.target.value)}
       />
        {errors.name && <small role="alert">
          {errors.name}
        </small>}
      </label>
      <label>Phone *<input
        autoComplete="tel"
        type="tel"
        value={values.phone}
        maxLength={40}
        required
        aria-invalid={!!errors.phone}
        onChange={event => update("phone", event.target.value)}
       />
        {errors.phone && <small role="alert">
          {errors.phone}
        </small>}
      </label>
      <label>Email *<input
        autoComplete="email"
        type="email"
        value={values.email}
        maxLength={254}
        required
        aria-invalid={!!errors.email}
        onChange={event => update("email", event.target.value)}
       />
        {errors.email && <small role="alert">
          {errors.email}
        </small>}
      </label>
    </div>
    <label>Message *<textarea
      value={values.message}
      minLength={10}
      maxLength={1000}
      required
      rows={5}
      aria-invalid={!!errors.message}
      onChange={event => update("message", event.target.value)}
     />
      {errors.message && <small role="alert">
        {errors.message}
      </small>}
    </label>
    {type === "VIEWING_REQUEST" && <div className="inquiry-form-grid">
      <label>Preferred date *<input
      type="date"
      value={values.preferredViewingDate}
      min={dates.min}
      max={dates.max}
      required
      aria-invalid={!!errors.preferredViewingDate}
      onChange={event => update("preferredViewingDate", event.target.value)}
     />
        {errors.preferredViewingDate && <small role="alert">
          {errors.preferredViewingDate}
        </small>}
      </label>
      <label>Preferred time *<select
        value={values.preferredViewingTimeSlot}
        required
        aria-invalid={!!errors.preferredViewingTimeSlot}
        onChange={event => update("preferredViewingTimeSlot", event.target.value)}
      >
          <option value="">Choose a time</option>
          <option value="Morning">Morning</option>
          <option value="Afternoon">Afternoon</option>
          <option value="Evening">Evening</option>
        </select>
        {errors.preferredViewingTimeSlot && <small role="alert">
          {errors.preferredViewingTimeSlot}
        </small>}
      </label>
    </div>}
    {type === "VIEWING_REQUEST" && <p className="inquiry-caveat">Your preferred date and time are a request, not a confirmed appointment.</p>}
    <label className="inquiry-consent">
      <input
      type="checkbox"
      checked={values.consent}
      required
      aria-invalid={!!errors.consent}
      onChange={event => update("consent", event.target.checked)}
     />
      <span>I consent to Prime Haven using my contact details to respond to this inquiry.</span>
    </label>
    {errors.consent && <small role="alert">
      {errors.consent}
    </small>}
    <label className="inquiry-honeypot" aria-hidden="true">Website<input tabIndex={-1} autoComplete="off" value={values.website} onChange={event => update("website", event.target.value)} />
    </label>
    {error && <p className="inquiry-error" role="alert">
      {error}
    </p>}
    <button className="detail-primary-link" type="submit" disabled={pending}>
      {pending ? "Sending…" : type === "VIEWING_REQUEST" ? "Request a viewing" : "Send inquiry"}
    </button>
  </form>;
}

function usePropertyInquiryActions() {
  const [type, setType] = useState<InquiryType>("GENERAL");
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const openerRef = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!open)
      return;
    const element = dialog.current, returnFocus = openerRef.current;
    element?.showModal();
    return () => { element?.close(); returnFocus?.focus(); };
  }, [open]);
  return { type, open, setOpen, setType, dialog, openerRef };
}

export function PropertyInquiryDialog({ propertyId, title }: {
  propertyId: string;
  title: string;
}) {
  const { type, open, setOpen, setType, dialog, openerRef } = usePropertyInquiryActions();
  function show(next: InquiryType, event: MouseEvent<HTMLButtonElement>) { openerRef.current = event.currentTarget; setType(next); setOpen(true); }
  return <>
    <div className="detail-inquiry-actions">
      <button type="button" className="detail-primary-link" onClick={event => show("GENERAL", event)}>Make an inquiry</button>
      <button type="button" className="detail-secondary-link" onClick={event => show("VIEWING_REQUEST", event)}>Request a viewing</button>
    </div>
    <dialog ref={dialog} className="public-inquiry-dialog" aria-labelledby="inquiry-dialog-title" onCancel={event => { event.preventDefault(); setOpen(false); }} onClick={event => {
      if (event.target === event.currentTarget)
        setOpen(false);
    }}>
      {open && <div className="public-inquiry-dialog-body">
        <button type="button" className="inquiry-close" aria-label="Close inquiry form" onClick={() => setOpen(false)}>×</button>
        <p className="eyebrow">
          {title}
        </p>
        <h2 id="inquiry-dialog-title">
          {type === "VIEWING_REQUEST" ? "Request a viewing" : "Make an inquiry"}
        </h2>
        <InquiryForm propertyId={propertyId} type={type} onTypeChange={setType} />
      </div>}
    </dialog>
  </>;
}
