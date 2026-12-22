"use client";

import { FormEvent, useMemo, useRef, useState } from "react";
import { Dropdown } from "@/components/Dropdown";
import { adminFetch } from "@/lib/admin-api";
import { AreaMap, type MapKitchen } from "./AreaMap";
import { placeAt, type Place } from "./geo-search";
import { INDIA_CITIES, parseLatLng, slugify } from "./india-cities";

export type ServiceArea = {
  id: string;
  name: string;
  code: string;
  kind: "city" | "area";
  city: string | null;
  state: string | null;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number;
  isActive: boolean;
  pausedMessage: string | null;
  pausedAt: string | null;
  kitchenCount: number;
  orderCount: number;
};

type AreaCheck = {
  status: "open" | "paused" | "outside" | "unrestricted";
  serviceable: boolean;
  area: { name: string; kind: string; city: string | null } | null;
  message: string | null;
};

type Draft = {
  kind: "city" | "area";
  name: string;
  code: string;
  city: string;
  state: string;
  location: string;
  radiusKm: string;
  pausedMessage: string;
  isActive: boolean;
};

const EMPTY: Draft = {
  kind: "city",
  name: "",
  code: "",
  city: "",
  state: "",
  location: "",
  radiusKm: "15",
  pausedMessage: "",
  isActive: true,
};

function draftOf(area: ServiceArea): Draft {
  return {
    kind: area.kind,
    name: area.name,
    code: area.code,
    city: area.city ?? "",
    state: area.state ?? "",
    location: area.latitude !== null && area.longitude !== null ? `${area.latitude}, ${area.longitude}` : "",
    radiusKm: String(area.radiusMeters / 1000),
    pausedMessage: area.pausedMessage ?? "",
    isActive: area.isActive,
  };
}

const km = (meters: number) => `${Number((meters / 1000).toFixed(1))} km`;

export function ServiceAreas({
  areas,
  restricted,
  blockedKitchens,
  kitchens,
  onChanged,
  onError,
  onMessage,
}: {
  areas: ServiceArea[];
  restricted: boolean;
  blockedKitchens: number;
  kitchens: MapKitchen[];
  onChanged: () => Promise<void>;
  onError: (message: string | null) => void;
  onMessage: (message: string | null) => void;
}) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [editing, setEditing] = useState<ServiceArea | null>(null);
  const [codeTouched, setCodeTouched] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [probe, setProbe] = useState("");
  const [probeResult, setProbeResult] = useState<AreaCheck | null>(null);
  // Bumped to zoom the map to the draft circle.
  const [focusKey, setFocusKey] = useState(0);
  // Once the admin types a name, picking on the map no longer overwrites it.
  const [namesTouched, setNamesTouched] = useState(false);
  // What OpenStreetMap calls the picked spot, e.g. "Sector 62, Noida, Uttar Pradesh".
  const [placeLabel, setPlaceLabel] = useState<string | null>(null);
  const lookup = useRef(0);

  const draftPoint = parseLatLng(draft.location);
  const draftRadius = Math.round(Number(draft.radiusKm) * 1000);
  const mapDraft =
    draftPoint && Number.isFinite(draftRadius) && draftRadius >= 500 && draftRadius <= 60_000
      ? { ...draftPoint, radiusMeters: draftRadius }
      : draftPoint
        ? { ...draftPoint, radiusMeters: 1000 }
        : null;

  const cities = useMemo(
    () => [...new Set(areas.filter((a) => a.kind === "city").map((a) => a.name))].sort(),
    [areas],
  );
  const live = areas.filter((a) => a.isActive && a.latitude !== null).length;
  const paused = areas.filter((a) => !a.isActive).length;
  const shown = areas.filter((area) =>
    `${area.name} ${area.city ?? ""} ${area.state ?? ""}`.toLowerCase().includes(filter.trim().toLowerCase()),
  );

  function update(patch: Partial<Draft>) {
    setDraft((current) => {
      const next = { ...current, ...patch };
      // The code follows the name until it is typed by hand.
      if (!codeTouched && !editing && (patch.name !== undefined || patch.city !== undefined || patch.kind !== undefined)) {
        next.code = slugify(next.kind === "area" && next.city ? `${next.city}-${next.name}` : next.name);
      }
      return next;
    });
  }

  function pickCity(name: string) {
    const preset = INDIA_CITIES.find((c) => c.name === name);
    if (!preset) return;
    update({
      kind: "city",
      name: preset.name,
      city: preset.name,
      state: preset.state,
      location: `${preset.latitude}, ${preset.longitude}`,
      radiusKm: String(preset.radiusKm),
    });
    setPlaceLabel(`${preset.name}, ${preset.state}`);
    setFocusKey((k) => k + 1);
  }

  /** Fills the names from a place, unless the admin typed their own (or is editing an area). */
  function fillNames(place: Place, kind: Draft["kind"]) {
    if (editing || namesTouched) return;
    const name = kind === "city" ? place.city ?? place.locality : place.locality ?? place.city;
    update({
      ...(name ? { name } : {}),
      city: place.city ?? "",
      state: place.state ?? "",
    });
  }

  /** A spot picked on the map: a click, a dragged pin, or a search result (with `place`). */
  function pickOnMap(point: { latitude: number; longitude: number }, place?: Place) {
    onError(null);
    const seq = ++lookup.current;
    if (place) {
      // A searched city or district gets a city circle; a sector or landmark a locality.
      const kind: Draft["kind"] = editing
        ? draft.kind
        : place.locality || (place.radiusMeters ?? 0) < 6000
          ? "area"
          : "city";
      const radiusKm = place.radiusMeters
        ? String(Math.min(kind === "city" ? 40 : 5, Math.max(kind === "city" ? 5 : 1, place.radiusMeters / 1000)))
        : draft.radiusKm;
      update({ kind, location: `${point.latitude}, ${point.longitude}`, ...(editing ? {} : { radiusKm }) });
      setPlaceLabel(place.label);
      fillNames(place, kind);
      setFocusKey((k) => k + 1);
      return;
    }
    update({ location: `${point.latitude}, ${point.longitude}` });
    setPlaceLabel("Looking up this spot…");
    void placeAt(point.latitude, point.longitude).then((found) => {
      if (seq !== lookup.current) return;
      setPlaceLabel(found?.label ?? null);
      if (found) fillNames(found, draft.kind);
    });
  }

  function startEdit(area: ServiceArea) {
    setEditing(area);
    setCodeTouched(true);
    setDraft(draftOf(area));
    setPlaceLabel(null);
    onMessage(null);
    onError(null);
    if (area.latitude !== null) setFocusKey((k) => k + 1);
    document.getElementById("area-editor")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function reset() {
    setEditing(null);
    setCodeTouched(false);
    setNamesTouched(false);
    setPlaceLabel(null);
    setDraft(EMPTY);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    onError(null);
    onMessage(null);
    const point = parseLatLng(draft.location);
    if (!point) {
      onError('Enter the centre as "latitude, longitude" (e.g. 28.6273, 77.3713) or paste a Google Maps link.');
      return;
    }
    const radiusMeters = Math.round(Number(draft.radiusKm) * 1000);
    if (!Number.isFinite(radiusMeters) || radiusMeters < 500 || radiusMeters > 60_000) {
      onError("Radius must be between 0.5 and 60 km.");
      return;
    }
    const body = {
      kind: draft.kind,
      name: draft.name.trim(),
      code: draft.code.trim(),
      city: draft.kind === "city" ? draft.name.trim() : draft.city.trim() || null,
      state: draft.state.trim() || null,
      ...point,
      radiusMeters,
      pausedMessage: draft.pausedMessage.trim() || null,
      isActive: draft.isActive,
    };
    setBusy("save");
    try {
      if (editing) {
        await adminFetch(`/service-config/areas/${editing.id}`, { method: "PATCH", body: JSON.stringify(body) });
        onMessage(`${body.name} updated.`);
      } else {
        await adminFetch("/service-config/areas", { method: "POST", body: JSON.stringify(body) });
        onMessage(`${body.name} added${body.isActive ? " — MealMate is live there" : " (switched off)"}.`);
      }
      reset();
      await onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(null);
    }
  }

  async function toggle(area: ServiceArea) {
    const turningOff = area.isActive;
    const question = turningOff
      ? `Switch off MealMate in ${area.name}?\n\nCustomers there won't see kitchens or be able to order or buy meal plans${
          area.kind === "city" ? " — in every locality of this city" : ""
        }. Orders and plans already paid for carry on.`
      : `Switch MealMate back on in ${area.name}? Customers can order again right away.`;
    if (!window.confirm(question)) return;
    onError(null);
    onMessage(null);
    setBusy(area.id);
    try {
      await adminFetch(`/service-config/areas/${area.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !area.isActive }),
      });
      onMessage(turningOff ? `MealMate is switched off in ${area.name}.` : `MealMate is live again in ${area.name}.`);
      await onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(null);
    }
  }

  async function remove(area: ServiceArea) {
    if (!window.confirm(`Delete ${area.name}? This can't be undone.`)) return;
    onError(null);
    onMessage(null);
    setBusy(area.id);
    try {
      await adminFetch(`/service-config/areas/${area.id}`, { method: "DELETE" });
      if (editing?.id === area.id) reset();
      onMessage(`${area.name} deleted.`);
      await onChanged();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(null);
    }
  }

  async function check(event: FormEvent) {
    event.preventDefault();
    onError(null);
    const point = parseLatLng(probe);
    if (!point) {
      onError('Enter "latitude, longitude" or paste a Google Maps link to check.');
      return;
    }
    try {
      setProbeResult(
        await adminFetch<AreaCheck>(`/service-config/check?lat=${point.latitude}&lng=${point.longitude}`),
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed");
    }
  }

  return (
    // overflow visible: an open dropdown must not be clipped by the panel.
    <div className="panel detail-wide" style={{ overflow: "visible" }}>
      <div className="panel-head">
        <div>
          <h2 style={{ marginBottom: "0.25rem" }}>Cities & areas</h2>
          <p className="muted" style={{ margin: 0 }}>
            Where MealMate runs. Switch a city or a locality off to stop new orders there; switching a city off
            pauses every locality inside it.
          </p>
        </div>
        <div className="badge-list" style={{ flexWrap: "nowrap", flexShrink: 0 }}>
          <span className="badge tone-ok">{live} live</span>
          <span className={`badge ${paused ? "tone-danger" : ""}`}>{paused} switched off</span>
        </div>
      </div>

      {!restricted ? (
        <div className="notice" role="status" style={{ marginTop: "1rem" }}>
          No city is on the map yet, so MealMate is open everywhere in India. Click the map or search to add your first city — from then
          on customers outside your cities and localities can&apos;t order.
        </div>
      ) : null}
      {blockedKitchens > 0 ? (
        <div className="error-banner" role="status" style={{ marginTop: "1rem" }}>
          {blockedKitchens} approved {blockedKitchens === 1 ? "kitchen is" : "kitchens are"} outside the live areas,
          so customers can&apos;t order from {blockedKitchens === 1 ? "it" : "them"}.
        </div>
      ) : null}

      <div id="area-editor" className="area-editor">
        <AreaMap
          areas={areas}
          kitchens={kitchens}
          draft={mapDraft}
          editingId={editing?.id ?? null}
          focusKey={focusKey}
          onPick={pickOnMap}
          onEdit={(id) => {
            const area = areas.find((a) => a.id === id);
            if (area) startEdit(area);
          }}
          onToggle={(id) => {
            const area = areas.find((a) => a.id === id);
            if (area) void toggle(area);
          }}
          onAddInside={(id, point) => {
            const area = areas.find((a) => a.id === id);
            if (!area) return;
            // A new locality inside this area: start a fresh form in its city.
            setEditing(null);
            setCodeTouched(false);
            setNamesTouched(false);
            const city = area.kind === "city" ? area.name : area.city ?? "";
            setDraft({
              ...EMPTY,
              kind: "area",
              city,
              state: area.state ?? "",
              radiusKm: "3",
              location: `${point.latitude}, ${point.longitude}`,
              code: slugify(city),
            });
            onError(null);
            setPlaceLabel("Looking up this spot…");
            const seq = ++lookup.current;
            void placeAt(point.latitude, point.longitude).then((found) => {
              if (seq !== lookup.current) return;
              setPlaceLabel(found?.label ?? null);
              const name = found?.locality;
              if (name) setDraft((d) => (d.name ? d : { ...d, name, code: slugify(`${city}-${name}`) }));
            });
          }}
        />
        <form id="area-form" onSubmit={save} className="area-form">
          <h3>{editing ? `Edit ${editing.name}` : "Add a city or locality"}</h3>
          <div className="field-pair">
            <div className="field">
              <label htmlFor="areaKind">Type</label>
              <Dropdown
                id="areaKind"
                value={draft.kind}
                options={[
                  { value: "city", label: "Whole city", hint: "10–25 km" },
                  { value: "area", label: "Locality / sector", hint: "1–5 km" },
                ]}
                onChange={(kind) => update({ kind: kind as Draft["kind"], radiusKm: kind === "area" ? "3" : "15" })}
              />
            </div>
            {draft.kind === "city" && !editing ? (
              <div className="field">
                <label htmlFor="areaPreset">Quick pick</label>
                <Dropdown
                  id="areaPreset"
                  value={INDIA_CITIES.some((c) => c.name === draft.name) ? draft.name : ""}
                  options={INDIA_CITIES.map((c) => ({ value: c.name, label: c.name, hint: c.state }))}
                  onChange={pickCity}
                  placeholder="Choose a city…"
                  searchable
                  searchPlaceholder="Search city or state"
                />
              </div>
            ) : (
              <div className="field">
                <label htmlFor="areaCity">City</label>
                <input
                  id="areaCity"
                  className="input"
                  list="area-cities"
                  value={draft.city}
                  onChange={(e) => {
                    setNamesTouched(true);
                    update({ city: e.target.value });
                  }}
                  placeholder="e.g. Noida"
                />
                <datalist id="area-cities">
                  {cities.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </div>
            )}
          </div>
          <div className="field-pair">
            <div className="field">
              <label htmlFor="areaName">{draft.kind === "city" ? "City name" : "Locality name"}</label>
              <input
                id="areaName"
                className="input"
                value={draft.name}
                onChange={(e) => {
                  setNamesTouched(true);
                  update({ name: e.target.value });
                }}
                placeholder={draft.kind === "city" ? "e.g. Noida" : "e.g. Sector 62"}
                required
                minLength={2}
              />
            </div>
            <div className="field">
              <label htmlFor="areaState">State</label>
              <input
                id="areaState"
                className="input"
                value={draft.state}
                onChange={(e) => {
                  setNamesTouched(true);
                  update({ state: e.target.value });
                }}
                placeholder="e.g. Uttar Pradesh"
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="areaLocation">Centre — click the map, or type latitude, longitude / paste a Google Maps link</label>
            <input
              id="areaLocation"
              className="input"
              value={draft.location}
              onChange={(e) => {
                update({ location: e.target.value });
                setPlaceLabel(null);
              }}
              onBlur={() => draftPoint && setFocusKey((k) => k + 1)}
              placeholder="Click the map to set"
              required
            />
            {placeLabel ? <span className="area-place">📍 {placeLabel}</span> : null}
          </div>
          <div className="field-pair">
            <div className="field">
              <label htmlFor="areaRadius">Radius (km)</label>
              <input
                id="areaRadius"
                className="input"
                type="number"
                min={0.5}
                max={60}
                step={0.5}
                value={draft.radiusKm}
                onChange={(e) => update({ radiusKm: e.target.value })}
                required
              />
              <input
                type="range"
                className="area-radius-slider"
                aria-label="Radius slider"
                min={0.5}
                max={draft.kind === "city" ? 60 : 10}
                step={0.5}
                value={Math.min(Number(draft.radiusKm) || 0.5, draft.kind === "city" ? 60 : 10)}
                onChange={(e) => update({ radiusKm: e.target.value })}
              />
            </div>
            <div className="field">
              <label htmlFor="areaCode">Code</label>
              <input
                id="areaCode"
                className="input"
                value={draft.code}
                onChange={(e) => {
                  setCodeTouched(true);
                  update({ code: e.target.value });
                }}
                pattern="[A-Za-z0-9_\-]{2,40}"
                required
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="areaPaused">Message while switched off (optional)</label>
            <input
              id="areaPaused"
              className="input"
              value={draft.pausedMessage}
              maxLength={200}
              onChange={(e) => update({ pausedMessage: e.target.value })}
              placeholder={`MealMate is paused in ${draft.name || "this area"} right now. We'll be back soon!`}
            />
          </div>
          <label className="check-row">
            <input type="checkbox" checked={draft.isActive} onChange={(e) => update({ isActive: e.target.checked })} /> Live
            (customers here can order)
          </label>
          <div style={{ display: "flex", gap: "0.5rem", marginTop: "0.75rem" }}>
            <button className={`btn ${busy === "save" ? "loading" : ""}`} type="submit" disabled={busy === "save"}>
              {editing ? "Save changes" : "Add"}
            </button>
            {editing ? (
              <button className="btn secondary" type="button" onClick={reset}>
                Cancel
              </button>
            ) : null}
          </div>
        </form>
      </div>

      {areas.length > 0 ? (
        <>
          <div className="toolbar" style={{ marginTop: "1rem" }}>
            <input
              className="input"
              style={{ maxWidth: 280 }}
              placeholder="Search city, area or state"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <span className="toolbar-count muted">{shown.length} shown</span>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Type</th>
                  <th>Radius</th>
                  <th>Kitchens</th>
                  <th>Orders</th>
                  <th>Status</th>
                  <th aria-label="Actions" />
                </tr>
              </thead>
              <tbody>
                {shown.map((area) => (
                  <tr key={area.id}>
                    <td>
                      <strong>{area.name}</strong>
                      <div className="muted" style={{ fontSize: "0.78rem" }}>
                        {[area.kind === "area" ? area.city : null, area.state].filter(Boolean).join(", ") || area.code}
                      </div>
                    </td>
                    <td>
                      <span className={`badge ${area.kind === "city" ? "tone-info" : ""}`}>
                        {area.kind === "city" ? "City" : "Locality"}
                      </span>
                    </td>
                    <td>{area.latitude === null ? "—" : km(area.radiusMeters)}</td>
                    <td>{area.kitchenCount}</td>
                    <td>{area.orderCount}</td>
                    <td>
                      {area.latitude === null ? (
                        <span className="badge tone-warn" title="Add a centre so this area counts">
                          No map location
                        </span>
                      ) : area.isActive ? (
                        <span className="badge tone-ok">Live</span>
                      ) : (
                        <span
                          className="badge tone-danger"
                          title={area.pausedAt ? `Since ${new Date(area.pausedAt).toLocaleString("en-IN")}` : undefined}
                        >
                          Switched off
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="row-actions" style={{ display: "flex", gap: "0.4rem", justifyContent: "flex-end" }}>
                        <button
                          type="button"
                          className={`btn ${area.isActive ? "danger" : ""}`}
                          disabled={busy === area.id}
                          onClick={() => void toggle(area)}
                        >
                          {area.isActive ? "Switch off" : "Switch on"}
                        </button>
                        <button type="button" className="btn secondary" onClick={() => startEdit(area)}>
                          Edit
                        </button>
                        {area.orderCount === 0 ? (
                          <button
                            type="button"
                            className="btn secondary"
                            disabled={busy === area.id}
                            onClick={() => void remove(area)}
                          >
                            Delete
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      <div className="area-check">
        <form onSubmit={check} className="panel-section" style={{ margin: 0 }}>
          <h3>Check a location</h3>
          <p className="muted" style={{ marginTop: 0 }}>
            See what a customer or kitchen at a spot would get.
          </p>
          <div className="field">
            <label htmlFor="areaProbe">Latitude, longitude or Google Maps link</label>
            <input
              id="areaProbe"
              className="input"
              value={probe}
              onChange={(e) => setProbe(e.target.value)}
              placeholder="28.6301, 77.3762"
            />
          </div>
          <button className="btn secondary" type="submit">
            Check
          </button>
          {probeResult ? (
            <div style={{ marginTop: "0.85rem" }}>
              <span className={`badge ${probeResult.serviceable ? "tone-ok" : "tone-danger"}`}>
                {
                  {
                    open: "Live",
                    unrestricted: "Live (no areas set)",
                    paused: "Switched off",
                    outside: "Not served",
                  }[probeResult.status]
                }
              </span>
              <p style={{ margin: "0.5rem 0 0" }}>
                {probeResult.area
                  ? `${probeResult.area.name}${probeResult.area.kind === "area" && probeResult.area.city ? `, ${probeResult.area.city}` : ""}`
                  : null}
                {probeResult.message ? <span className="muted"> — {probeResult.message}</span> : null}
              </p>
            </div>
          ) : null}
        </form>
      </div>
    </div>
  );
}
