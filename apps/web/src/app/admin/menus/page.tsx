"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { adminFetch } from "@/lib/admin-api";
import { useQueryState } from "@/lib/use-query-state";
import { Pager } from "@/components/AdminListChrome";
import { DishCard, type DishCardItem } from "@/components/DishPhoto";
import {
  Badge,
  EmptyState,
  ErrorBanner,
  PageHeader,
  partnerTone,
} from "@/components/ui";

type MenuRow = {
  id: string;
  title: string;
  isPublished: boolean;
  partner: { id: string; businessName: string; status: string };
  items: DishCardItem[];
};

type ListResponse = { items: MenuRow[]; total: number };

function MenusInner() {
  const { get, setValues, setFilters } = useQueryState();
  const q = get("q");
  const published = get("published");
  const page = Number(get("page")) || 1;
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);
  const reload = useCallback(() => setReloads((n) => n + 1), []);

  useEffect(() => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (published) params.set("published", published);
    if (page > 1) params.set("page", String(page));
    // A reply for filters that have since changed is dropped.
    let current = true;
    adminFetch<ListResponse>(`/menus?${params}`).then(
      (next) => {
        if (!current) return;
        setData(next);
        setError(null);
      },
      (err: Error) => {
        if (current) setError(err.message);
      },
    );
    return () => {
      current = false;
    };
  }, [q, published, page, reloads]);

  async function togglePublish(id: string, isPublished: boolean) {
    setBusyId(id);
    try {
      await adminFetch(`/menus/${id}/publish`, {
        method: "PATCH",
        body: JSON.stringify({ isPublished }),
      });
      setData((prev) =>
        prev && { ...prev, items: prev.items.map((menu) => (menu.id === id ? { ...menu, isPublished } : menu)) },
      );
      reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="Menu review"
        description="Publish a menu once its kitchen is approved. Dish photos go live as soon as a kitchen uploads them, so remove any that don't show the dish."
      />
      {error ? <ErrorBanner message={error} /> : null}
      <div className="toolbar">
        <input
          className="input"
          type="search"
          placeholder="Search menu or kitchen"
          defaultValue={q}
          onBlur={(e) => setFilters({ q: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === "Enter") setFilters({ q: (e.target as HTMLInputElement).value });
          }}
        />
        <select
          className="select"
          value={published}
          onChange={(e) => setFilters({ published: e.target.value })}
        >
          <option value="">All menus</option>
          <option value="false">Unpublished</option>
          <option value="true">Published</option>
        </select>
        <button className="btn secondary" type="button" onClick={reload}>
          Refresh
        </button>
        {data ? (
          <span className="muted toolbar-count">
            {data.total} {data.total === 1 ? "menu" : "menus"}
          </span>
        ) : null}
      </div>

      {!data ? (
        <EmptyState message="Loading menus…" />
      ) : data.items.length === 0 ? (
        <EmptyState message="No menus found." />
      ) : (
        <div className="menu-review-list">
          {data.items.map((menu) => (
            <MenuCard
              key={menu.id}
              menu={menu}
              busy={busyId === menu.id}
              onPublish={(next) => void togglePublish(menu.id, next)}
              onChanged={reload}
              onError={setError}
            />
          ))}
        </div>
      )}

      {data ? (
        <Pager
          page={page}
          total={data.total}
          onPage={(next) => setValues({ page: next > 1 ? String(next) : null })}
        />
      ) : null}
    </div>
  );
}

/** "under_review" → "Under review" */
function statusLabel(status: string) {
  const words = status.replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function MenuCard({
  menu,
  busy,
  onPublish,
  onChanged,
  onError,
}: {
  menu: MenuRow;
  busy: boolean;
  onPublish: (isPublished: boolean) => void;
  onChanged: () => unknown;
  onError: (message: string) => void;
}) {
  const withPhoto = menu.items.filter((item) => item.imageUrl).length;
  const approved = menu.partner.status === "approved";

  return (
    <section className="panel menu-card anim-rise">
      <header className="menu-card-head">
        <div className="menu-card-title">
          <div className="menu-card-name">
            <h2>{menu.title}</h2>
            <Badge tone={menu.isPublished ? "ok" : "warn"}>
              {menu.isPublished ? "Published" : "Unpublished"}
            </Badge>
          </div>
          <div className="menu-card-meta">
            <Link href={`/admin/partners/${menu.partner.id}`}>{menu.partner.businessName}</Link>
            <Badge tone={partnerTone(menu.partner.status)}>{statusLabel(menu.partner.status)}</Badge>
            <span className="muted">
              {menu.items.length} {menu.items.length === 1 ? "dish" : "dishes"} · {withPhoto} with{" "}
              {withPhoto === 1 ? "photo" : "photos"}
            </span>
          </div>
        </div>

        <div className="menu-card-actions">
          {menu.isPublished ? (
            <button className="btn secondary" type="button" disabled={busy} onClick={() => onPublish(false)}>
              Unpublish
            </button>
          ) : (
            <button className="btn" type="button" disabled={busy || !approved} onClick={() => onPublish(true)}>
              Publish
            </button>
          )}
          {!menu.isPublished && !approved ? (
            <span className="menu-card-hint">Approve the kitchen first</span>
          ) : null}
        </div>
      </header>

      {menu.items.length ? (
        <ul className="dish-grid">
          {menu.items.map((item) => (
            <li key={item.id}>
              <DishCard item={item} onRemoved={onChanged} onError={onError} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted menu-card-empty">No dishes in this menu yet.</p>
      )}
    </section>
  );
}

export default function MenusPage() {
  return (
    <Suspense fallback={<div className="empty-state">Loading…</div>}>
      <MenusInner />
    </Suspense>
  );
}
