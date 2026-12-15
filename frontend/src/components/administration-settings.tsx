"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { adminRequest, AdminRequestError, requestMessage, type Pagination } from "@/lib/admin-client";
import { ToastNotice, useConfirmation } from "./portal-feedback";
import { notifyError } from "@/lib/action-notifications";
import { amenityIconKey, OutlineIcon } from "./property-icons";
import { AmenityIconPicker } from "./amenity-icon-picker";

type SocialLink = {
  label: string;
  url: string;
};

type Settings = {
  contactEmail: string;
  administratorNotificationEmail: string | null;
  phone: string;
  whatsappNumber: string;
  address: string;
  socialLinks: SocialLink[];
  featuredPropertyCount: number;
  updatedAt: string;
  etag: string;
};

type SettingsForm = Pick<Settings, "contactEmail" | "phone" | "whatsappNumber" | "address" | "socialLinks" | "featuredPropertyCount"> & {
  administratorNotificationEmail: string;
};

function settingsFingerprint(value: SettingsForm | Settings) {
  return JSON.stringify({
    contactEmail: value.contactEmail.trim(),
    administratorNotificationEmail: value.administratorNotificationEmail?.trim().toLowerCase() ?? "",
    phone: value.phone.trim(),
    whatsappNumber: value.whatsappNumber.trim(),
    address: value.address.trim(),
    socialLinks: value.socialLinks.map(link => ({ label: link.label.trim(), url: link.url.trim() })),
    featuredPropertyCount: value.featuredPropertyCount,
  });
}

type Amenity = {
  id: string;
  name: string;
  iconKey: string | null;
  isActive: boolean;
  updatedAt: string;
  etag: string;
};

type AmenityPage = {
  data: Amenity[];
  pagination: Pagination;
};

const phone = /^\+[1-9]\d{7,14}$/;

function validateSettings(form: SettingsForm) {
  const errors: Record<string, string> = {};
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.contactEmail.trim()))
    errors.contactEmail = "Enter a valid email address.";
  const notificationEmail = form.administratorNotificationEmail.trim().toLowerCase();
  if (notificationEmail) {
    const domain = notificationEmail.slice(notificationEmail.lastIndexOf("@") + 1);
    if (notificationEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(notificationEmail))
      errors.administratorNotificationEmail = "Enter a valid email address or leave this blank to pause administrator notifications.";
    else if (/(?:^|\.)(?:example|test|invalid|localhost)$/.test(domain) || /^(?:example\.com|example\.net|example\.org)$/.test(domain))
      errors.administratorNotificationEmail = "Use an operational email address, not a fictional placeholder domain.";
  }
  if (!phone.test(form.phone.trim()))
    errors.phone = "Use international format, for example +2348012345678.";
  if (!phone.test(form.whatsappNumber.trim()))
    errors.whatsappNumber = "Use international format, for example +2348012345678.";
  if (!form.address.trim() || form.address.length > 300)
    errors.address = "Enter an address of 1–300 characters.";
  if (!Number.isInteger(form.featuredPropertyCount) || form.featuredPropertyCount < 0 || form.featuredPropertyCount > 6)
    errors.featuredPropertyCount = "Choose a number from 0 to 6.";
  for (const [index, link] of form.socialLinks.entries()) {
    if (!link.label.trim() || link.label.length > 40)
      errors[`socialLinks.${index}.label`] = "Enter a label of 1–40 characters.";
    try {
      const url = new URL(link.url.trim());
      if (!["https:", "http:"].includes(url.protocol) || url.username || url.password)
        throw new Error();
    } catch {
      errors[`socialLinks.${index}.url`] = "Enter a valid public HTTP or HTTPS URL.";
    }
  }
  if (new Set(form.socialLinks.map(item => item.label.trim().toLowerCase())).size !== form.socialLinks.length)
    errors.socialLinks = "Social link labels must be unique.";
  return errors;
}

const settingsMessage = (error: unknown) => error instanceof AdminRequestError && error.status === 412
  ? "This record changed. Reload the latest version before trying again." : requestMessage(error);

function AmenityActionMenu({ item, pending, onEdit, onToggle, onDelete }: {
  item: Amenity;
  pending: boolean;
  onEdit: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open)
      return;
    function closeOutside(event: PointerEvent) {
      if (!menu.current?.contains(event.target as Node))
        menu.current?.removeAttribute("open");
    }
    function closeEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        menu.current?.removeAttribute("open");
        menu.current?.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeEscape);
    };
  }, [open]);

  function act(action: () => void) {
    menu.current?.removeAttribute("open");
    action();
  }

  return <details className="staff-amenity-actions" ref={menu} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary aria-label={`Actions for ${item.name}`} onClick={event => { if (pending) event.preventDefault(); }}>
      <span aria-hidden="true">⋯</span>
    </summary>
    <div className="staff-amenity-action-menu">
      <button type="button" disabled={pending} onClick={() => act(onEdit)}>Edit</button>
      <button type="button" disabled={pending} onClick={() => act(onToggle)}>{item.isActive ? "Deactivate" : "Reactivate"}</button>
      <button type="button" disabled={pending} onClick={() => act(onDelete)}>Delete</button>
    </div>
  </details>;
}

export function AdministrationSettings() {
  const confirmation = useConfirmation();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [form, setForm] = useState<SettingsForm>({ contactEmail: "", administratorNotificationEmail: "", phone: "", whatsappNumber: "", address: "", socialLinks: [], featuredPropertyCount: 6 });
  const [settingsError, setSettingsError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [amenityResult, setAmenityResult] = useState<AmenityPage | null>(null);
  const [amenityError, setAmenityError] = useState("");
  const [amenityFilter, setAmenityFilter] = useState("all");
  const [amenityPage, setAmenityPage] = useState(1);
  const [newAmenity, setNewAmenity] = useState("");
  const [newIconKey, setNewIconKey] = useState("");
  const [activeTab, setActiveTab] = useState<"settings" | "amenities">("settings");
  const [editing, setEditing] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [editingIconKey, setEditingIconKey] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  const [settingsRevision, setSettingsRevision] = useState(0);
  const [amenityRevision, setAmenityRevision] = useState(0);
  const settingsDirty = !!settings && settingsFingerprint(form) !== settingsFingerprint(settings);
  const settingsValid = !Object.keys(validateSettings(form)).length;
  useEffect(() => {
    const controller = new AbortController();
    adminRequest<{
      data: Settings;
    }>("/api/v1/admin/settings", undefined, controller.signal).then(({ payload, etag }) => {
      if (controller.signal.aborted)
        return;
      const data = { ...payload.data, etag: etag ?? payload.data.etag };
      setSettings(data);
      setForm({ contactEmail: data.contactEmail, administratorNotificationEmail: data.administratorNotificationEmail ?? "", phone: data.phone, whatsappNumber: data.whatsappNumber, address: data.address, socialLinks: data.socialLinks, featuredPropertyCount: data.featuredPropertyCount });
      setSettingsError("");
      setFieldErrors({});
    }).catch(caught => {
      if (!controller.signal.aborted)
        setSettingsError(settingsMessage(caught));
    });
    return () => controller.abort();
  }, [settingsRevision]);
  useEffect(() => {
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setAmenityResult(null);
        setAmenityError("");
      }
    });
    const query = new URLSearchParams({ page: String(amenityPage), pageSize: "20" });
    if (amenityFilter !== "all")
      query.set("isActive", amenityFilter);
    adminRequest<AmenityPage>(`/api/v1/admin/amenities?${query}`, undefined, controller.signal).then(({ payload }) => {
      if (!controller.signal.aborted) {
        setAmenityResult(payload);
        setAmenityError("");
      }
    }).catch(caught => {
      if (!controller.signal.aborted)
        setAmenityError(settingsMessage(caught));
    });
    return () => controller.abort();
  }, [amenityPage, amenityFilter, amenityRevision]);
  function updateForm<K extends keyof typeof form>(key: K, value: (typeof form)[K]) { setForm(previous => ({ ...previous, [key]: value })); setFieldErrors(previous => ({ ...previous, [key]: "" })); }
  function social(index: number, key: keyof SocialLink, value: string) { updateForm("socialLinks", form.socialLinks.map((item, i) => i === index ? { ...item, [key]: value } : item)); }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || busy.current || !settingsDirty)
      return;
    const errors = validateSettings(form);
    setFieldErrors(errors);
    if (Object.keys(errors).length)
      return;
    busy.current = true;
    setPending(true);
    setSettingsError("");
    try {
      const { payload, etag } = await adminRequest<{
        data: Settings;
      }>("/api/v1/admin/settings", { method: "PATCH", body: { ...form, administratorNotificationEmail: form.administratorNotificationEmail.trim() || null, socialLinks: form.socialLinks.map(item => ({ label: item.label.trim(), url: item.url.trim() })) }, etag: settings.etag });
      const data = { ...payload.data, etag: etag ?? payload.data.etag };
      setSettings(data);
      setForm({ contactEmail: data.contactEmail, administratorNotificationEmail: data.administratorNotificationEmail ?? "", phone: data.phone, whatsappNumber: data.whatsappNumber, address: data.address, socialLinks: data.socialLinks, featuredPropertyCount: data.featuredPropertyCount });
      setNotice("Settings saved. The administrator notification address is private.");
    } catch (caught) {
      setSettingsError(settingsMessage(caught));
      notifyError("Could not confirm the settings update. Reload the latest settings before retrying.", "Settings update unconfirmed");
      if (caught instanceof AdminRequestError)
        setFieldErrors(Object.fromEntries(caught.fields.map(item => [item.path, item.message])));
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  async function createAmenity(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newAmenity.trim();
    if (!name || name.length > 120 || busy.current)
      return;
    busy.current = true;
    setPending(true);
    setAmenityError("");
    try {
      await adminRequest("/api/v1/admin/amenities", { method: "POST", body: { name, iconKey: newIconKey || null } });
      setNewAmenity("");
      setNewIconKey("");
      setNotice("Amenity added.");
      setAmenityRevision(value => value + 1);
    } catch (caught) {
      setAmenityError(settingsMessage(caught));
      notifyError("Could not confirm amenity creation. Check the list before trying again.", "Amenity creation unconfirmed");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  async function changeAmenity(item: Amenity, body: {
    name?: string;
    iconKey?: string | null;
    isActive?: boolean;
  }) {
    if (busy.current)
      return;
    if ("isActive" in body && !await confirmation.ask(body.isActive ? "Reactivate amenity?" : "Deactivate amenity?", body.isActive ? "This option will be available for new property selections again." : "Existing property associations will be preserved. The option will be hidden from new selections.", body.isActive ? "Reactivate" : "Deactivate"))
      return;
    busy.current = true;
    setPending(true);
    setAmenityError("");
    try {
      await adminRequest(`/api/v1/admin/amenities/${item.id}`, { method: "PATCH", body, etag: item.etag });
      setEditing(null);
      setNotice("Amenity updated. Existing property associations were preserved.");
      setAmenityRevision(value => value + 1);
    } catch (caught) {
      setAmenityError(settingsMessage(caught));
      notifyError("Could not confirm the amenity update. Reload the list before retrying.", "Amenity update unconfirmed");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  async function deleteAmenity(item: Amenity) {
    if (busy.current)
      return;
    busy.current = true;
    setPending(true);
    setAmenityError("");
    try {
      const { payload } = await adminRequest<{ data: Amenity & { propertyCount: number; publishedCount: number } }>(
        `/api/v1/admin/amenities/${item.id}/deletion-preview`
      );
      const counts = payload.data;
      const confirmed = await confirmation.ask(
        `Delete ${item.name}?`,
        `This permanently removes the amenity from ${counts.propertyCount} ${counts.propertyCount === 1 ? "property" : "properties"}, including ${counts.publishedCount} published ${counts.publishedCount === 1 ? "listing" : "listings"}. Properties and their publication status will remain. This cannot be undone.`,
        "Delete amenity"
      );
      if (!confirmed)
        return;
      await adminRequest(`/api/v1/admin/amenities/${item.id}`, {
        method: "DELETE", body: { propertyCount: counts.propertyCount, publishedCount: counts.publishedCount }, etag: counts.etag
      });
      setEditing(null);
      setNotice("Amenity deleted. Associated properties were preserved.");
      setAmenityRevision(value => value + 1);
    } catch (caught) {
      setAmenityError(settingsMessage(caught));
      notifyError("Could not confirm deletion. Reload the amenity list before retrying.", "Amenity deletion unconfirmed");
    } finally {
      busy.current = false;
      setPending(false);
    }
  }
  return <>
    {confirmation.element}
    <ToastNotice message={notice} onDismiss={() => setNotice("")} />
    <div className="admin-page-heading">
      <div>
        <p className="admin-eyebrow">PUBLIC INFORMATION</p>
        <h1>Settings</h1>
        <p>Manage homepage featured properties, agency contact details and amenities.</p>
      </div>
    </div>
    <div className="staff-settings-tabs" role="tablist" aria-label="Administrator settings sections" onKeyDown={event => {
      const next = event.key === "ArrowRight" || event.key === "End" ? "amenities" : event.key === "ArrowLeft" || event.key === "Home" ? "settings" : null;
      if (next) {
        event.preventDefault();
        setActiveTab(next);
        document.getElementById(`staff-tab-${next}`)?.focus();
      }
    }}>
      <button id="staff-tab-settings" type="button" role="tab" aria-controls="staff-panel-settings" aria-selected={activeTab === "settings"} tabIndex={activeTab === "settings" ? 0 : -1} onClick={() => setActiveTab("settings")}>Website settings</button>
      <button id="staff-tab-amenities" type="button" role="tab" aria-controls="staff-panel-amenities" aria-selected={activeTab === "amenities"} tabIndex={activeTab === "amenities" ? 0 : -1} onClick={() => setActiveTab("amenities")}>Amenities</button>
    </div>
    <div className="staff-settings-grid">
      <section id="staff-panel-settings" className="admin-card staff-settings-panel" role="tabpanel" aria-labelledby="staff-tab-settings" data-mobile-active={activeTab === "settings"}>
        <h2>Website settings</h2>
        <p>Public contact details appear on the Contact page. The administrator notification address stays private. The featured count controls how many selected properties appear on the homepage. Branding and the concept notice are fixed.</p>
      {settingsError && <p className="admin-alert error" role="alert">
          {settingsError}
        </p>}
      {!settings ? <button className="admin-button secondary" type="button" onClick={() => setSettingsRevision(value => value + 1)}>Retry loading</button> : <form className="admin-form staff-form" onSubmit={event => void save(event)}>
        {([["contactEmail", "Contact email", "email"], ["phone", "Agency phone", "tel"], ["whatsappNumber", "WhatsApp number", "tel"]] as const).map(([key, label, type]) => <div className="admin-field" key={key}>
            <label htmlFor={`settings-${key}`}>
              {label}
            </label>
            <input
          id={`settings-${key}`}
          type={type}
          required
          maxLength={key === "contactEmail" ? 254 : 16}
          value={form[key]}
          aria-invalid={!!fieldErrors[key]}
          onChange={event => updateForm(key, event.target.value)}
         />
            {fieldErrors[key] && <small className="admin-field-error">
              {fieldErrors[key]}
            </small>}
          </div>)}
        <div className="admin-field">
          <label htmlFor="settings-administratorNotificationEmail">Private administrator notification email</label>
          <input
            id="settings-administratorNotificationEmail"
            type="email"
            maxLength={254}
            value={form.administratorNotificationEmail}
            aria-invalid={!!fieldErrors.administratorNotificationEmail}
            onChange={event => updateForm("administratorNotificationEmail", event.target.value)}
          />
          <small>Only administrators can see this address. Leave blank to pause administrator inquiry emails; the public contact email remains separate.</small>
          {fieldErrors.administratorNotificationEmail && <small className="admin-field-error">{fieldErrors.administratorNotificationEmail}</small>}
        </div>
        <div className="admin-field">
            <label htmlFor="settings-address">Agency address</label>
            <textarea
          id="settings-address"
          required
          maxLength={300}
          value={form.address}
          aria-invalid={!!fieldErrors.address}
          onChange={event => updateForm("address", event.target.value)}
         />
            {fieldErrors.address && <small className="admin-field-error">
              {fieldErrors.address}
            </small>}
          </div>
        <div className="admin-field">
            <label htmlFor="settings-featured-count">Featured properties on homepage</label>
            <select
          id="settings-featured-count"
          value={form.featuredPropertyCount}
          aria-invalid={!!fieldErrors.featuredPropertyCount}
          onChange={event => updateForm("featuredPropertyCount", Number(event.target.value))}
        >
              {Array.from({ length: 7 }, (_, count) => <option key={count} value={count}>
                {count}
              </option>)}
            </select>
            <small>Choose 0 to hide the featured collection. Up to six selected properties can appear.</small>
            {fieldErrors.featuredPropertyCount && <small className="admin-field-error">
              {fieldErrors.featuredPropertyCount}
            </small>}
          </div>
        <fieldset className="staff-social-links">
            <legend>Social links</legend>
            {fieldErrors.socialLinks && <p className="admin-field-error">
              {fieldErrors.socialLinks}
            </p>}
            {form.socialLinks.map((link, index) => <div className="staff-social-row" key={index}>
              <div className="admin-field">
                <label htmlFor={`social-label-${index}`}>Label</label>
                <input id={`social-label-${index}`} maxLength={40} value={link.label} onChange={event => social(index, "label", event.target.value)} />
                {fieldErrors[`socialLinks.${index}.label`] && <small className="admin-field-error">
                  {fieldErrors[`socialLinks.${index}.label`]}
                </small>}
              </div>
              <div className="admin-field">
                <label htmlFor={`social-url-${index}`}>URL</label>
                <input
          id={`social-url-${index}`}
          type="url"
          maxLength={2048}
          value={link.url}
          onChange={event => social(index, "url", event.target.value)}
         />
                {fieldErrors[`socialLinks.${index}.url`] && <small className="admin-field-error">
                  {fieldErrors[`socialLinks.${index}.url`]}
                </small>}
              </div>
              <button
          className="admin-button secondary"
          type="button"
          disabled={pending}
          onClick={() => updateForm("socialLinks", form.socialLinks.filter((_, i) => i !== index))}
        >Remove</button>
            </div>)}
          <div className="staff-social-add-row"><button
            className="admin-button secondary"
            type="button"
            disabled={pending || form.socialLinks.length >= 10}
            onClick={() => updateForm("socialLinks", [...form.socialLinks, { label: "", url: "" }])}
          >Add social link</button></div>
          </fieldset>
        <div className="admin-actions staff-settings-actions">
            <button className="admin-button" type="submit" disabled={pending || !settingsDirty || !settingsValid}>
              {pending ? "Saving…" : "Save settings"}
            </button>
            <button className="admin-button secondary" type="button" disabled={pending} onClick={() => setSettingsRevision(value => value + 1)}>Reload latest</button>
          </div>
        </form>}
    </section>
      <section id="staff-panel-amenities" className="admin-card staff-settings-panel" role="tabpanel" aria-labelledby="staff-tab-amenities" data-mobile-active={activeTab === "amenities"}>
        <h2>Amenities</h2>
        <p>Inactive amenities remain attached to existing properties. Reactivation restores the existing entry.</p>
        <form className="staff-amenity-create" onSubmit={event => void createAmenity(event)}>
          <div className="admin-field">
            <label htmlFor="new-amenity">New amenity</label>
            <input id="new-amenity" value={newAmenity} maxLength={120} onChange={event => setNewAmenity(event.target.value)} />
          </div>
          <AmenityIconPicker label="Icon (optional)" value={newIconKey} onChange={setNewIconKey} disabled={pending} />
          <button className="admin-button" disabled={pending || !newAmenity.trim()} type="submit">Add</button>
        </form>
        <div className="admin-field">
          <label htmlFor="amenity-filter">Show</label>
          <select
          id="amenity-filter"
          value={amenityFilter}
          onChange={event => { setAmenityFilter(event.target.value); setAmenityPage(1); setAmenityResult(null); }}
        >
            <option value="all">All amenities</option>
            <option value="true">Active</option>
            <option value="false">Inactive</option>
          </select>
        </div>
        {amenityError ? <div className="admin-alert error" role="alert">
          <p>{amenityError}</p>
          <button className="admin-button secondary" type="button" onClick={() => setAmenityRevision(value => value + 1)}>Retry</button>
        </div> : !amenityResult ? <p role="status">Loading amenities…</p> : amenityResult.data.length ? <>
          <ul className="staff-amenity-list">
            {amenityResult.data.map(item => <li key={item.id}>
              {editing === item.id ? <form onSubmit={event => {
                event.preventDefault();
                const name = editingName.trim();
                const nameChanged = name !== item.name.trim();
                const iconChanged = editingIconKey !== (item.iconKey ?? "");
                if (name && (nameChanged || iconChanged))
                  void changeAmenity(item, { ...(nameChanged ? { name } : {}), ...(iconChanged ? { iconKey: editingIconKey || null } : {}) });
              }}>
                <input aria-label={`New name for ${item.name}`} value={editingName} maxLength={120} onChange={event => setEditingName(event.target.value)} />
                <AmenityIconPicker label={`Icon for ${item.name}`} value={editingIconKey} onChange={setEditingIconKey} disabled={pending} />
                <button className="admin-button" type="submit" disabled={pending || !editingName.trim() || (editingName.trim() === item.name.trim() && editingIconKey === (item.iconKey ?? ""))}>Save</button>
                <button className="admin-button secondary" type="button" disabled={pending} onClick={() => setEditing(null)}>Cancel</button>
              </form> : <>
                <div className="staff-amenity-identity">
                  <strong className="staff-amenity-name"><OutlineIcon name={amenityIconKey(item.iconKey)} /><span>{item.name}</span></strong>
                  <small>{item.isActive ? "Active" : "Inactive"}</small>
                </div>
                <AmenityActionMenu
                  item={item}
                  pending={pending}
                  onEdit={() => { setEditing(item.id); setEditingName(item.name); setEditingIconKey(item.iconKey ?? ""); }}
                  onToggle={() => void changeAmenity(item, { isActive: !item.isActive })}
                  onDelete={() => void deleteAmenity(item)}
                />
              </>}
            </li>)}
          </ul>
          <nav className="admin-pagination" aria-label="Amenity pages">
            <span>Page {amenityResult.pagination.page} of {Math.max(1, amenityResult.pagination.totalPages)}
            </span>
            <div>
              <button
            className="admin-button secondary"
            type="button"
            disabled={amenityPage <= 1}
            onClick={() => { setAmenityPage(page => page - 1); setAmenityResult(null); }}
          >Previous</button>
              <button
            className="admin-button secondary"
            type="button"
            disabled={amenityPage >= amenityResult.pagination.totalPages}
            onClick={() => { setAmenityPage(page => page + 1); setAmenityResult(null); }}
          >Next</button>
            </div>
          </nav>
        </> : <p>No amenities match this filter.</p>}
      </section>
    </div>
  </>;
}
