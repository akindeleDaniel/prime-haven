"use client";

import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

const headers = { "Content-Type": "application/json", "X-Prime-Haven-CSRF": "1" };

export function OtpVerification({ setting }: {
  setting: boolean;
}) {
  const router = useRouter();
  const [digits, setDigits] = useState(["", "", "", "", "", ""]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [countdown, setCountdown] = useState(60);
  const inputs = useRef<(HTMLInputElement | null)[]>([]);
  useEffect(() => {
    inputs.current[0]?.focus();
    const timer = window.setInterval(() => setCountdown(value => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  function fill(value: string, start: number) {
    const clean = value.replace(/\D/g, "");
    if (clean.length >= 6)
      start = 0;
    const numbers = clean.slice(0, 6 - start).split("");
    if (!numbers.length)
      return;
    setDigits(previous => { const next = [...previous]; numbers.forEach((number, index) => { next[start + index] = number; }); return next; });
    inputs.current[Math.min(5, start + numbers.length)]?.focus();
    setError("");
  }
  function keyDown(event: KeyboardEvent<HTMLInputElement>, index: number) {
    if (event.key === "Backspace" && !digits[index] && index > 0)
      inputs.current[index - 1]?.focus();
    if (event.key === "ArrowLeft" && index > 0)
      inputs.current[index - 1]?.focus();
    if (event.key === "ArrowRight" && index < 5)
      inputs.current[index + 1]?.focus();
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    const code = digits.join("");
    if (!/^\d{6}$/.test(code)) {
      setError("Enter all six digits from your email.");
      return;
    }
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/v1/auth/otp-verifications", { method: "POST", headers, body: JSON.stringify({ code }), cache: "no-store" });
      if (response.ok) {
        if (setting) {
          window.location.replace("/staff/sign-in?reason=security-changed");
          return;
        }
        if (response.status === 204) {
          window.location.replace("/staff/sign-in");
          return;
        }
        const me = await fetch("/api/v1/me", { cache: "no-store" });
        const payload = await me.json().catch(() => null);
        if (!me.ok || !["AGENT", "ADMINISTRATOR"].includes(payload?.data?.role))
          throw new Error("SESSION");
        router.replace(payload.data.role === "ADMINISTRATOR" ? "/admin" : "/agent");
        router.refresh();
        return;
      }
      setError(response.status === 422 ? "That code is incorrect. Check your email and try again." : response.status === 429 ? "Too many attempts. Wait a moment before trying again." :
        response.status === 401 ? "This verification request expired. Return to sign in." : "Verification is temporarily unavailable. Try again shortly.");
      setDigits(["", "", "", "", "", ""]);
      inputs.current[0]?.focus();
    } catch {
      setError("We could not confirm your code. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  }
  async function resend() {
    if (pending || countdown > 0)
      return;
    setPending(true);
    setError("");
    try {
      const response = await fetch("/api/v1/auth/otp-resends", { method: "POST", headers, body: "{}", cache: "no-store" });
      if (!response.ok) {
        setError(response.status === 401 ? "This verification request expired. Return to sign in." : response.status === 429 ? "Please wait before requesting another code." : "A new code could not be sent. Try again later.");
        return;
      }
      const payload = await response.json();
      const wait = Math.ceil((Date.parse(payload.data.resendAfter) - Date.now()) / 1000);
      setCountdown(Number.isFinite(wait) ? Math.max(0, wait) : 60);
      setDigits(["", "", "", "", "", ""]);
      inputs.current[0]?.focus();
    } catch {
      setError("A new code could not be requested. Check your connection.");
    } finally {
      setPending(false);
    }
  }
  return <form className="staff-sign-in-form" onSubmit={submit}>
    {error && <div className="staff-form-error" role="alert">
      <span aria-hidden="true">!</span>
      <p>
        {error}
      </p>
    </div>}
    <fieldset className="otp-fieldset" disabled={pending}>
      <legend>Six-digit verification code</legend>
      <div className="otp-inputs">
      {digits.map((digit, index) => <input key={index} ref={element => { inputs.current[index] = element; }} type="text" inputMode="numeric" pattern="[0-9]*" autoComplete={index === 0 ? "one-time-code" : "off"} maxLength={6} value={digit} aria-label={`Digit ${index + 1} of 6`} onChange={event => {
        if (!event.target.value) {
          setDigits(previous => previous.map((item, position) => position === index ? "" : item));
          return;
        } fill(event.target.value, index);
      }} onPaste={event => { event.preventDefault(); fill(event.clipboardData.getData("text"), index); }} onKeyDown={event => keyDown(event, index)} />)}
    </div>
    </fieldset>
    <button className="staff-submit" type="submit" disabled={pending}>
      {pending ? "Verifying…" : "Verify code"}
    </button>
    <button className="staff-recovery-link otp-resend" type="button" disabled={pending || countdown > 0} onClick={() => void resend()}>
      {countdown > 0 ? `Request a new code in ${countdown}s` : "Request a new code"}
    </button>
    <p className="staff-submit-hint">
      <Link href="/staff/sign-in">Return to sign in</Link>
    </p>
  </form>;
}
