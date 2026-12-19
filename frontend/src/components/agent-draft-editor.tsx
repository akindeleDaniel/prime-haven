"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { agentRequest, agentError, AgentRequestError, loadAmenities } from "@/lib/agent-client";
import { applicableFields, changePropertyType, draftFingerprint, draftFromProperty, draftPayload, emptyDraft, hasMeaningfulDraftContent, propertyTypes, states, statuses, validateDraft, type Amenity, type DraftValues, type PrivateProperty } from "@/lib/agent-properties";
import { useUnsavedDraft } from "./agent-shell";
import { ArchLoader } from "./arch-loader";
import { amenityIconKey, OutlineIcon } from "./property-icons";
import { PropertyGalleryEditor } from "./property-gallery-editor";
import { draftActionReady, fromGallery, galleryErrors, galleryInput, readiness, submissionErrors, type GalleryItem } from "@/lib/property-gallery";
import { useConfirmation } from "./portal-feedback";
import { notifyError, notifySuccess } from "@/lib/action-notifications";

export function AgentDraftEditor({ id, duplicated = false, submitted = false }: {
  id?: string;
  duplicated?: boolean;
  submitted?: boolean;
}) {
  const [property, setProperty] = useState<PrivateProperty | null>(null);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!id)
      return;
    const controller = new AbortController();
    agentRequest<{
      data: PrivateProperty;
    }>(`/api/v1/agent/properties/${id}`, undefined, controller.signal).then(({ payload, etag }) => {
      if (!controller.signal.aborted)
        setProperty({ ...payload.data, etag: etag ?? payload.data.etag });
    }).catch(caught => {
      if (!controller.signal.aborted)
        setError(agentError(caught));
    });
    return () => controller.abort();
  }, [id, revision]);
  useEffect(() => {
    if (id)
      return;
    const resetNewDraft = () => { setProperty(null); setError(""); setRevision(value => value + 1); };
    window.addEventListener("agent-new-property", resetNewDraft);
    return () => window.removeEventListener("agent-new-property", resetNewDraft);
  }, [id]);
  function reload() { setProperty(null); setError(""); setRevision(value => value + 1); }
  if (id && error)
    return <section className="admin-card admin-state" role="alert">
      <h1>Property unavailable</h1>
      <p>
        {error}
      </p>
      <button className="admin-button secondary" type="button" onClick={reload}>Retry</button>
      <p>
        <Link className="admin-text-link" href="/agent/properties">Return to my properties</Link>
      </p>
    </section>;
  if (id && !property)
    return <div className="admin-card admin-state" role="status">
      <ArchLoader label="Loading property draft" />
      <p>Loading your property…</p>
    </div>;
  if (property?.status === "PENDING_REVIEW" && submitted)
    return <SubmittedConfirmation record={property} />;
  if (property && !["DRAFT", "PUBLISHED", "UNDER_OFFER"].includes(property.status))
    return <section className="admin-card">
      <p className="admin-eyebrow">
        {property.reference} · {statuses[property.status]}
      </p>
      <h1>
        {property.status === "PENDING_REVIEW" ? "Awaiting administrator review" : "Editing unavailable"}
      </h1>
      <p>
        {property.status === "PENDING_REVIEW" ? "Withdraw the submission from My properties before making corrections." : "This listing cannot be submitted for editing in its current status."}
      </p>
      <div className="agent-row-actions">
        <Link className="admin-button secondary" href="/agent/properties">My properties</Link>
        <Link className="admin-button secondary" href={`/agent/properties/${property.id}/preview`}>Private preview</Link>
      </div>
    </section>;
  return <DraftForm key={`${id ?? "new"}-${revision}`} property={property} duplicated={duplicated} reload={reload} />;
}

function SubmittedConfirmation({ record }: { record: PrivateProperty }) {
  return <section className="admin-card agent-submitted-confirmation" role="status">
    <p className="admin-eyebrow">{record.reference} · PENDING REVIEW</p>
    <h1>Submitted for review</h1>
    <p>Your listing is now Pending Review. An administrator must approve it before publication. Editing is locked while it awaits review.</p>
    <div className="agent-row-actions">
      <Link className="admin-button" href="/agent">View updated overview</Link>
      <Link className="admin-button secondary" href="/agent/properties?status=PENDING_REVIEW">Pending review listings</Link>
      <Link className="admin-button secondary" href={`/agent/properties/${record.id}/preview`}>Private preview</Link>
    </div>
  </section>;
}

function DraftForm({ property, duplicated, reload }: {
  property: PrivateProperty | null;
  duplicated: boolean;
  reload: () => void;
}) {
  const publicEdit = property?.status === "PUBLISHED" || property?.status === "UNDER_OFFER";
  const router = useRouter();
  const confirmation = useConfirmation();
  const markDirty = useUnsavedDraft();
  const [values, setValues] = useState<DraftValues>(() => property ? draftFromProperty(property) : { ...emptyDraft, amenityIds: [] });
  const [savedValues, setSavedValues] = useState(() => draftFingerprint(property ? draftFromProperty(property) : emptyDraft));
  const [record, setRecord] = useState(property);
  const currentRecord = useRef(property);
  const createPromise = useRef<Promise<string> | null>(null);
  const [gallery, setGallery] = useState<GalleryItem[]>(() => fromGallery(property?.gallery ?? []));
  const [savedGallery, setSavedGallery] = useState(() => JSON.stringify(galleryInput(fromGallery(property?.gallery ?? []))));
  const [uploadBusy, setUploadBusy] = useState(false);
  const [action, setAction] = useState<"save" | "preview" | "submit">("save");
  const [submitted, setSubmitted] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [pending, setPending] = useState(false);
  const saving = useRef(false);
  const [blocked, setBlocked] = useState(false);
  const [options, setOptions] = useState<Amenity[] | null>(null);
  const [amenityError, setAmenityError] = useState("");
  const [amenityRevision, setAmenityRevision] = useState(0);
  const errorSummary = useRef<HTMLDivElement>(null);
  const dirty = draftFingerprint(values) !== savedValues
    || gallery.some(item => item.state !== "ready")
    || JSON.stringify(galleryInput(gallery)) !== savedGallery;
  const meaningful = hasMeaningfulDraftContent(values) || galleryInput(gallery).length > 0;
  const draftValidation = validateDraft(values);
  const galleryValidation = galleryErrors(gallery);
  const draftReady = draftActionReady(values, gallery, property === null);
  const canSave = dirty && draftReady;
  const canPreview = record && !dirty
    ? property !== null || meaningful
    : dirty && draftReady;
  const canSubmit = !Object.keys(submissionErrors(values, gallery)).length;
  const saveConfirmed = Boolean(saved && !pending && !uploadBusy && !dirty);
  const saveStatus = pending ? action === "submit" ? "Submitting for review…" : "Saving draft…"
    : uploadBusy ? "Uploading images…" : dirty ? "Unsaved changes" : saved || (record ? "No unsaved changes" : "New private draft");
  let saveHint = "Preview saves your current draft first. Submission sends the full listing for review.";
  if (publicEdit)
    saveHint = "Complete changes are saved together when you submit for administrator review.";
  if (saveConfirmed)
    saveHint = "Your changes are saved. You can continue editing.";
  if (!dirty)
    saveHint = "Make a change to enable saving. Saved drafts can still be previewed and submitted when complete.";
  if (!canSubmit)
    saveHint = "Drafts can be incomplete. Complete the review checklist, including a title of at least 10 characters and description of at least 50, to submit.";
  if (!draftReady && meaningful)
    saveHint = Object.values({ ...draftValidation, ...galleryValidation })[0] ?? "Complete the draft fields and gallery before saving or previewing.";
  if (!property && !meaningful)
    saveHint = "Add a valid property detail, amenity or verified image to enable Save and Preview. Checkbox changes alone do not count.";
  if (uploadBusy)
    saveHint = "Wait for image verification before saving or previewing.";
  if (blocked)
    saveHint = "Load the latest version to resolve the conflict. Your unsaved entries remain here.";
  useEffect(() => { markDirty(dirty); return () => markDirty(false); }, [dirty, markDirty]);
  useEffect(() => {
    const controller = new AbortController();
    loadAmenities(controller.signal).then(items => {
      if (!controller.signal.aborted)
        setOptions(items);
    }).catch(caught => {
      if (!controller.signal.aborted)
        setAmenityError(agentError(caught));
    });
    return () => controller.abort();
  }, [amenityRevision]);
  useEffect(() => {
    if (error || Object.keys(errors).length)
      errorSummary.current?.focus();
  }, [error, errors]);
  function update<K extends keyof DraftValues>(key: K, value: DraftValues[K]) {
    setValues(previous => key === "propertyType" ? changePropertyType(previous, String(value)) : { ...previous, [key]: value, ...(key === "purpose" && value !== "FOR_RENT" ? { rentPeriod: "" } : {}) });
    setSaved("");
    setErrors(previous => { const next = { ...previous }; delete next[key]; return next; });
  }
  async function reloadLatest() {
    if (dirty && !await confirmation.ask("Load latest version?", "Your unsaved property changes will be discarded.", "Discard and load"))
      return;
    markDirty(false);
    if (currentRecord.current && !property) {
      router.replace(`/agent/properties/${currentRecord.current.id}`);
      router.refresh();
      return;
    }
    reload();
  }
  function acceptRecord(data: PrivateProperty, etag: string | null) {
    const next = { ...data, etag: etag ?? data.etag };
    currentRecord.current = next;
    setRecord(next);
    return next;
  }
  async function ensureDraft(): Promise<string> {
    if (currentRecord.current)
      return currentRecord.current.id;
    if (createPromise.current)
      return createPromise.current;
    // Keep the single creation promise even on an uncertain response: never silently create twice.
    createPromise.current = (async () => {
      try {
        const { payload, etag } = await agentRequest<{
          data: PrivateProperty;
        }>("/api/v1/agent/properties", { method: "POST", body: {} });
        const next = acceptRecord(payload.data, etag);
        return next.id;
      } catch (caught) {
        setError("The private draft could not be confirmed. Check My properties before creating another draft; your entries remain here.");
        setBlocked(true);
        throw caught;
      }
    })();
    return createPromise.current;
  }
  function showError(caught: unknown) {
    setError(agentError(caught));
    notifyError("The property action did not complete. Review the editor message before trying again.", "Property action failed");
    if (caught instanceof AgentRequestError) {
      setErrors(Object.fromEntries(caught.fields.map(field => [field.path.replace(/^content\./, ""), field.message])));
      if ([404, 409, 412, 428].includes(caught.status))
        setBlocked(true);
    }
  }
  async function runAction(mode: "save" | "preview" | "submit") {
    if (saving.current || blocked || uploadBusy || (publicEdit && mode !== "submit"))
      return;
    if ((mode === "save" && !canSave) || (mode === "preview" && !canPreview)
      || (mode === "submit" && (!canSubmit || (publicEdit && !dirty))))
      return;
    if (mode === "preview" && record && !dirty) {
      router.push(`/agent/properties/${record.id}/preview`);
      return;
    }
    const validation = mode === "submit" ? submissionErrors(values, gallery) : { ...draftValidation, ...galleryValidation };
    setSaved("");
    setError("");
    setErrors(validation);
    if (Object.keys(validation).length)
      return;
    if (publicEdit && !await confirmation.ask("Submit changes for review?", "A complete submission replaces the stored listing and makes it unavailable to visitors until an administrator approves it.", "Submit changes"))
      return;
    if (saving.current || blocked || uploadBusy)
      return;
    saving.current = true;
    setPending(true);
    setAction(mode);
    try {
      const id = await ensureDraft();
      const etag = currentRecord.current?.etag;
      if (!etag)
        throw new AgentRequestError("The listing version is unavailable. Load the latest version before saving.", 428);
      if (mode === "submit") {
        const { payload, etag: nextEtag } = await agentRequest<{
          data: PrivateProperty;
        }>(`/api/v1/agent/properties/${id}/submissions`, { method: "POST", body: { ...draftPayload(values), gallery: galleryInput(gallery) }, etag });
        acceptRecord(payload.data, nextEtag);
        setSavedValues(draftFingerprint(values));
        setSavedGallery(JSON.stringify(galleryInput(gallery)));
        markDirty(false);
        setSubmitted(true);
        notifySuccess("The property is pending administrator review.", "Submitted for review");
        window.dispatchEvent(new Event("agent-properties-changed"));
        router.replace(`/agent/properties/${id}?submitted=1`);
        return;
      }
      const { payload, etag: nextEtag } = await agentRequest<{
        data: PrivateProperty;
      }>(`/api/v1/agent/properties/${id}`, { method: "PATCH", body: draftPayload(values), etag });
      const next = acceptRecord(payload.data, nextEtag);
      const normalized = draftFromProperty(next);
      setValues(normalized);
      setSavedValues(draftFingerprint(normalized));
      if (JSON.stringify(galleryInput(gallery)) !== savedGallery) {
        const response = await agentRequest<{
          data: PrivateProperty;
        }>(`/api/v1/properties/${id}/images`, { method: "PUT", body: { gallery: galleryInput(gallery) }, etag: next.etag });
        acceptRecord(response.payload.data, response.etag);
        setGallery(fromGallery(response.payload.data.gallery));
        setSavedGallery(JSON.stringify(galleryInput(fromGallery(response.payload.data.gallery))));
      }
      markDirty(false);
      setSaved(`Draft saved at ${new Date().toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" })}.`);
      notifySuccess(mode === "preview" ? "Private draft saved. Opening its preview." : "Private draft saved.", "Property saved");
      window.dispatchEvent(new Event("agent-properties-changed"));
      if (mode === "preview")
        router.push(`/agent/properties/${id}/preview`);
      else if (!property)
        router.replace(`/agent/properties/${id}`);
    } catch (caught) {
      showError(caught);
    } finally {
      saving.current = false;
      setPending(false);
    }
  }
  function save(event: FormEvent<HTMLFormElement>) { event.preventDefault(); void runAction(publicEdit ? "submit" : "save"); }
  const detailFields = applicableFields(values.propertyType);
  const amenities = [...(options ?? []), ...(property?.amenities ?? []).filter(item => !options?.some(option => option.id === item.id))];
  const fieldProps = { values, errors, update };
  const checklist = readiness(values, gallery);
  if (submitted && record)
    return <SubmittedConfirmation record={record} />;
  return <>
    <Link className="admin-back-link" href="/agent/properties">← My properties</Link>
    <div className="admin-page-heading">
      <div>
        <p className="admin-eyebrow">
          {record ? `${record.reference} · ${publicEdit ? statuses[record.status] : "PRIVATE DRAFT"}` : "NEW LISTING · PRIVATE DRAFT"}
        </p>
        <h1>
          {publicEdit ? "Edit listing" : record ? property?.rejectionReason ? "Correct and resubmit" : "Edit property draft" : "Create property"}
        </h1>
        <p>
          {publicEdit ? "Changes stay in this editor until you submit a complete listing for review. A valid submission makes it unavailable to visitors until approval." : "Complete your listing here, or save an incomplete private draft and return later."}
        </p>
      </div>
      <span className="admin-badge">
        {publicEdit && record ? statuses[record.status] : "Draft"}
      </span>
    </div>
    {duplicated && <p className="admin-alert" role="status">Property information copied to this new draft. Images, inquiries and publication history were not copied.</p>}
    {property?.rejectionReason && <section className="admin-alert error">
      <h2>Returned with feedback</h2>
      <p>
        {property.rejectionReason}
      </p>
    </section>}
    <form onSubmit={save} noValidate className="agent-draft-form">
      {(error || Object.keys(errors).length > 0) && <div ref={errorSummary} className="admin-alert error agent-error-summary" role="alert" tabIndex={-1}>
        <strong>
          {error || "Check the highlighted fields before saving."}
        </strong>
        {Object.keys(errors).length > 0 && <ul>
          {Object.entries(errors).map(([key, message]) => <li key={key}>
            <a href={`#draft-${key}`}>
              {message}
            </a>
          </li>)}
        </ul>}
        {blocked && <button className="admin-button secondary" type="button" onClick={reloadLatest}>Load latest version</button>}
      </div>}
      <section className="property-readiness" aria-labelledby="readiness-heading">
        <div className="admin-section-heading">
          <h2 id="readiness-heading">Ready for review?</h2>
          <span>
            {checklist.filter(item => item.ready).length} of {checklist.length} complete</span>
        </div>
        <ul>
          {checklist.map(item => <li key={item.label} className={item.ready ? "is-ready" : ""}>
            <span aria-hidden="true">
              {item.ready ? "✓" : "○"}
            </span>
            <span>
              {item.label}
              <small className="property-sr-only">
                {item.ready ? ": ready" : ": incomplete"}
              </small>
            </span>
          </li>)}
        </ul>
        <p>
          {publicEdit ? "Every field and image must be valid before an existing public listing can be submitted. Invalid submissions leave the public listing unchanged." : "Drafts may be incomplete. The server checks all requirements on submission."}
        </p>
      </section>
      <fieldset disabled={pending || blocked} className="agent-form-fields">
        <section className="admin-card agent-form-section" aria-labelledby="draft-basics">
          <p className="admin-eyebrow">01 · THE ESSENTIALS</p>
          <h2 id="draft-basics">Property details</h2>
          <div className="agent-form-grid">
          <DraftField {...fieldProps} name="title" label="Title" maxLength={120} hint="Up to 120 characters for a draft; at least 10 before submission." wide />
          <DraftField
            {...fieldProps}
            name="description"
            label="Description"
            maxLength={5000}
            hint="Up to 5,000 characters for a draft; at least 50 before submission. Use plain text."
            multiline
            wide
           />
          <DraftField {...fieldProps} name="purpose" label="Sale or rent">
              <option value="FOR_SALE">For sale</option>
              <option value="FOR_RENT">For rent</option>
            </DraftField>
          <DraftField {...fieldProps} name="propertyType" label="Property type">
              {Object.entries(propertyTypes).map(([value, label]) => <option key={value} value={value}>
                {label}
              </option>)}
            </DraftField>
          <DraftField
            {...fieldProps}
            name="priceNaira"
            label="Price (₦)"
            inputMode="numeric"
            maxLength={19}
            hint="Whole Nigerian Naira, without commas or a currency symbol."
           />
          {values.purpose === "FOR_RENT" && <DraftField {...fieldProps} name="rentPeriod" label="Rental period">
              <option value="PER_YEAR">Per year</option>
              <option value="PER_MONTH">Per month</option>
            </DraftField>}
          <label className="agent-check">
              <input type="checkbox" checked={values.negotiable} onChange={event => update("negotiable", event.target.checked)} />Price is negotiable</label>
        </div>
        </section>
        <section className="admin-card agent-form-section" aria-labelledby="draft-location">
          <p className="admin-eyebrow">02 · LOCATION</p>
          <h2 id="draft-location">Where is the property?</h2>
          <div className="agent-form-grid">
          <DraftField {...fieldProps} name="state" label="State">
              {states.map(state => <option key={state} value={state}>
                {state}
              </option>)}
            </DraftField>
          <DraftField {...fieldProps} name="city" label="City / LGA" maxLength={120} />
          <DraftField {...fieldProps} name="neighbourhood" label="Neighbourhood" maxLength={120} />
          <DraftField
            {...fieldProps}
            name="exactAddress"
            label="Exact address"
            maxLength={300}
            wide
            hint="Use a fictional address for this concept project."
           />
          <label className="agent-check agent-field-wide">
              <input type="checkbox" checked={values.showExactAddress} onChange={event => update("showExactAddress", event.target.checked)} />
              <span>Show exact address publicly<small>The address is visible by default when published. Uncheck to keep it private.</small>
              </span>
            </label>
        </div>
        </section>
        <section className="admin-card agent-form-section" aria-labelledby="draft-specifics">
          <p className="admin-eyebrow">03 · THE FINER DETAILS</p>
          <h2 id="draft-specifics">
            {values.propertyType ? `${propertyTypes[values.propertyType as keyof typeof propertyTypes]} details` : "Type-specific details"}
          </h2>
          {!values.propertyType ? <p>Select a property type to see the applicable fields.</p> : <div className="agent-form-grid">
            {([["bedrooms", "Bedrooms"], ["bathrooms", "Bathrooms"], ["toilets", "Toilets"], ["parkingSpaces", "Parking spaces"]] as const).filter(([name]) => detailFields.includes(name)).map(([name, label]) => <DraftField
              key={name}
              {...fieldProps}
              name={name}
              label={label}
              inputMode="numeric"
              maxLength={10}
              hint={name === "parkingSpaces" ? "Whole number, 0 or more." : "Whole number from 0 to 20."}
             />)}
            {detailFields.includes("furnishing") && <DraftField {...fieldProps} name="furnishing" label="Furnishing">
              <option value="UNFURNISHED">Unfurnished</option>
              <option value="SEMI_FURNISHED">Semi-furnished</option>
              <option value="FURNISHED">Furnished</option>
            </DraftField>}
            {detailFields.includes("floorAreaSqm") && <DraftField
              {...fieldProps}
              name="floorAreaSqm"
              label="Floor area (m²)"
              inputMode="decimal"
              maxLength={13}
              hint="Up to two decimal places. Optional for residential listings."
             />}
            {detailFields.includes("plotSizeSqm") && <DraftField {...fieldProps} name="plotSizeSqm" label="Plot size (m²)" inputMode="decimal" maxLength={13} hint="Up to two decimal places." />}
            {detailFields.includes("titleDocumentType") && <DraftField
              {...fieldProps}
              name="titleDocumentType"
              label="Title-document type"
              maxLength={120}
              hint="A text description only. No document upload or legal verification."
             />}
          </div>}
          <p className="admin-fine-print">Changing property type clears details that no longer apply.</p>
        </section>
        <section className="admin-card agent-form-section" aria-labelledby="draft-amenities">
          <p className="admin-eyebrow">04 · AMENITIES</p>
          <h2 id="draft-amenities">Features and amenities</h2>
          {amenityError && <div className="admin-alert error" role="alert">
            <p>Amenity choices could not be loaded. Existing selections are retained. {amenityError}
            </p>
            <button className="admin-button secondary" type="button" onClick={() => { setAmenityError(""); setAmenityRevision(value => value + 1); }}>Retry amenities</button>
          </div>}
          {!options && !amenityError && <p role="status">
            <ArchLoader label="Loading amenity choices" />
          </p>}
          {options && !amenities.length && <p>No amenities are available to select yet. You can still save your draft.</p>}
          <div className="agent-amenity-grid" id="draft-amenityIds" tabIndex={-1}>
            {amenities.map(amenity => <label className="agent-check" key={amenity.id}>
              <input
            type="checkbox"
            value={amenity.id}
            checked={values.amenityIds.includes(amenity.id)}
            disabled={!amenity.isActive && !values.amenityIds.includes(amenity.id)}
            onChange={event => update("amenityIds", event.target.checked ? [...values.amenityIds, amenity.id] : values.amenityIds.filter(id => id !== amenity.id))}
           />
              <span>
                <OutlineIcon name={amenityIconKey(amenity.iconKey)} />{amenity.name}
                {!amenity.isActive && <small>Inactive · may be retained or removed</small>}
              </span>
            </label>)}
          </div>
          {errors.amenityIds && <p className="admin-field-error">
            {errors.amenityIds}
          </p>}
        </section>
      </fieldset>
      <PropertyGalleryEditor
        items={gallery}
        setItems={setGallery}
        ensureDraft={ensureDraft}
        disabled={pending || blocked}
        errors={errors}
        onBusyChange={setUploadBusy}
        submissionOnly={publicEdit}
       />
      <div className="agent-save-bar property-action-bar">
        <div role="status">
          <strong className={saveConfirmed ? "property-save-confirmed" : undefined}>
            {saveStatus}
          </strong>
          <small>
            {saveHint}
          </small>
        </div>
        <div className="agent-row-actions">
          {!publicEdit && <>
            <button className="admin-button secondary" type="submit" disabled={pending || blocked || uploadBusy || !canSave}>Save as draft</button>
            <button
        className="admin-button secondary"
        type="button"
        disabled={pending || blocked || uploadBusy || !canPreview}
        onClick={() => void runAction("preview")}
      >Preview property</button>
          </>}
          <button className="admin-button" type="button" disabled={pending || blocked || uploadBusy || !canSubmit || (publicEdit && !dirty)} onClick={() => void runAction("submit")}>
            {pending && action === "submit" && <ArchLoader label="Submitting listing" />}
            {publicEdit ? "Submit changes for review" : property?.rejectionReason ? "Resubmit for review" : "Submit for review"}
          </button>
        </div>
      </div>
    </form>
    {confirmation.element}
  </>;
}

type FieldName = Exclude<keyof DraftValues, "amenityIds" | "negotiable" | "showExactAddress">;

function DraftField({ name, label, values, errors, update, children, multiline = false, wide = false, hint, inputMode, maxLength }: {
  name: FieldName;
  label: string;
  values: DraftValues;
  errors: Record<string, string>;
  update: <K extends keyof DraftValues>(key: K, value: DraftValues[K]) => void;
  children?: ReactNode;
  multiline?: boolean;
  wide?: boolean;
  hint?: string;
  inputMode?: "numeric" | "decimal";
  maxLength?: number;
}) {
  const id = `draft-${name}`;
  const shared = { id, name, value: values[name], "aria-invalid": !!errors[name], "aria-describedby": [hint ? `${id}-hint` : "", errors[name] ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined, onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => update(name, event.target.value) };
  const optional = name === "floorAreaSqm" && ["HOUSE", "APARTMENT_FLAT", "DUPLEX", "TERRACE"].includes(values.propertyType);
  return <div className={`admin-field${wide ? " agent-field-wide" : ""}`}>
    <label htmlFor={id}>
      {label} <small className="agent-field-requirement">
        {optional ? "Optional" : "Required for submission"}
      </small>
    </label>
    {children ? <select {...shared}>
      <option value="">Not set yet</option>
      {children}
    </select> : multiline ? <textarea {...shared} maxLength={maxLength} rows={6} /> : <input {...shared} type="text" inputMode={inputMode} maxLength={maxLength} />}
    {hint && <small id={`${id}-hint`}>
      {hint}
    </small>}
    {errors[name] && <small id={`${id}-error`} className="admin-field-error">
      {errors[name]}
    </small>}
  </div>;
}
