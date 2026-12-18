"use client";

import styles from "./admin-list.module.css";

/** Matches the API's default `pageSize` for admin lists. */
export const ADMIN_PAGE_SIZE = 20;

/** Previous / next controls for a paginated admin list; hidden when everything fits on one page. */
export function Pager({
  page,
  total,
  onPage,
  pageSize = ADMIN_PAGE_SIZE,
}: {
  page: number;
  total: number;
  onPage: (page: number) => void;
  pageSize?: number;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (pages <= 1 && page <= 1) return null;
  return (
    <nav className="pager" aria-label="Pages">
      <button className="btn secondary btn-sm" type="button" disabled={page <= 1} onClick={() => onPage(page - 1)}>
        ← Previous
      </button>
      <span className="pager-status">
        Page {page} of {pages}
      </span>
      <button className="btn secondary btn-sm" type="button" disabled={page >= pages} onClick={() => onPage(page + 1)}>
        Next →
      </button>
    </nav>
  );
}

export function AdminListChrome({
  children,
  toolbar,
  error,
  empty,
  loading,
  total,
  page,
  onPage,
}: {
  children: React.ReactNode;
  toolbar?: React.ReactNode;
  error?: string | null;
  empty?: string | null;
  loading?: boolean;
  total?: number;
  page?: number;
  onPage?: (page: number) => void;
}) {
  const pager =
    typeof total === "number" && page && onPage ? <Pager page={page} total={total} onPage={onPage} /> : null;
  return (
    <div className={styles.wrap}>
      {toolbar ? <div className={`toolbar ${styles.toolbar}`}>{toolbar}</div> : null}
      {error ? (
        <div className="error-banner" role="alert">
          {error}
        </div>
      ) : null}
      {loading ? <div className={`empty-state ${styles.state}`}>Loading…</div> : null}
      {!loading && empty ? (
        <>
          <div className={`empty-state ${styles.state}`}>{empty}</div>
          {pager}
        </>
      ) : null}
      {!loading && !empty ? (
        <div className={`panel anim-rise ${styles.panel}`}>
          {children}
          {typeof total === "number" || pager ? (
            <div className="list-footer">
              {typeof total === "number" ? <span className="muted">{total.toLocaleString("en-IN")} total</span> : <span />}
              {pager}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
