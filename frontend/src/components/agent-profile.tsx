"use client";

import Image from "next/image";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ToastNotice, useConfirmation } from "./portal-feedback";
import { ImageEditor } from "./image-editor";
import { imageFileError, safeImageFileName, sendImageBytes, type SignedUpload } from "@/lib/property-gallery";
import { cloudinaryDelivery } from "@/lib/cloudinary-delivery";
import { resourceVersionFromResponse } from "@/lib/resource-version";
import { notifyError, queueNotificationForRedirect } from "@/lib/action-notifications";

type Profile = {
  id: string;
  name: string;
  email: string;
  phone: string;
  photoUrl: string | null;
  biography: string | null;
  role: "AGENT";
};

type Field = "name" | "phone" | "biography" | "currentPassword" | "newPassword";

type Failure = {
  message: string;
  fields: Partial<Record<Field, string>>;
};

const phonePattern = /^\+[1-9]\d{7,14}$/;

async function responseError(response: Response): Promise<Failure> {
  if (response.status === 401)
    window.location.replace("/staff/sign-in?reason=session");
  const payload = await response.json().catch(() => null);
  const code = payload?.error?.code;
  const fields: Failure["fields"] = {};
  if (Array.isArray(payload?.error?.fields))
    for (const item of payload.error.fields) {
      if (item && typeof item.path === "string" && typeof item.message === "string")
        fields[item.path as Field] = item.message;
    }
  return {
    message: response.status === 412 ? "Your profile changed. Reload it before saving again." :
      response.status === 401 ? "Your session has expired. Sign in again to continue." :
        response.status === 429 ? "Too many photo or password attempts. Wait a minute, then try again." :
          code === "INVALID_IMAGE" ? "This photo could not be checked. Export it as a fresh JPEG, PNG or WebP image and try again. Your current photo is unchanged." :
            code === "PAYLOAD_TOO_LARGE" ? "Choose a smaller photo, up to 5 MB." :
              code === "UPLOAD_LIMIT" ? "Several photo uploads are still being cleaned up. Wait a few minutes, then try again." :
                response.status >= 500 ? "The profile service is temporarily unavailable. Your saved details are unchanged; try again shortly." :
                  typeof payload?.error?.message === "string" ? payload.error.message : "The request could not be completed.", fields
  };
}

export function AgentProfile() {
  const confirmation = useConfirmation();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [etag, setEtag] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [biography, setBiography] = useState("");
  const [error, setError] = useState("");
  const [fields, setFields] = useState<Failure["fields"]>({});
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const [selectedPhoto, setSelectedPhoto] = useState<File | null>(null);
  const [pendingPhoto, setPendingPhoto] = useState<{
    file: File;
    assetId?: string;
  } | null>(null);
  const [photoProgress, setPhotoProgress] = useState(0);
  const actionBusy = useRef(false);
  const profileDirty = !!profile && (
    name.trim() !== profile.name.trim()
    || phone.trim() !== profile.phone.trim()
    || (biography.trim() || null) !== (profile.biography?.trim() || null)
  );
  const profileValid = !!name.trim()
    && name.trim().length <= 120
    && phonePattern.test(phone.trim())
    && biography.length <= 1000;
  function accept(data: Profile, tag: string | null) {
    setProfile(data);
    setEtag(tag ?? "");
    setName(data.name);
    setPhone(data.phone);
    setBiography(data.biography ?? "");
    window.dispatchEvent(new CustomEvent("agent-profile-updated", { detail: { name: data.name, photoUrl: data.photoUrl } }));
  }
  async function load(signal?: AbortSignal) {
    const response = await fetch("/api/v1/me", { cache: "no-store", credentials: "same-origin", signal });
    if (!response.ok)
      throw new Error((await responseError(response)).message);
    const payload = await response.json() as {
      data: Profile;
    };
    if (signal?.aborted)
      return;
    if (payload.data.role !== "AGENT")
      throw new Error("An agent account is required.");
    accept(payload.data, resourceVersionFromResponse(response, payload.data));
    setError("");
    setFields({});
  }
  async function refreshPhotoVersion() {
    try {
      const response = await fetch("/api/v1/me", { cache: "no-store", credentials: "same-origin" });
      if (!response.ok)
        throw new Error((await responseError(response)).message);
      const payload = await response.json() as { data: Profile };
      const version = resourceVersionFromResponse(response, payload.data);
      if (payload.data.role !== "AGENT" || !version)
        throw new Error("The latest profile version is unavailable.");
      // Keep the edited form fields and pending file while refreshing the photo precondition.
      setProfile(payload.data);
      setEtag(version);
      setError("Latest profile version loaded. Retry the photo upload.");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The latest profile version is unavailable.");
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/v1/me", { cache: "no-store", credentials: "same-origin", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok)
          throw new Error((await responseError(response)).message);
        const payload = await response.json() as {
          data: Profile;
        };
        if (payload.data.role !== "AGENT")
          throw new Error("An agent account is required.");
        if (!controller.signal.aborted) {
          setProfile(payload.data);
          setEtag(resourceVersionFromResponse(response, payload.data) ?? "");
          setName(payload.data.name);
          setPhone(payload.data.phone);
          setBiography(payload.data.biography ?? "");
        }
      }).catch(caught => {
        if (!controller.signal.aborted)
          setError(caught instanceof Error ? caught.message : "Profile unavailable.");
      });
    return () => controller.abort();
  }, []);
  async function update(body: object, success: string) {
    if (actionBusy.current || !etag)
      return;
    actionBusy.current = true;
    setBusy(true);
    setError("");
    setFields({});
    try {
      const response = await fetch("/api/v1/me", {
        method: "PATCH", credentials: "same-origin", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Prime-Haven-CSRF": "1", "X-Resource-Version": etag }, body: JSON.stringify(body)
      });
      if (!response.ok) {
        const failure = await responseError(response);
        setFields(failure.fields);
        throw new Error(failure.message);
      }
      const payload = await response.json() as {
        data: Profile;
      };
      accept(payload.data, resourceVersionFromResponse(response, payload.data));
      setNotice(success);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The connection was interrupted.");
      notifyError("Could not confirm the profile change. Reload latest details before retrying.", "Profile update unconfirmed");
    } finally {
      actionBusy.current = false;
      setBusy(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profileDirty || busy || !etag)
      return;
    if (!name.trim() || !phonePattern.test(phone.trim()) || biography.length > 1000) {
      setFields({
        name: !name.trim() ? "Enter your name." : undefined, phone: !phonePattern.test(phone.trim()) ? "Use international format, for example +2348012345678." : undefined,
        biography: biography.length > 1000 ? "Keep the biography under 1,000 characters." : undefined
      });
      return;
    }
    void update({ name: name.trim(), phone: phone.trim(), biography: biography.trim() || null }, "Profile saved. Public property contact cards will show the updated details.");
  }
  async function upload(file: File | undefined) {
    if (!file || actionBusy.current || !etag)
      return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 5_000_000 || !file.size) {
      setError("Choose a JPEG, PNG or WebP image up to 5 MB.");
      return;
    }
    actionBusy.current = true;
    setBusy(true);
    setError("");
    let assetId = pendingPhoto?.file === file ? pendingPhoto.assetId : undefined;
    try {
      const verify = async (id: string) => fetch(`/api/v1/me/photo/uploads/${id}/verification`, {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Prime-Haven-CSRF": "1", "X-Resource-Version": etag }, body: "{}"
      });
      if (assetId) {
        const previous = await verify(assetId);
        if (previous.ok) {
          const payload = await previous.json() as {
            data: Profile;
          };
          accept(payload.data, resourceVersionFromResponse(previous, payload.data));
          setPendingPhoto(null);
          setNotice("Profile photo updated.");
          return;
        }
        if (![404, 409, 422].includes(previous.status))
          throw new Error((await responseError(previous)).message);
      }
      const authorized = await fetch("/api/v1/me/photo/uploads", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Prime-Haven-CSRF": "1", "X-Resource-Version": etag },
        body: JSON.stringify({ fileName: safeImageFileName(file.type), byteSize: file.size, mimeType: file.type })
      });
      if (!authorized.ok)
        throw new Error((await responseError(authorized)).message);
      const intent = (await authorized.json() as {
        data: SignedUpload;
      }).data;
      assetId = intent.assetId;
      setPendingPhoto({ file, assetId });
      setPhotoProgress(0);
      let uploadError: Error | null = null;
      try {
        await sendImageBytes(intent, file, setPhotoProgress, new AbortController().signal);
      } catch (caught) {
        uploadError = caught instanceof Error ? caught : new Error("Upload interrupted.");
      }
      const response = await verify(assetId);
      if (!response.ok)
        throw new Error(uploadError?.message ?? (await responseError(response)).message);
      const payload = await response.json() as {
        data: Profile;
      };
      accept(payload.data, resourceVersionFromResponse(response, payload.data));
      setPendingPhoto(null);
      setNotice("Profile photo updated.");
    } catch (caught) {
      setPendingPhoto({ file, assetId });
      setError(caught instanceof Error ? caught.message : "Upload failed. Your current photo is unchanged.");
      notifyError("Could not confirm the photo update. Reload the profile before retrying.", "Photo update unconfirmed");
    } finally {
      actionBusy.current = false;
      setBusy(false);
      if (fileInput.current)
        fileInput.current.value = "";
    }
  }
  async function removePhoto() {
    if (!profile?.photoUrl || !await confirmation.ask("Remove profile photo?", "Your public property contact cards will show the fallback avatar.", "Remove photo"))
      return;
    await update({ photoUrl: null }, "Profile photo removed.");
  }
  async function changePassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (passwordBusy || !currentPassword || Array.from(newPassword).length < 10 || new TextEncoder().encode(newPassword).length > 72) {
      setPasswordError("Enter your current password and a new password of at least 10 characters. If you used emoji or accented letters, try a shorter password.");
      return;
    }
    setPasswordBusy(true);
    setPasswordError("");
    try {
      const response = await fetch("/api/v1/me/password", {
        method: "PUT", credentials: "same-origin",
        headers: { "Content-Type": "application/json", "X-Prime-Haven-CSRF": "1" }, body: JSON.stringify({ currentPassword, newPassword })
      });
      if (!response.ok)
        throw new Error((await responseError(response)).message);
      setCurrentPassword("");
      setNewPassword("");
      queueNotificationForRedirect("Your password was changed. Sign in with the new password.");
      window.location.replace("/staff/sign-in?reason=password-changed");
    } catch (caught) {
      setPasswordError(caught instanceof Error ? caught.message : "Password change failed.");
      notifyError("Could not confirm the password change. Check the message below before retrying.", "Password change unconfirmed");
      setPasswordBusy(false);
    }
  }
  return <>
    {confirmation.element}
    <ToastNotice message={notice} onDismiss={() => setNotice("")} />
    <div className="admin-page-heading">
      <div>
        <p className="admin-eyebrow">YOUR PRESENCE</p>
        <h1>My profile</h1>
        <p>Keep your public contact information up to date.</p>
      </div>
    </div>
    {error && <p className="admin-alert error" role="alert">
      {error}
    </p>}
    {!profile ? <button className="admin-button secondary" type="button" onClick={() => void load().catch(caught => setError(String(caught)))}>Reload profile</button> : <div className="staff-settings-grid">
      <section className="admin-card">
        <h2>Public agent profile</h2>
        <p>These details appear on your published property contact cards. Your email remains private.</p>
        <div className="staff-profile-photo">
          {profile.photoUrl ? <Image src={cloudinaryDelivery(profile.photoUrl, 192)} alt="Current profile" width={96} height={96} unoptimized /> : <span className="staff-profile-avatar" aria-label="No profile photo">
            {profile.name.slice(0, 1)}
          </span>}
          <div className="staff-profile-photo-details">
            <div className="staff-profile-photo-actions">
            <label className="admin-button secondary staff-file-button">Choose photo<input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" disabled={busy} onChange={event => {
            const file = event.target.files?.[0]; const validation = file && imageFileError(file); if (validation)
              setError(validation);
            else
              setSelectedPhoto(file ?? null); event.target.value = "";
          }} />
            </label>
            {profile.photoUrl && <button className="admin-button secondary" type="button" disabled={busy} onClick={() => void removePhoto()}>Remove photo</button>}
            </div>
            <small>JPEG, PNG or WebP, up to 5 MB. Review the crop before uploading.</small>
          </div>
        </div>
        <form className="admin-form staff-form" onSubmit={save}>
          <div className="admin-field">
            <label htmlFor="profile-name">Name</label>
            <input
          id="profile-name"
          value={name}
          maxLength={120}
          required
          aria-invalid={!!fields.name}
          onChange={event => setName(event.target.value)}
         />
            {fields.name && <small className="admin-field-error">
              {fields.name}
            </small>}
          </div>
          <div className="admin-field">
            <label htmlFor="profile-phone">WhatsApp-capable phone</label>
            <input
            id="profile-phone"
            type="tel"
            value={phone}
            maxLength={16}
            required
            aria-invalid={!!fields.phone}
            onChange={event => setPhone(event.target.value)}
           />
            {fields.phone && <small className="admin-field-error">
              {fields.phone}
            </small>}
          </div>
          <div className="admin-field">
            <label htmlFor="profile-bio">About yourself <span className="staff-muted">(optional)</span>
            </label>
            <textarea
            id="profile-bio"
            value={biography}
            maxLength={1000}
            placeholder="For example: I help clients find homes across Lagos and enjoy explaining each neighbourhood's character."
            onChange={event => setBiography(event.target.value)}
           />
            <small>This introduction appears on your public property contact cards.</small>
            {fields.biography && <small className="admin-field-error">
              {fields.biography}
            </small>}
          </div>
          <p className="staff-muted">Account email: {profile.email}
          </p>
          <div className="admin-actions">
            <button className="admin-button" disabled={busy || !etag || !profileDirty || !profileValid} type="submit">
              {busy ? "Saving…" : "Save profile"}
            </button>
            <button
            className="admin-button secondary"
            disabled={busy}
            type="button"
            onClick={() => void load().catch(caught => setError(String(caught)))}
          >Reload latest</button>
          </div>
        </form>
      </section>
      <section className="admin-card">
        <h2>Change password</h2>
        <p>Changing your password signs out every session. Sign in again with the new password.</p>
        <form className="admin-form staff-form" onSubmit={event => void changePassword(event)}>
        <div className="admin-field">
            <label htmlFor="current-password">Current password</label>
            <input
          id="current-password"
          type="password"
          autoComplete="current-password"
          required
          value={currentPassword}
          onChange={event => setCurrentPassword(event.target.value)}
         />
          </div>
        <div className="admin-field">
            <label htmlFor="new-password">New password</label>
            <input
          id="new-password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          value={newPassword}
          onChange={event => setNewPassword(event.target.value)}
         />
            <small>Use at least 10 characters. Long passwords with emoji or accented letters may need shortening.</small>
          </div>
        {passwordError && <p className="admin-alert error" role="alert">
            {passwordError}
          </p>}
          <button
            className="admin-button"
            disabled={passwordBusy || !currentPassword || currentPassword === newPassword
              || Array.from(newPassword).length < 10
              || new TextEncoder().encode(newPassword).length > 72}
            type="submit"
          >
            {passwordBusy ? "Changing…" : "Change password"}
          </button>
        </form>
      </section>
    </div>}
    {busy && pendingPhoto && <p role="status">Uploading photo: {photoProgress}%</p>}
    {!busy && pendingPhoto && error && <div className="admin-actions">
      <button className="admin-button secondary" type="button" onClick={() => void upload(pendingPhoto.file)}>Retry photo upload</button>
      <button className="admin-button secondary" type="button" onClick={() => void refreshPhotoVersion()}>Refresh version for photo retry</button>
    </div>}
    {selectedPhoto && <ImageEditor
      file={selectedPhoto}
      mode="profile"
      onCancel={() => setSelectedPhoto(null)}
      onSave={file => { setSelectedPhoto(null); setPendingPhoto(null); void upload(file); }}
     />}
  </>;
}
