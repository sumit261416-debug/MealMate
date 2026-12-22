"use client";

import { FormEvent, useEffect, useState } from "react";
import { adminFetch } from "@/lib/admin-api";
import { EmptyState, ErrorBanner, PageHeader } from "@/components/ui";
import type { MapKitchen } from "./AreaMap";
import { ServiceAreas, type ServiceArea } from "./ServiceAreas";

type Config = {
  serviceAreas: ServiceArea[];
  restricted: boolean;
  blockedKitchens: number;
  kitchens: MapKitchen[];
  mealSlots: {
    id: string;
    code: string;
    displayName: string;
    cutoffHour: number;
    cutoffMinute: number;
    cutoffPrevDay: boolean;
    isActive: boolean;
  }[];
  policy: {
    cancellationCutoffMinutes: number;
    refundWindowHours: number;
    deliveryFeePaise: number;
    platformFeePaise: number;
    serviceRadiusMeters: number;
  };
};

export default function ServiceConfigPage() {
  const [data, setData] = useState<Config | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function load() {
    setData(await adminFetch<Config>("/service-config"));
  }

  useEffect(() => {
    void load().catch((err: Error) => setError(err.message));
  }, []);

  async function saveSlot(code: string, form: HTMLFormElement) {
    const formData = new FormData(form);
    setError(null);
    setMessage(null);
    try {
      await adminFetch(`/service-config/slots/${code}`, {
        method: "PATCH",
        body: JSON.stringify({
          displayName: String(formData.get("displayName") ?? ""),
          cutoffHour: Number(formData.get("cutoffHour")),
          cutoffMinute: Number(formData.get("cutoffMinute")),
          cutoffPrevDay: formData.get("cutoffPrevDay") === "on",
          isActive: formData.get("isActive") === "on",
        }),
      });
      setMessage(`Updated ${code} slot.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
  }

  async function savePolicy(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    setError(null);
    setMessage(null);
    try {
      await adminFetch("/service-config/policy", {
        method: "PUT",
        body: JSON.stringify({
          cancellationCutoffMinutes: Number(
            formData.get("cancellationCutoffMinutes"),
          ),
          refundWindowHours: Number(formData.get("refundWindowHours")),
          deliveryFeePaise: Number(formData.get("deliveryFeePaise")),
          platformFeePaise: Number(formData.get("platformFeePaise")),
          serviceRadiusMeters: Number(formData.get("serviceRadiusMeters")),
        }),
      });
      setMessage("Policy saved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed");
    }
  }

  return (
    <div>
      <PageHeader
        title="Service configuration"
        description="Cities & areas, meal cut-offs, and fee policy. Changes are audited."
      />
      {error ? <ErrorBanner message={error} /> : null}
      {message ? <div className="notice" role="status">{message}</div> : null}
      {!data ? (
        <EmptyState message="Loading configuration…" />
      ) : (
        <div className="detail-grid">
          <ServiceAreas
            areas={data.serviceAreas}
            restricted={data.restricted}
            blockedKitchens={data.blockedKitchens}
            kitchens={data.kitchens ?? []}
            onChanged={load}
            onError={setError}
            onMessage={setMessage}
          />

          <div className="panel">
            <h2>Fees & policy</h2>
            <form onSubmit={savePolicy}>
              <div className="field">
                <label>Cancellation cut-off (minutes)</label>
                <input
                  className="input"
                  name="cancellationCutoffMinutes"
                  type="number"
                  defaultValue={data.policy.cancellationCutoffMinutes}
                />
              </div>
              <div className="field">
                <label>Refund window (hours)</label>
                <input
                  className="input"
                  name="refundWindowHours"
                  type="number"
                  defaultValue={data.policy.refundWindowHours}
                />
              </div>
              <div className="field">
                <label>Order radius around a kitchen (meters)</label>
                <input
                  className="input"
                  name="serviceRadiusMeters"
                  type="number"
                  defaultValue={data.policy.serviceRadiusMeters}
                />
              </div>
              <div className="field">
                <label>Kitchen delivery fee (paise) — not charged on self pickup</label>
                <input
                  className="input"
                  name="deliveryFeePaise"
                  type="number"
                  defaultValue={data.policy.deliveryFeePaise}
                />
              </div>
              <div className="field">
                <label>Platform fee (paise)</label>
                <input
                  className="input"
                  name="platformFeePaise"
                  type="number"
                  defaultValue={data.policy.platformFeePaise}
                />
              </div>
              <button className="btn" type="submit">
                Save policy
              </button>
            </form>
          </div>
          <div className="panel detail-wide">
            <h2>Meal slots & cut-offs</h2>
            <p className="muted" style={{ marginTop: "-0.5rem", marginBottom: "1rem" }}>
              Customers can order a slot until its cut-off time (24-hour clock, India time).
            </p>
            <div className="slot-grid">
            {data.mealSlots.map((slot) => (
              <form
                key={slot.id}
                className="slot-card"
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveSlot(slot.code, event.currentTarget);
                }}
              >
                <strong className="slot-card-title">{slot.displayName}</strong>
                <div className="field">
                  <label>Display name</label>
                  <input
                    className="input"
                    name="displayName"
                    defaultValue={slot.displayName}
                  />
                </div>
                <div className="field-pair">
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>Cutoff hour</label>
                    <input
                      className="input"
                      name="cutoffHour"
                      type="number"
                      min={0}
                      max={23}
                      defaultValue={slot.cutoffHour}
                    />
                  </div>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label>Minute</label>
                    <input
                      className="input"
                      name="cutoffMinute"
                      type="number"
                      min={0}
                      max={59}
                      defaultValue={slot.cutoffMinute}
                    />
                  </div>
                </div>
                <label className="check-row">
                  <input
                    type="checkbox"
                    name="cutoffPrevDay"
                    defaultChecked={slot.cutoffPrevDay}
                  />{" "}
                  Cut-off previous day
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    name="isActive"
                    defaultChecked={slot.isActive}
                  />{" "}
                  Active
                </label>
                <div style={{ marginTop: "0.75rem" }}>
                  <button className="btn secondary" type="submit">
                    Save slot
                  </button>
                </div>
              </form>
            ))}
            </div>
          </div>

        </div>
      )}
    </div>
  );
}
