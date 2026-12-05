import type { Metadata } from "next";
import { connection } from "next/server";
import { SiteFooter, SiteHeader } from "@/components/site";
import { InquiryForm } from "@/components/public-inquiry";
import { fetchDiscovery } from "@/lib/server/discovery";
import "@/components/public-inquiry.css";
import "./contact.css";

export const metadata: Metadata = { title: "Contact", description: "Contact Prime Haven Properties. Concept project: listings are fictional.", alternates: { canonical: "/contact" } };
type Settings = { contactEmail: string; phone: string; whatsappNumber: string; address: string; socialLinks: { label: string; url: string }[] };
export default async function ContactPage() {
  await connection();
  let settings: Settings | null = null;
  try { const response = await fetchDiscovery("settings"); if (response.ok) settings = (await response.json() as { data: Settings }).data; } catch { /* The inquiry form remains available. */ }
  return <><SiteHeader active="contact" /><main id="main-content" className="contact-page"><div><p className="eyebrow">Get in touch</p><h1>Let’s start a <em>conversation.</em></h1><p>Ask a question about Prime Haven Properties. For a specific listing or a viewing request, open that property’s page.</p>
    {settings && <address><strong>Agency contact</strong><span>{settings.address}</span><a href={`tel:${settings.phone.replace(/[^+\d]/g, "")}`}>{settings.phone}</a><a href={`mailto:${settings.contactEmail}`}>{settings.contactEmail}</a><a href={`https://wa.me/${settings.whatsappNumber.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer">WhatsApp ↗</a>{settings.socialLinks.map(link => <a key={link.label} href={link.url} target="_blank" rel="noopener noreferrer">{link.label} ↗</a>)}</address>}
    <p className="contact-notice">Concept project: listings are fictional</p></div><section className="contact-form-panel" aria-labelledby="contact-form-title"><p className="eyebrow">General inquiry</p><h2 id="contact-form-title">Send us a message</h2><InquiryForm type="GENERAL" /></section></main><SiteFooter /></>;
}
