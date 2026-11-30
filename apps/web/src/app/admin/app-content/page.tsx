"use client";

import { FormEvent, useEffect, useState } from "react";
import { adminFetch } from "@/lib/admin-api";
import { EmptyState, ErrorBanner, PageHeader } from "@/components/ui";

type Content = {
  foodSafety: { fssaiLicenseNumber: string; intro: string; points: string[] };
  support: {
    phone: string;
    whatsapp: string;
    email: string;
    hours: string;
    note: string;
  };
  cancellation: { intro: string; points: string[] };
};

/** One point per line; blank lines are dropped. */
function toPoints(value: FormDataEntryValue | null): string[] {
  return String(value ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

const text = (form: FormData, name: string) => String(form.get(name) ?? "").trim();

export default function AppContentPage() {
  const [data, setData] = useState<Content | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    adminFetch<Content>("/app-content")
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, []);

  async function save<K extends keyof Content>(section: K, value: Content[K], label: string) {
    if (!data) return;
    setError(null);
    setMessage(null);
    try {
      const saved = await adminFetch<Content>("/app-content", {
        method: "PUT",
        body: JSON.stringify({ ...data, [section]: value }),
      });
      setData(saved);
      setMessage(`${label} saved. Customers see it the next time they open the page.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    }
  }

  function saveFoodSafety(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save(
      "foodSafety",
      {
        fssaiLicenseNumber: text(form, "fssaiLicenseNumber"),
        intro: text(form, "intro"),
        points: toPoints(form.get("points")),
      },
      "Food safety & FSSAI standards",
    );
  }

  function saveSupport(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save(
      "support",
      {
        phone: text(form, "phone"),
        whatsapp: text(form, "whatsapp"),
        email: text(form, "email"),
        hours: text(form, "hours"),
        note: text(form, "note"),
      },
      "Customer support",
    );
  }

  function saveCancellation(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void save(
      "cancellation",
      { intro: text(form, "intro"), points: toPoints(form.get("points")) },
      "Cancellation & skip policy",
    );
  }

  return (
    <div>
      <PageHeader
        title="Customer app content"
        description="Pages customers open from the Account tab. Changes are audited."
      />
      {error ? <ErrorBanner message={error} /> : null}
      {message ? <div className="empty-state">{message}</div> : null}
      {!data ? (
        error ? null : <EmptyState message="Loading content…" />
      ) : (
        <div className="detail-grid">
          <div className="panel">
            <h2 style={{ marginTop: 0 }}>Food safety & FSSAI standards</h2>
            <form onSubmit={saveFoodSafety}>
              <div className="field">
                <label htmlFor="fssaiLicenseNumber">MealMate FSSAI licence number (optional)</label>
                <input
                  id="fssaiLicenseNumber"
                  className="input"
                  name="fssaiLicenseNumber"
                  maxLength={20}
                  defaultValue={data.foodSafety.fssaiLicenseNumber}
                />
              </div>
              <div className="field">
                <label htmlFor="foodSafetyIntro">Intro</label>
                <textarea
                  id="foodSafetyIntro"
                  className="textarea"
                  name="intro"
                  maxLength={1000}
                  defaultValue={data.foodSafety.intro}
                />
              </div>
              <div className="field">
                <label htmlFor="foodSafetyPoints">Standards — one per line (max 15)</label>
                <textarea
                  id="foodSafetyPoints"
                  className="textarea"
                  name="points"
                  rows={6}
                  defaultValue={data.foodSafety.points.join("\n")}
                />
              </div>
              <button className="btn" type="submit">
                Save food safety
              </button>
            </form>
          </div>

          <div className="panel">
            <h2 style={{ marginTop: 0 }}>Customer support</h2>
            <p className="muted" style={{ marginTop: 0 }}>
              Leave a contact blank to hide its button in the app. Tickets customers raise appear in
              the Support queue.
            </p>
            <form onSubmit={saveSupport}>
              <div className="field">
                <label htmlFor="supportPhone">Phone</label>
                <input
                  id="supportPhone"
                  className="input"
                  name="phone"
                  type="tel"
                  maxLength={20}
                  placeholder="+91 98765 43210"
                  defaultValue={data.support.phone}
                />
              </div>
              <div className="field">
                <label htmlFor="supportWhatsapp">WhatsApp number</label>
                <input
                  id="supportWhatsapp"
                  className="input"
                  name="whatsapp"
                  type="tel"
                  maxLength={20}
                  placeholder="+91 98765 43210"
                  defaultValue={data.support.whatsapp}
                />
              </div>
              <div className="field">
                <label htmlFor="supportEmail">Email</label>
                <input
                  id="supportEmail"
                  className="input"
                  name="email"
                  type="email"
                  maxLength={120}
                  defaultValue={data.support.email}
                />
              </div>
              <div className="field">
                <label htmlFor="supportHours">Support hours</label>
                <input
                  id="supportHours"
                  className="input"
                  name="hours"
                  maxLength={120}
                  defaultValue={data.support.hours}
                />
              </div>
              <div className="field">
                <label htmlFor="supportNote">Note shown above the ticket form</label>
                <textarea
                  id="supportNote"
                  className="textarea"
                  name="note"
                  maxLength={500}
                  defaultValue={data.support.note}
                />
              </div>
              <button className="btn" type="submit">
                Save support
              </button>
            </form>
          </div>

          <div className="panel">
            <h2 style={{ marginTop: 0 }}>Cancellation & skip policy</h2>
            <p className="muted" style={{ marginTop: 0 }}>
              The app also shows the cancellation cut-off and refund window from Service config,
              and each meal slot&apos;s order cut-off.
            </p>
            <form onSubmit={saveCancellation}>
              <div className="field">
                <label htmlFor="cancellationIntro">Intro</label>
                <textarea
                  id="cancellationIntro"
                  className="textarea"
                  name="intro"
                  maxLength={1000}
                  defaultValue={data.cancellation.intro}
                />
              </div>
              <div className="field">
                <label htmlFor="cancellationPoints">Policy points — one per line (max 15)</label>
                <textarea
                  id="cancellationPoints"
                  className="textarea"
                  name="points"
                  rows={6}
                  defaultValue={data.cancellation.points.join("\n")}
                />
              </div>
              <button className="btn" type="submit">
                Save policy
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
