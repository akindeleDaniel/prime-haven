"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { activationPasswordErrors } from "@/lib/activation";

export function ActivationForm({ token }: {
  token: string | null;
}) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [visible, setVisible] = useState({ password: false, confirmation: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [success, setSuccess] = useState(false);
  const [invalid, setInvalid] = useState(!token);
  const passwordInput = useRef<HTMLInputElement>(null);
  const confirmationInput = useRef<HTMLInputElement>(null);
  const alert = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Keep the bearer invitation out of subsequent referrers and the current history entry.
    window.history.replaceState(window.history.state, "", window.location.pathname);
  }, []);
  useEffect(() => {
    if (!success)
      return;
    const timer = window.setTimeout(() => router.replace("/staff/sign-in?reason=activated"), 2500);
    return () => window.clearTimeout(timer);
  }, [success, router]);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !token || success || invalid)
      return;
    const nextErrors = activationPasswordErrors(password, confirmation);
    setErrors(nextErrors);
    setMessage("");
    if (Object.keys(nextErrors).length) {
      (nextErrors.password ? passwordInput : confirmationInput).current?.focus();
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/v1/auth/invitation-acceptances", {
        method: "POST", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Prime-Haven-CSRF": "1" },
        body: JSON.stringify({ token, password }), signal: AbortSignal.timeout(20_000),
      });
      if (response.status === 204) {
        setPassword("");
        setConfirmation("");
        setSuccess(true);
        return;
      }
      const payload: unknown = await response.json().catch(() => null);
      const code = payload && typeof payload === "object" && "error" in payload && payload.error && typeof payload.error === "object" && "code" in payload.error ? payload.error.code : null;
      if (code === "INVALID_OR_EXPIRED_TOKEN") {
        setInvalid(true);
        setPassword("");
        setConfirmation("");
      } else
        setMessage(response.status === 429 ? "Too many attempts. Please wait before trying again."
          : response.status === 422 ? "The password does not meet the requirements below. Please check it and try again."
            : response.status === 403 ? "The request could not be verified. Reopen your invitation link and try again."
              : "Activation is temporarily unavailable. Please try again shortly. If the previous request succeeded, sign in with your new password.");
    } catch {
      setMessage("We could not confirm activation. Check your connection. If activation completed, you can sign in with your new password; otherwise, try again.");
    } finally {
      setPending(false);
    }
  }
  useEffect(() => {
    if (message || success || invalid)
      alert.current?.focus();
  }, [message, success, invalid]);
  if (success)
    return <div className="staff-activation-state" ref={alert} tabIndex={-1} role="status">
      <h2>Your account is activated.</h2>
      <p>Your password has been saved. Taking you to staff sign-in…</p>
      <Link className="staff-submit" href="/staff/sign-in?reason=activated">Continue to sign in <span aria-hidden="true">↗</span>
      </Link>
    </div>;
  if (invalid)
    return <div className="staff-activation-state" ref={alert} tabIndex={-1} role="alert">
      <h2>This invitation is unavailable.</h2>
      <p>The link is missing, invalid, expired or already used. Ask your administrator for a fresh invitation. A replacement makes previous links unusable.</p>
      <Link className="staff-activation-link" href="/staff/sign-in">Already activated? Sign in →</Link>
    </div>;
  return <form className="staff-sign-in-form staff-activation-form" onSubmit={submit} noValidate aria-busy={pending}>
    {message && <div className="staff-form-error" role="alert" ref={alert} tabIndex={-1}>
      <p>
        {message}
      </p>
    </div>}
    <div className="staff-password-requirements" id="activation-password-help">
      <p>Password requirements</p>
      <ul>
        <li>At least 10 characters.</li>
        <li>Very long passwords with emoji or accented letters may need shortening.</li>
      </ul>
    </div>
    {(["password", "confirmation"] as const).map(field => <div className="staff-input-group" key={field}>
      <label htmlFor={`activation-${field}`}>
        {field === "password" ? "Create password" : "Confirm password"}
      </label>
      <div className="staff-password-field">
        <input
        ref={field === "password" ? passwordInput : confirmationInput}
        id={`activation-${field}`}
        name={field}
        type={visible[field] ? "text" : "password"}
        autoComplete="new-password"
        value={field === "password" ? password : confirmation}
        onChange={event => (field === "password" ? setPassword : setConfirmation)(event.target.value)}
        required
        disabled={pending}
        aria-invalid={!!errors[field]}
        aria-describedby={`activation-password-help${errors[field] ? ` activation-${field}-error` : ""}`}
       />
        <button
        className="staff-visibility"
        type="button"
        disabled={pending}
        onClick={() => setVisible(previous => ({ ...previous, [field]: !previous[field] }))}
        aria-label={`${visible[field] ? "Hide" : "Show"} ${field === "password" ? "new password" : "password confirmation"}`}
        aria-pressed={visible[field]}
      >
          {visible[field] ? "HIDE" : "SHOW"}
        </button>
      </div>
      {errors[field] && <p className="staff-field-error" id={`activation-${field}-error`}>
        {errors[field]}
      </p>}
    </div>)}
    <button className="staff-submit" type="submit" disabled={pending}>
      {pending ? <>
        <span className="staff-spinner" aria-hidden="true" /> Activating account…</> : <>Activate account <span aria-hidden="true">↗</span>
      </>}
    </button>
    <p className="staff-submit-hint" role="status">
      {pending ? "Saving your password securely." : "Activation does not sign you in. You will continue to staff sign-in."}
    </p>
  </form>;
}
