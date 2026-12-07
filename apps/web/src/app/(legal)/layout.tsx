import type { Metadata } from "next";

// Public pages the app stores link to. Unlike the admin panel, they may appear in search results.
export const metadata: Metadata = { robots: { index: true, follow: true } };

export default function LegalLayout({ children }: { children: React.ReactNode }) {
  return <main className="legal-page">{children}</main>;
}
