"use client";

import "leaflet/dist/leaflet.css";
import "./area-map.css";
import type * as Leaflet from "leaflet";
import { FormEvent, useEffect, useRef, useState } from "react";
import { searchPlaces, type Place } from "./geo-search";

type Point = { latitude: number; longitude: number };

export type MapArea = {
  id: string;
  name: string;
  kind: "city" | "area";
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number;
  isActive: boolean;
  kitchenCount: number;
};

export type MapKitchen = Point & { id: string; businessName: string; serviceable: boolean };

const INDIA: [number, number] = [22.6, 79.5];
const COLORS = { live: "#1a7a52", off: "#c2410c", draft: "#2563eb", kitchenOk: "#15803d", kitchenOff: "#dc2626" };

const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * The admin's map of where MealMate runs. Every area is a circle (green live, orange switched off) and every
 * approved kitchen a dot. Clicking the map or dragging the blue pin sets the centre of the area being added
 * or edited; a circle's popup offers Edit and Switch on/off.
 */
export function AreaMap({
  areas,
  kitchens,
  draft,
  editingId,
  focusKey,
  onPick,
  onEdit,
  onToggle,
  onAddInside,
}: {
  areas: MapArea[];
  kitchens: MapKitchen[];
  /** The area being added or edited, once it has a centre. */
  draft: (Point & { radiusMeters: number }) | null;
  editingId: string | null;
  /** Changes when the map should zoom to the draft (a search result, a quick pick, Edit). */
  focusKey: number;
  onPick: (point: Point, place?: Place) => void;
  onEdit: (id: string) => void;
  onToggle: (id: string) => void;
  /** "Add a locality here" from inside an area's circle. */
  onAddInside: (id: string, point: Point) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [L, setL] = useState<typeof Leaflet | null>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const areaLayer = useRef<Leaflet.LayerGroup | null>(null);
  const kitchenLayer = useRef<Leaflet.LayerGroup | null>(null);
  const draftCircle = useRef<Leaflet.Circle | null>(null);
  const draftPin = useRef<Leaflet.Marker | null>(null);
  // The latest callbacks, for Leaflet handlers bound once.
  const handlers = useRef({ onPick, onEdit, onToggle, onAddInside });
  handlers.current = { onPick, onEdit, onToggle, onAddInside };

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Place[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Leaflet needs `window`, so it loads in the browser only.
  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then((mod) => {
      if (!cancelled) setL(mod.default ?? mod);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Create the map once.
  useEffect(() => {
    if (!L || !boxRef.current || mapRef.current) return;
    const map = L.map(boxRef.current, { zoomControl: true, scrollWheelZoom: true, attributionControl: true }).setView(INDIA, 5);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    areaLayer.current = L.layerGroup().addTo(map);
    kitchenLayer.current = L.layerGroup().addTo(map);
    map.on("click", (event: Leaflet.LeafletMouseEvent) => {
      handlers.current.onPick({ latitude: round(event.latlng.lat), longitude: round(event.latlng.lng) });
    });
    // Buttons inside circle popups (Leaflet stops clicks inside a popup from bubbling, so bind them here).
    map.on("popupopen", (event: Leaflet.PopupEvent) => {
      event.popup
        .getElement()
        ?.querySelectorAll<HTMLButtonElement>("[data-area-action]")
        .forEach((button) =>
          button.addEventListener("click", () => {
            const { areaId, areaAction, lat, lng } = button.dataset;
            map.closePopup();
            if (areaAction === "edit") handlers.current.onEdit(areaId!);
            else if (areaAction === "toggle") handlers.current.onToggle(areaId!);
            else handlers.current.onAddInside(areaId!, { latitude: Number(lat), longitude: Number(lng) });
          }),
        );
    });
    mapRef.current = map;

    const mapped = areas.filter((a) => a.latitude !== null && a.longitude !== null);
    if (mapped.length > 0) {
      const bounds = mapped
        .map((a) => L.latLng(a.latitude!, a.longitude!).toBounds(a.radiusMeters * 2))
        .reduce((all, b) => all.extend(b));
      map.fitBounds(bounds, { padding: [24, 24], maxZoom: 12 });
    }
    // The box may have been laid out after Leaflet measured it.
    setTimeout(() => map.invalidateSize(), 100);
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, [L]); // eslint-disable-line react-hooks/exhaustive-deps

  // Area circles (the one being edited is drawn as the draft instead).
  useEffect(() => {
    if (!L || !areaLayer.current) return;
    areaLayer.current.clearLayers();
    for (const area of areas) {
      if (area.latitude === null || area.longitude === null || area.id === editingId) continue;
      const color = area.isActive ? COLORS.live : COLORS.off;
      const circle = L.circle([area.latitude, area.longitude], {
        radius: area.radiusMeters,
        color,
        weight: area.kind === "city" ? 2 : 1.5,
        dashArray: area.isActive ? undefined : "6 6",
        fillColor: color,
        fillOpacity: area.kind === "city" ? 0.08 : 0.16,
        // Clicking a circle opens its popup instead of moving the pin.
        bubblingMouseEvents: false,
      });
      circle.bindTooltip(`${area.name} · ${area.isActive ? "Live" : "Switched off"}`, { sticky: true, direction: "top" });
      // The popup opens where the circle was clicked, so "Add a locality here" can use that spot.
      circle.on("click", (event: Leaflet.LeafletMouseEvent) => {
        const lat = round(event.latlng.lat);
        const lng = round(event.latlng.lng);
        L.popup({ maxWidth: 280 })
          .setLatLng(event.latlng)
          .setContent(
            `<div class="map-popup">
              <strong>${escapeHtml(area.name)}</strong>
              <span class="map-popup-meta">${area.kind === "city" ? "City" : "Locality"} · ${km(area.radiusMeters)} · ${area.kitchenCount} kitchen${area.kitchenCount === 1 ? "" : "s"}</span>
              <span class="map-popup-status ${area.isActive ? "is-live" : "is-off"}">${area.isActive ? "Live" : "Switched off"}</span>
              <div class="map-popup-actions">
                <button type="button" class="btn secondary" data-area-action="edit" data-area-id="${area.id}">Edit</button>
                <button type="button" class="btn ${area.isActive ? "danger" : ""}" data-area-action="toggle" data-area-id="${area.id}">${area.isActive ? "Switch off" : "Switch on"}</button>
              </div>
              <button type="button" class="map-popup-add" data-area-action="here" data-area-id="${area.id}" data-lat="${lat}" data-lng="${lng}">＋ Add a locality here</button>
            </div>`,
          )
          .openOn(mapRef.current!);
      });
      circle.addTo(areaLayer.current);
    }
  }, [L, areas, editingId]);

  // Kitchen dots.
  useEffect(() => {
    if (!L || !kitchenLayer.current) return;
    kitchenLayer.current.clearLayers();
    for (const kitchen of kitchens) {
      L.circleMarker([kitchen.latitude, kitchen.longitude], {
        radius: 5,
        color: "#fff",
        weight: 2,
        fillColor: kitchen.serviceable ? COLORS.kitchenOk : COLORS.kitchenOff,
        fillOpacity: 1,
        bubblingMouseEvents: false,
      })
        .bindTooltip(`🍱 ${kitchen.businessName}${kitchen.serviceable ? "" : " — can't take orders here"}`, { direction: "top" })
        .addTo(kitchenLayer.current);
    }
  }, [L, kitchens]);

  // The area being added or edited: a blue circle with a pin that can be dragged.
  useEffect(() => {
    const map = mapRef.current;
    if (!L || !map) return;
    if (!draft) {
      draftCircle.current?.remove();
      draftPin.current?.remove();
      draftCircle.current = null;
      draftPin.current = null;
      return;
    }
    const at: [number, number] = [draft.latitude, draft.longitude];
    if (!draftCircle.current) {
      draftCircle.current = L.circle(at, {
        radius: draft.radiusMeters,
        color: COLORS.draft,
        weight: 2,
        dashArray: "8 6",
        fillColor: COLORS.draft,
        fillOpacity: 0.12,
        interactive: false,
      }).addTo(map);
      draftPin.current = L.marker(at, {
        draggable: true,
        autoPan: true,
        icon: L.divIcon({ className: "map-pin", html: "<span></span>", iconSize: [28, 36], iconAnchor: [14, 34] }),
        title: "Drag to move the centre",
      }).addTo(map);
      draftPin.current.on("drag", (event) => draftCircle.current?.setLatLng((event as Leaflet.LeafletMouseEvent).latlng));
      draftPin.current.on("dragend", () => {
        const p = draftPin.current!.getLatLng();
        handlers.current.onPick({ latitude: round(p.lat), longitude: round(p.lng) });
      });
    } else {
      draftCircle.current.setLatLng(at).setRadius(draft.radiusMeters);
      draftPin.current?.setLatLng(at);
    }
  }, [L, draft?.latitude, draft?.longitude, draft?.radiusMeters, draft === null]); // eslint-disable-line react-hooks/exhaustive-deps

  // Zoom to the draft when asked.
  useEffect(() => {
    const map = mapRef.current;
    if (!L || !map || !draft || focusKey === 0) return;
    // A circle's own getBounds needs it on the map; this works without.
    const bounds = L.latLng(draft.latitude, draft.longitude).toBounds(draft.radiusMeters * 2);
    map.flyToBounds(bounds, { padding: [30, 30], duration: 0.6, maxZoom: 15 });
  }, [L, focusKey]); // eslint-disable-line react-hooks/exhaustive-deps

  async function search(event: FormEvent) {
    event.preventDefault();
    const q = query.trim();
    if (q.length < 2) return;
    setSearching(true);
    setSearchError(null);
    try {
      const found = await searchPlaces(q);
      // The same place can come back twice (e.g. two map entries for one school).
      setResults(found.filter((place, i) => found.findIndex((p) => p.label === place.label) === i));
      if (found.length === 0) setSearchError(`No place in India matches “${q}”.`);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Search failed");
      setResults(null);
    } finally {
      setSearching(false);
    }
  }

  function choose(place: Place) {
    setResults(null);
    setQuery(place.label);
    handlers.current.onPick({ latitude: round(place.latitude), longitude: round(place.longitude) }, place);
  }

  return (
    <div className="area-map">
      <div ref={boxRef} className="area-map-canvas" role="application" aria-label="Map of MealMate areas" />

      <form className="area-map-search" onSubmit={search}>
        <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden>
          <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="m10.5 10.5 3 3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
        </svg>
        <input
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSearchError(null);
          }}
          onKeyDown={(e) => e.key === "Escape" && setResults(null)}
          placeholder="Search a city, sector or landmark"
          aria-label="Search a place"
        />
        <button type="submit" className="btn" disabled={searching || query.trim().length < 2}>
          {searching ? "…" : "Find"}
        </button>
        {results && results.length > 0 ? (
          <ul className="area-map-results" role="listbox">
            {results.map((place) => (
              <li key={`${place.latitude},${place.longitude}`} role="option" aria-selected={false}>
                <button type="button" onClick={() => choose(place)}>
                  <span>{place.label}</span>
                  {place.radiusMeters && place.radiusMeters >= 1000 ? <small>~{km(place.radiusMeters)}</small> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        {searchError ? <p className="area-map-search-error">{searchError}</p> : null}
      </form>

      <div className="area-map-legend" aria-hidden>
        <span><i style={{ background: COLORS.live }} /> Live</span>
        <span><i style={{ background: COLORS.off }} /> Switched off</span>
        <span><i style={{ background: COLORS.draft }} /> Editing</span>
        <span><i className="dot" style={{ background: COLORS.kitchenOk }} /> Kitchen</span>
      </div>

      {!draft ? <div className="area-map-hint">Click the map (or search) to place a new area</div> : null}
    </div>
  );
}

const round = (n: number) => Math.round(n * 1e5) / 1e5;
const km = (meters: number) => `${Number((meters / 1000).toFixed(1))} km`;
