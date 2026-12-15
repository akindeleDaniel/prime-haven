"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";

type Security = {
  enabled: boolean;
  required: boolean;
};

export function AccountSecurity({ role }: {
  role: "AGENT" | "ADMINISTRATOR";
}) {
  const router = useRouter();
  const [security, setSecurity] = useState<Security | null>(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/v1/me/security", { cache: "no-store", signal: controller.signal }).then(async (response) => {
      if (!response.ok)
        throw new Error("Security settings are temporarily unavailable.");
      const payload = await response.json() as {
        data: Security;
      };
      if (!controller.signal.aborted)
        setSecurity(payload.data);
    }).catch(() => {
      if (!controller.signal.aborted)
        setError("Security settings are temporarily unavailable.");
    });
    return () => controller.abort();
  }, []);
  async function change(event: FormEvent) {
    event.preventDefault();
    if (!security || !password)
      return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/v1/me/security/otp-requests", {
        method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Prime-Haven-CSRF": "1" },
        body: JSON.stringify({ enabled: !security.enabled, currentPassword: password })
      });
      if (response.status === 202) {
        setPassword("");
        router.push("/staff/verify?mode=setting");
        return;
      }
      setError(response.status === 422 ? "Your current password was not accepted." : response.status === 429 ? "Please wait before requesting another code." :
        response.status === 503 ? "Verification email is unavailable. Try again later." : "This setting could not be changed. Try again.");
    } catch {
      setError("Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }
  return <section className="admin-card" aria-labelledby="account-security-title">
    <h2 id="account-security-title">Email verification</h2>
    {error && <p className="admin-alert error" role="alert">
      {error}
    </p>}
    {!security ? <p>Loading account security…</p> : <>
      <p role="status">
        {security.enabled ? "Email verification is on." : "Email verification is off."}
      </p>
      {role === "ADMINISTRATOR" ? <p>Administrator email verification is mandatory for production and is controlled by server configuration. This account cannot turn it off. The status above reflects the current environment.</p> : <>
        <p>When enabled, every new sign in requires a code sent to your account email. Changing this setting requires your password and an email code, then signs out all sessions.</p>
        <form className="admin-form staff-form" onSubmit={event => void change(event)}>
          <div className="admin-field">
            <label htmlFor="security-password">Current password</label>
            <input
            id="security-password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={event => setPassword(event.target.value)}
           />
          </div>
          <button className="admin-button" type="submit" disabled={busy || !password}>
            {busy ? "Requesting…" : security.enabled ? "Turn off email verification" : "Turn on email verification"}
          </button>
        </form>
      </>}
    </>}
  </section>;
}
