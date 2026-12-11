"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { activationPasswordErrors } from "@/lib/activation";

const headers = { "Content-Type": "application/json", "X-Prime-Haven-CSRF": "1" };

export function ResetRequestForm() {
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending)
      return;
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setError("Enter a valid email address.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/v1/auth/password-reset-requests", {
        method: "POST", headers,
        body: JSON.stringify({ email: email.trim() }), cache: "no-store", signal: AbortSignal.timeout(20_000)
      });
      if (response.status === 202) {
        setSent(true);
        return;
      }
      setError(response.status === 429 ? "Too many requests. Please wait before trying again." : "We could not process your request. Please try again shortly.");
    } catch {
      setError("We could not reach the service. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }
  if (sent)
    return <div className="staff-activation-state" role="status">
      <h2>Check your email.</h2>
      <p>If an active account matches that address, we have sent a password reset link. It may take a few minutes to arrive.</p>
      <Link className="staff-activation-link" href="/staff/sign-in">Return to sign in</Link>
    </div>;
  return <form className="staff-sign-in-form" onSubmit={submit} noValidate aria-busy={pending}>
    {error && <div className="staff-form-error" role="alert">
      <p>
        {error}
      </p>
    </div>}
    <div className="staff-input-group">
      <label htmlFor="recovery-email">Email address</label>
      <input
      id="recovery-email"
      type="email"
      autoComplete="email"
      maxLength={254}
      required
      value={email}
      onChange={event => setEmail(event.target.value)}
     />
    </div>
    <button className="staff-submit" type="submit" disabled={pending}>
      {pending ? "Sending…" : "Send reset link"}
    </button>
    <Link className="staff-recovery-link" href="/staff/sign-in">Return to sign in</Link>
  </form>;
}

export function ResetPasswordForm({ token }: {
  token: string | null;
}) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [success, setSuccess] = useState(false);
  const [invalid, setInvalid] = useState(!token);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const firstInput = useRef<HTMLInputElement>(null);
  useEffect(() => { window.history.replaceState(window.history.state, "", window.location.pathname); }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !token || invalid || success)
      return;
    const errors = activationPasswordErrors(password, confirmation);
    setFieldErrors(errors);
    setError("");
    if (Object.keys(errors).length) {
      firstInput.current?.focus();
      return;
    }
    setPending(true);
    try {
      const response = await fetch("/api/v1/auth/password-resets", {
        method: "POST", headers,
        body: JSON.stringify({ token, newPassword: password }), cache: "no-store", signal: AbortSignal.timeout(20_000)
      });
      if (response.status === 204) {
        setPassword("");
        setConfirmation("");
        setSuccess(true);
        return;
      }
      const payload: {
        error?: {
          code?: string;
        };
      } = await response.json().catch(() => ({}));
      if (payload.error?.code === "INVALID_OR_EXPIRED_TOKEN") {
        setInvalid(true);
        setPassword("");
        setConfirmation("");
      } else
        setError(response.status === 429 ? "Too many attempts. Please wait and try again." : "We could not reset your password. Please try again.");
    } catch {
      setError("We could not confirm the reset. Check your connection. If it succeeded, try signing in with your new password.");
    } finally {
      setPending(false);
    }
  }
  if (success)
    return <div className="staff-activation-state" role="status">
      <h2>Password changed.</h2>
      <p>All earlier sessions have ended. Sign in with your new password.</p>
      <Link className="staff-activation-link" href="/staff/sign-in">Continue to sign in</Link>
    </div>;
  if (invalid)
    return <div className="staff-activation-state" role="alert">
      <h2>This reset link is unavailable.</h2>
      <p>It may be missing, expired or already used. Request a new link to continue.</p>
      <Link className="staff-activation-link" href="/forgot-password">Request another link</Link>
    </div>;
  return <form className="staff-sign-in-form staff-activation-form" onSubmit={submit} noValidate aria-busy={pending}>
    {error && <div className="staff-form-error" role="alert">
      <p>
        {error}
      </p>
    </div>}
    <div className="staff-password-requirements" id="reset-help">
      <p>Password requirements</p>
      <ul>
        <li>At least 10 characters.</li>
        <li>Very long passwords with emoji or accented letters may need shortening.</li>
      </ul>
    </div>
    <div className="staff-input-group">
      <label htmlFor="reset-password">New password</label>
      <div className="staff-password-field">
        <input
      ref={firstInput}
      id="reset-password"
      type={visible ? "text" : "password"}
      autoComplete="new-password"
      value={password}
      onChange={event => setPassword(event.target.value)}
      disabled={pending}
      required
      aria-invalid={!!fieldErrors.password}
      aria-describedby="reset-help"
     />
        <button
      className="staff-visibility"
      type="button"
      onClick={() => setVisible(value => !value)}
      aria-label={visible ? "Hide password" : "Show password"}
    >
          {visible ? "HIDE" : "SHOW"}
        </button>
      </div>
      {fieldErrors.password && <p className="staff-field-error">
        {fieldErrors.password}
      </p>}
    </div>
    <div className="staff-input-group">
      <label htmlFor="reset-confirmation">Confirm new password</label>
      <input
      id="reset-confirmation"
      type={visible ? "text" : "password"}
      autoComplete="new-password"
      value={confirmation}
      onChange={event => setConfirmation(event.target.value)}
      disabled={pending}
      required
      aria-invalid={!!fieldErrors.confirmation}
     />
      {fieldErrors.confirmation && <p className="staff-field-error">
        {fieldErrors.confirmation}
      </p>}
    </div>
    <button className="staff-submit" type="submit" disabled={pending}>
      {pending ? "Saving…" : "Save new password"}
    </button>
  </form>;
}
