"use client";

/* eslint-disable @next/next/no-img-element -- Staff profile URLs are server verified and should not enter the public optimizer cache. */
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { adminRequest, AdminRequestError, deliveryMessage, requestMessage, type AgentAccount, type Delivery } from "@/lib/admin-client";
import { AgentBadges } from "./admin-agents";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/action-notifications";

export function AgentDetails({ id }: {
  id: string;
}) {
  const photoDialog = useRef<HTMLDialogElement>(null);
  const [agent, setAgent] = useState<AgentAccount | null>(null);
  const [etag, setEtag] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [revision, setRevision] = useState(0);
  const [mode, setMode] = useState("NORMAL");
  const [reason, setReason] = useState("");
  const [action, setAction] = useState<"invitation" | "status" | null>(null);
  const path = `/api/v1/admin/agents/${id}`;
  useEffect(() => {
    const controller = new AbortController();
    adminRequest<{
      data: AgentAccount;
    }>(path, undefined, controller.signal).then(({ payload, etag: version }) => {
      if (!controller.signal.aborted) {
        setAgent(payload.data);
        setEtag(version ?? payload.data.etag);
        setBlocked(false);
      }
    }).catch(caught => {
      if (!controller.signal.aborted)
        setError(requestMessage(caught));
    });
    return () => controller.abort();
  }, [path, revision]);
  function reload() { setAgent(null); setError(""); setAction(null); setRevision(value => value + 1); }
  async function mutate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!agent || busy || blocked || !etag)
      return;
    const trimmedReason = reason.trim();
    if (action === "status" && agent.accountStatus === "ACTIVE" && mode === "EMERGENCY" && !trimmedReason)
      return;
    setBusy(true);
    setError("");
    try {
      if (action === "invitation") {
        const { payload } = await adminRequest<{
          data: {
            delivery: Delivery;
          };
        }>(`${path}/invitations`, { method: "POST", body: {}, etag });
        if (payload.data.delivery === "SENT")
          notifySuccess(deliveryMessage(payload.data.delivery), "Invitation accepted by provider");
        else
          notifyWarning(deliveryMessage(payload.data.delivery), "Invitation needs attention");
        // A successful replacement advances the account version; re-read before another action.
        reload();
      } else {
        const activating = agent.accountStatus === "DEACTIVATED";
        const body = activating ? { accountStatus: "ACTIVE" } : { accountStatus: "DEACTIVATED", mode, ...(mode === "EMERGENCY" ? { reason: trimmedReason } : {}) };
        const { payload, etag: version } = await adminRequest<{
          data: AgentAccount;
        }>(`${path}/account-status`, { method: "PATCH", body, etag });
        setAgent(payload.data);
        setEtag(version ?? payload.data.etag);
        setAction(null);
        setReason("");
        notifySuccess(activating ? "Account reactivated. The agent must sign in again. Previously published listings stay unpublished, and an unfinished invitation must still be accepted." : "Account deactivated. The agent has been signed out, and unused account links no longer work.", "Agent account updated");
      }
    } catch (caught) {
      const validation = caught instanceof AdminRequestError && caught.fields.length ? ` ${caught.fields.map(field => field.message).join(" ")}` : "";
      setError(requestMessage(caught) + validation);
      notifyError("Could not confirm the account action. Reload latest details before retrying.", "Agent action unconfirmed");
      if (!(caught instanceof AdminRequestError) || caught.status === 412 || caught.status >= 500 || caught.status === 0)
        setBlocked(true);
    } finally {
      setBusy(false);
    }
  }
  return <>
    <Link className="admin-back-link" href="/admin/agents">← Back to agents</Link>
    {error && <div className="admin-alert error" role="alert">
      <p>
        {error}
      </p>
      <button className="admin-button secondary" disabled={busy} type="button" onClick={reload}>Reload latest details</button>
    </div>}
    {!agent ? !error && <div className="admin-card admin-loading" role="status">Loading agent details…</div> : <>
      <div className="admin-page-heading">
        <div className="admin-agent-heading">
          {agent.photoUrl ? <button
        className="admin-agent-photo-button"
        type="button"
        onClick={() => photoDialog.current?.showModal()}
        aria-label={`View full-size photo of ${agent.name}`}
      >
            <img src={agent.photoUrl} alt="" width={72} height={72} referrerPolicy="no-referrer" />
          </button> : <span className="admin-agent-photo-fallback" aria-label={`${agent.name} has no profile photo`}>
            {agent.name.trim().split(/\s+/).slice(0, 2).map(part => part[0]?.toUpperCase()).join("")}
          </span>}
          <div>
            <p className="admin-eyebrow">AGENT ACCOUNT</p>
            <h1>
              {agent.name}
            </h1>
            <AgentBadges agent={agent} />
          </div>
        </div>
        <button className="admin-button secondary" type="button" disabled={busy} onClick={reload}>Refresh details</button>
      </div>
      {agent.photoUrl && <dialog ref={photoDialog} className="admin-agent-photo-dialog" aria-label={`${agent.name} profile photo`} onClick={event => {
        if (event.target === event.currentTarget)
          photoDialog.current?.close();
      }}>
        <div>
          <button className="admin-agent-photo-close" type="button" onClick={() => photoDialog.current?.close()} aria-label="Close photo preview">Close ×</button>
          <img src={agent.photoUrl} alt={`${agent.name} profile photo`} referrerPolicy="no-referrer" />
        </div>
      </dialog>}
      <div className="admin-detail-columns">
        <section className="admin-card">
          <h2>Account details</h2>
          <dl className="admin-definition-list">
            <dt>Email address</dt>
            <dd>
              {agent.email}
            </dd>
            <dt>Phone number</dt>
            <dd>
              {agent.phone}
            </dd>
            <dt>Account created</dt>
            <dd>
              {new Date(agent.createdAt).toLocaleString("en-NG")}
            </dd>
            <dt>Password activated</dt>
            <dd>
              {agent.passwordActivatedAt ? new Date(agent.passwordActivatedAt).toLocaleString("en-NG") : "Not activated"}
            </dd>
            <dt>Invitation</dt>
            <dd>
              {agent.invitation.status === "PENDING" ? "Awaiting acceptance (delivery unconfirmed)" : agent.invitation.status.toLowerCase()}
            </dd>
            <dt>Invitation expires</dt>
            <dd>
              {agent.invitation.expiresAt ? new Date(agent.invitation.expiresAt).toLocaleString("en-NG") : "—"}
            </dd>
            {agent.biography && <>
              <dt>Biography</dt>
              <dd>
                {agent.biography}
              </dd>
            </>}
          </dl>
        </section>
        <section className="admin-card">
          <h2>Account access</h2>
          <p>Activation and account status are separate. Active agents can sign in only after accepting their invitation and setting a password.</p>
          <div className="admin-access-actions">
            <button
            className="admin-button secondary"
            type="button"
            disabled={busy || blocked || !etag || !!agent.passwordActivatedAt || agent.accountStatus !== "ACTIVE"}
            onClick={() => { setAction("invitation"); setError(""); }}
          >Resend invitation</button>
            <button
            className="admin-button secondary"
            type="button"
            disabled={busy || blocked || !etag}
            onClick={() => { setAction("status"); setMode("NORMAL"); setReason(""); setError(""); }}
          >
              {agent.accountStatus === "ACTIVE" ? "Deactivate account" : "Reactivate account"}
            </button>
          </div>
          {(!!agent.passwordActivatedAt || agent.accountStatus !== "ACTIVE") && <p className="admin-fine-print">Invitations can only be resent to active, unactivated agents.</p>}
          {action && <form className="admin-confirm-form" onSubmit={mutate} aria-busy={busy}>
            <h3>
              {action === "invitation" ? "Replace the invitation?" : agent.accountStatus === "ACTIVE" ? "Deactivate this agent?" : "Reactivate this agent?"}
            </h3>
            {action === "invitation" ? <p>The previous activation link will stop working. The backend will attempt to send a new invitation. The result will confirm whether it was sent.</p> : agent.accountStatus === "DEACTIVATED" ? <p>This restores account eligibility. It does not restore old sessions, activate the password or republish properties.</p> : <>
              <div className="admin-field">
                <label htmlFor="deactivation-mode">Deactivation mode</label>
                <select id="deactivation-mode" value={mode} onChange={event => setMode(event.target.value)} disabled={busy}>
                  <option value="NORMAL">Normal — reassign all properties first</option>
                  <option value="EMERGENCY">Emergency — revoke access immediately</option>
                </select>
              </div>
              {mode === "EMERGENCY" ? <>
                <p className="admin-alert error">Emergency deactivation signs the agent out, invalidates unused account links, and moves their public listings to Draft. You can reassign properties later. Listings will not be republished automatically.</p>
                <div className="admin-field">
                  <label htmlFor="deactivation-reason">Emergency reason</label>
                  <textarea id="deactivation-reason" name="reason" value={reason} onChange={event => setReason(event.target.value)} minLength={1} maxLength={1000} required disabled={busy} />
                </div>
              </> : <p>Reassign all of this agent&apos;s properties, including archived listings, before deactivating the account. Deactivation signs the agent out and invalidates unused account links.</p>}
            </>}
            <div className="admin-actions">
              <button className="admin-button" disabled={busy || blocked || (action === "status" && agent.accountStatus === "ACTIVE" && mode === "EMERGENCY" && !reason.trim())} type="submit">
                {busy ? "Saving…" : action === "invitation" ? "Replace & resend invitation" : agent.accountStatus === "ACTIVE" ? "Confirm deactivation" : "Confirm reactivation"}
              </button>
              <button className="admin-button secondary" disabled={busy} type="button" onClick={() => setAction(null)}>Cancel</button>
            </div>
          </form>}
        </section>
      </div>
    </>}
  </>;
}
