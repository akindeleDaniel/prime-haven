import type { Metadata } from "next";
import localFont from "next/font/local";
import "./globals.css";
import { ActionNotificationViewport } from "@/components/action-notification-viewport";

const display = localFont({ src: "./fonts/cormorant-garamond-latin.woff2", variable: "--font-display", weight: "400 700", display: "swap" });

const body = localFont({ src: "./fonts/manrope-latin.woff2", variable: "--font-body", weight: "400 800", display: "swap" });

export const metadata: Metadata = {
  // SITE_URL is the public origin; localhost is only the local development fallback.
  metadataBase: new URL(process.env.SITE_URL ?? "http://localhost:3000"),
  title: {
    default: "Prime Haven Properties",
    template: "%s | Prime Haven Properties",
  },
  description: "Prime Haven Properties — A Higher Standard of Living. Considered homes, thoughtfully presented. Concept project: listings are fictional.",
  alternates: { canonical: "./" },
  openGraph: {
    title: "Prime Haven Properties",
    description: "A Higher Standard of Living. Considered homes, thoughtfully presented. Concept project: listings are fictional.",
    siteName: "Prime Haven Properties",
    type: "website",
    url: "./",
  },
  twitter: {
    card: "summary_large_image",
    title: "Prime Haven Properties — A Higher Standard of Living",
    description: "Considered homes, thoughtfully presented. Concept project: listings are fictional.",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (<html lang="en" className={`h-full antialiased ${display.variable} ${body.variable}`}>
    <body className="min-h-full flex flex-col">
      {children}
      <ActionNotificationViewport />
    </body>
  </html>);
}
