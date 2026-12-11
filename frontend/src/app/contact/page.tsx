import type { Metadata } from "next";
import Link from "next/link";
import { connection } from "next/server";
import { SiteFooter, SiteHeader } from "@/components/site";
import { InquiryForm } from "@/components/public-inquiry";
import { fetchDiscovery } from "@/lib/server/discovery";
import "@/components/public-inquiry.css";
import "./contact.css";

export const metadata: Metadata = { title: "Contact", description: "Contact Prime Haven Properties. Concept project: listings are fictional.", alternates: { canonical: "/contact" } };

type Settings = {
  contactEmail: string;
  phone: string;
  whatsappNumber: string;
  address: string;
  socialLinks: {
    label: string;
    url: string;
  }[];
};

export default async function ContactPage() {
  await connection();
  let settings: Settings | null = null;
  try {
    const response = await fetchDiscovery("settings");
    if (response.ok)
      settings = (await response.json() as {
        data: Settings;
      }).data;
  } catch { /* The inquiry form remains available. */ }
  const examplePhone = settings && /^\+?2340+$/.test(settings.phone.replace(/[\s()-]/g, ""));
  const exampleEmail = settings?.contactEmail.endsWith(".example");
  const exampleWhatsapp = settings && /^\+?2340+$/.test(settings.whatsappNumber.replace(/[\s()-]/g, ""));
  return <>
    <SiteHeader active="contact" />
    <main id="main-content" className="contact-page">
    <section className="contact-intro" aria-labelledby="contact-heading">
        <p className="eyebrow">Get in touch</p>
        <h1 id="contact-heading">Let’s start a <em>conversation.</em>
        </h1>
      <p className="contact-lead">Have a general question about Prime Haven? Send it through the form and our team can follow up.</p>
      <p className="contact-property-note">Interested in a home or a viewing? <Link href="/properties">Choose a property first <span aria-hidden="true">↗</span>
          </Link> so your request reaches its agent.</p>
      {settings && <address className="contact-details">
          <h2>Agency contact</h2>
        <div className="contact-method">
            <span>Address</span>
            <p>
              {settings.address}
            </p>
          </div>
        <div className="contact-method">
            <span>Phone</span>
            {examplePhone ? <p>
              {settings.phone} <small>Example number</small>
            </p> : <a href={`tel:${settings.phone.replace(/[^+\d]/g, "")}`} aria-label={`Call Prime Haven at ${settings.phone}`}>
              {settings.phone} <span aria-hidden="true">↗</span>
            </a>}
          </div>
        <div className="contact-method">
            <span>Email</span>
            {exampleEmail ? <p>
              {settings.contactEmail} <small>Example address</small>
            </p> : <a href={`mailto:${settings.contactEmail}`}>
              {settings.contactEmail} <span aria-hidden="true">↗</span>
            </a>}
          </div>
        <div className="contact-method">
            <span>WhatsApp</span>
            {exampleWhatsapp ? <p>
              {settings.whatsappNumber} <small>Example number; messaging unavailable</small>
            </p> : <a href={`https://wa.me/${settings.whatsappNumber.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer">Message the agency <span aria-hidden="true">↗</span>
            </a>}
          </div>
        {settings.socialLinks.length > 0 && <div className="contact-method">
            <span>Elsewhere</span>
            <div className="contact-social-links">
              {settings.socialLinks.map(link => <a key={link.label} href={link.url} target="_blank" rel="noopener noreferrer">
                {link.label} <span aria-hidden="true">↗</span>
              </a>)}
            </div>
          </div>}
      </address>}
      <p className="contact-notice">Concept project: listings are fictional</p>
    </section>
    <section className="contact-form-panel" aria-labelledby="contact-form-title">
        <p className="eyebrow">General inquiry</p>
        <h2 id="contact-form-title">Send us a message</h2>
        <p className="contact-form-intro">Tell us what you’d like to know. Fields marked * are required.</p>
        <InquiryForm type="GENERAL" />
      </section>
  </main>
    <SiteFooter />
  </>;
}
