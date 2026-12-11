"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

type User = {
  role: "AGENT" | "ADMINISTRATOR";
};

type Payload = {
  data?: User;
  error?: {
    code?: string;
    message?: string;
    fields?: {
      path?: string;
      message?: string;
    }[];
  };
};

async function readPayload(response: Response): Promise<Payload> {
  return response.json().catch(() => ({})) as Promise<Payload>;
}

export function SignInForm({ initialMessage, activated = false }: {
  initialMessage?: string;
  activated?: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [visible, setVisible] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(initialMessage ?? "");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setFieldErrors({});
    const nextErrors: Record<string, string> = {};
    if (!email.trim())
      nextErrors.email = "Enter your email address.";
    else if (!/^\S+@\S+\.\S+$/.test(email.trim()))
      nextErrors.email = "Enter a valid email address.";
    if (!password)
      nextErrors.password = "Enter your password.";
    if (Object.keys(nextErrors).length) {
      setFieldErrors(nextErrors);
      return;
    }
    setPending(true);
    try {
      const csrf = { "Content-Type": "application/json", "X-Prime-Haven-CSRF": "1" };
      const signedIn = await fetch("/api/v1/auth/sign-in", { method: "POST", headers: csrf, body: JSON.stringify({ email: email.trim(), password }) });
      const signInPayload = await readPayload(signedIn);
      if (signedIn.status === 202 && signInPayload.data && "verificationRequired" in signInPayload.data) {
        router.push("/staff/verify");
        return;
      }
      if (!signedIn.ok || !signInPayload.data || !["AGENT", "ADMINISTRATOR"].includes(signInPayload.data.role)) {
        if (signedIn.status === 422 && signInPayload.error?.fields?.length) {
          setFieldErrors(Object.fromEntries(signInPayload.error.fields.map(field => [field.path ?? "", field.message ?? "Check this field."])));
        } else if (signedIn.status === 429)
          setError("Too many sign-in attempts. Please wait and try again.");
        else if ([502, 503, 504].includes(signedIn.status))
          setError("Sign-in is temporarily unavailable. Please try again shortly.");
        else
          setError("We couldn’t sign you in with those details. Check your email and password and try again.");
        return;
      }
      // The sign-in projection is checked against the server's current /me role before routing.
      const current = await fetch("/api/v1/me", { cache: "no-store" });
      const mePayload = await readPayload(current);
      if (!current.ok || !mePayload.data || !["AGENT", "ADMINISTRATOR"].includes(mePayload.data.role)) {
        setError(current.status === 401 ? "Your session could not be verified. Please try signing in again." : "Your account is signed in, but your workspace could not be verified. Please try again.");
        return;
      }
      const destination = mePayload.data.role === "ADMINISTRATOR" ? "/admin" : "/agent";
      router.replace(destination);
      router.refresh();
    } catch {
      setError("We couldn’t reach the sign-in service. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }
  const emailError = fieldErrors.email ?? fieldErrors.identifier;
  const passwordError = fieldErrors.password;
  return <form className="staff-sign-in-form" onSubmit={submit} noValidate>
    {activated && <p className="staff-submit-hint" role="status">Account activated. Sign in with your email and new password.</p>}
    {error && <div className="staff-form-error" role="alert">
      <span aria-hidden="true">!</span>
      <p>
        {error}
      </p>
    </div>}
    <div className="staff-input-group">
      <label htmlFor="staff-email">Email address</label>
      <input
        id="staff-email"
        name="email"
        type="email"
        autoComplete="username"
        inputMode="email"
        maxLength={254}
        required
        value={email}
        onChange={event => setEmail(event.target.value)}
        aria-invalid={!!emailError}
        aria-describedby={emailError ? "staff-email-error" : undefined}
       />
      {emailError && <p className="staff-field-error" id="staff-email-error">
        {emailError}
      </p>}
    </div>
    <div className="staff-input-group">
      <label htmlFor="staff-password">Password</label>
      <div className="staff-password-field">
        <input
        id="staff-password"
        name="password"
        type={visible ? "text" : "password"}
        autoComplete="current-password"
        required
        value={password}
        onChange={event => setPassword(event.target.value)}
        aria-invalid={!!passwordError}
        aria-describedby={passwordError ? "staff-password-error" : undefined}
       />
        <button
        type="button"
        className="staff-visibility"
        onClick={() => setVisible(value => !value)}
        aria-label={visible ? "Hide password" : "Show password"}
        aria-pressed={visible}
      >
          {visible ? "HIDE" : "SHOW"}
        </button>
      </div>
      {passwordError && <p className="staff-field-error" id="staff-password-error">
        {passwordError}
      </p>}
      <Link className="staff-recovery-link" href="/forgot-password">Forgot your password?</Link>
    </div>
    <button className="staff-submit" type="submit" disabled={pending}>
      {pending ? <>
        <span className="staff-spinner" aria-hidden="true" /> Signing in securely…</> : <>Sign in <span aria-hidden="true">↗</span>
      </>}
    </button>
    <p className="staff-submit-hint" aria-live="polite">
      {pending ? "Verifying your account and preparing your workspace." : "Your sign in is protected by a secure session."}
    </p>
  </form>;
}
