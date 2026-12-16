"use client";

import { useState } from "react";
import { adminFetch } from "@/lib/admin-api";
import { formatInrFromPaise } from "@/lib/format";
import { Badge } from "@/components/ui";

type PhotoCallbacks = {
  onRemoved: () => unknown;
  onError: (message: string) => void;
};

/**
 * Takes a dish's photo down (not the dish, not food, a face, a watermark…). The kitchen gets a
 * notification with the reason and can upload a new one.
 */
function useRemovePhoto(item: { id: string; name: string }, { onRemoved, onError }: PhotoCallbacks) {
  const [busy, setBusy] = useState(false);

  async function remove() {
    const reason = window.prompt(
      `Remove the photo of ${item.name}? The kitchen is told why and can upload another one.\n\nReason (optional):`,
      "Please show the dish itself.",
    );
    if (reason === null) return;
    setBusy(true);
    try {
      await adminFetch(`/menus/items/${item.id}/photo`, {
        method: "DELETE",
        body: JSON.stringify({ reason: reason.trim() || undefined }),
      });
      await onRemoved();
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not remove the photo");
    } finally {
      setBusy(false);
    }
  }

  return { busy, remove };
}

/** A small thumbnail of a dish's photo with a Remove button, for a table cell. */
export function DishPhoto({
  item,
  ...callbacks
}: { item: { id: string; name: string; imageUrl: string | null } } & PhotoCallbacks) {
  const { busy, remove } = useRemovePhoto(item, callbacks);

  if (!item.imageUrl) {
    return (
      <span className="dish-thumb empty" title="No photo yet">
        No photo
      </span>
    );
  }

  return (
    <span className="dish-photo">
      <a href={item.imageUrl} target="_blank" rel="noreferrer" title="Open the full photo">
        {/* eslint-disable-next-line @next/next/no-img-element -- the photo is served by the bucket, not Next */}
        <img className="dish-thumb" src={item.imageUrl} alt={`Photo of ${item.name}`} loading="lazy" />
      </a>
      <button className="btn secondary small" type="button" disabled={busy} onClick={() => void remove()}>
        {busy ? "Removing…" : "Remove photo"}
      </button>
    </span>
  );
}

export type DishCardItem = {
  id: string;
  name: string;
  description: string | null;
  pricePaise: number;
  isVeg: boolean;
  isAvailable: boolean;
  imageUrl: string | null;
};

/** A dish as a card: its photo, square as customers see it, then its details and a Remove photo button. */
export function DishCard({ item, ...callbacks }: { item: DishCardItem } & PhotoCallbacks) {
  const { busy, remove } = useRemovePhoto(item, callbacks);

  return (
    <article className={item.isAvailable ? "dish-card" : "dish-card unavailable"}>
      {item.imageUrl ? (
        <a className="dish-card-photo" href={item.imageUrl} target="_blank" rel="noreferrer" title="Open the full photo">
          {/* eslint-disable-next-line @next/next/no-img-element -- the photo is served by the bucket, not Next */}
          <img src={item.imageUrl} alt={`Photo of ${item.name}`} loading="lazy" />
        </a>
      ) : (
        <div className="dish-card-photo empty">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
            <path
              d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.3l1.2-1.8A1.5 1.5 0 0 1 10.2 3.5h3.6a1.5 1.5 0 0 1 1.2.7L16.2 6h1.3A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <circle cx="12" cy="12.5" r="3.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          <span>No photo yet</span>
        </div>
      )}

      <div className="dish-card-body">
        <div className="dish-card-name">
          <span
            className={item.isVeg ? "veg-mark" : "veg-mark non-veg"}
            role="img"
            aria-label={item.isVeg ? "Vegetarian" : "Non-vegetarian"}
          />
          <span>{item.name}</span>
        </div>
        <div className="dish-card-price">
          <strong>{formatInrFromPaise(item.pricePaise)}</strong>
          {item.isAvailable ? null : <Badge>Unavailable</Badge>}
        </div>
        {item.description ? <p className="dish-card-desc">{item.description}</p> : null}
      </div>

      {item.imageUrl ? (
        <div className="dish-card-foot">
          <button
            className="btn secondary small remove-photo"
            type="button"
            disabled={busy}
            onClick={() => void remove()}
          >
            {busy ? "Removing…" : "Remove photo"}
          </button>
        </div>
      ) : null}
    </article>
  );
}
