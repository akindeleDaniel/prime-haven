"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function StaffSignOut({ showIcon = false }: {
  showIcon?: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  async function signOut() {
    setPending(true);
    setError(false);
    try {
      const response = await fetch("/api/v1/auth/sign-out", { method: "POST", headers: { "Content-Type": "application/json", "X-Prime-Haven-CSRF": "1" }, body: "{}" });
      if (response.ok || response.status === 401) {
        router.replace("/staff/sign-in");
        router.refresh();
      } else {
        setPending(false);
        setError(true);
      }
    } catch {
      setPending(false);
      setError(true);
    }
  }
  return <span className="staff-sign-out-wrap">
    {error && <span className="staff-sign-out-error" role="alert">Could not sign out. Try again.</span>}
    <button className="staff-sign-out" type="button" onClick={signOut} disabled={pending}>
      {showIcon && <svg viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
        <path d="M10 4H5v16h5M9 12h12m-5-5 5 5-5 5" />
      </svg>}
      {pending ? "Signing out…" : "Sign out"}
    </button>
  </span>;
}
