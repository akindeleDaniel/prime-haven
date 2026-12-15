"use client";

import { useState, type FormEvent } from "react";
import { notifyError, queueNotificationForRedirect } from "@/lib/action-notifications";

export function AdminPasswordChange() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const valid = !!currentPassword && currentPassword !== newPassword &&
    Array.from(newPassword).length >= 10 && new TextEncoder().encode(newPassword).length <= 72;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || pending)
      return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/v1/me/password", {
        method: "PUT", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Prime-Haven-CSRF": "1" },
        body: JSON.stringify({ currentPassword, newPassword })
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        setError(payload?.error?.message ?? "Password change failed. Try again.");
        notifyError("The password change was rejected. Review the form before retrying.", "Password change failed");
        return;
      }
      setCurrentPassword("");
      setNewPassword("");
      queueNotificationForRedirect("Your password was changed. Sign in with the new password.");
      window.location.replace("/staff/sign-in?reason=password-changed");
    } catch {
      setError("Check your connection and try again.");
      notifyError("Could not confirm the password change. Check sign-in before retrying.", "Password change unconfirmed");
    } finally {
      setPending(false);
    }
  }

  return <section className="admin-card">
    <h2>Change password</h2>
    <p>Changing your password signs out every session. Sign in again with the new password.</p>
    <form className="admin-form staff-form" onSubmit={event => void submit(event)}>
      <div className="admin-field">
        <label htmlFor="admin-current-password">Current password</label>
        <input id="admin-current-password" type="password" autoComplete="current-password" required value={currentPassword} onChange={event => setCurrentPassword(event.target.value)} />
      </div>
      <div className="admin-field">
        <label htmlFor="admin-new-password">New password</label>
        <input id="admin-new-password" type="password" autoComplete="new-password" required minLength={10} value={newPassword} onChange={event => setNewPassword(event.target.value)} />
        <small>Use at least 10 characters. Very long passwords with emoji or accented letters may need shortening.</small>
      </div>
      {error && <p className="admin-alert error" role="alert">{error}</p>}
      <button className="admin-button" type="submit" disabled={pending || !valid}>{pending ? "Changing…" : "Change password"}</button>
    </form>
  </section>;
}
