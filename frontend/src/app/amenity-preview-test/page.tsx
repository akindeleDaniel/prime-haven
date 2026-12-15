"use client";

import { useEffect, useState } from "react";
import { AmenityIconPicker } from "@/components/amenity-icon-picker";
import "../admin/admin.css";
import "../staff-sections.css";

export default function AmenityPreview() {
  const [icon, setIcon] = useState("");

  useEffect(() => {
    if (window.location.search.includes("open=1"))
      window.setTimeout(() => document.querySelector<HTMLButtonElement>(".staff-amenity-picker-trigger")?.click(), 300);
  }, []);

  return <main style={{ padding: "24px", minHeight: "100vh" }}>
    <section className="admin-card" style={{ width: "min(620px, 100%)", margin: "auto" }}>
      <h2>Amenities</h2>
      <p>Inactive amenities remain attached to existing properties.</p>
      <form className="staff-amenity-create" onSubmit={event => event.preventDefault()}>
        <div className="admin-field">
          <label htmlFor="preview-name">New amenity</label>
          <input id="preview-name" defaultValue="Private cinema" />
        </div>
        <AmenityIconPicker label="Icon (optional)" value={icon} onChange={setIcon} />
        <button className="admin-button" type="submit">Add</button>
      </form>
      <div className="admin-field"><label htmlFor="preview-filter">Show</label><select id="preview-filter"><option>All amenities</option></select></div>
    </section>
  </main>;
}
