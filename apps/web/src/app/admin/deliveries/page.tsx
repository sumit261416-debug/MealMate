"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { adminFetch } from "@/lib/admin-api";
import { formatDateTime, formatInrFromPaise } from "@/lib/format";
import { useQueryState } from "@/lib/use-query-state";
import { AdminListChrome } from "@/components/AdminListChrome";
import { Badge, PageHeader } from "@/components/ui";

type Delivery = {
  id: string;
  status: string;
  assigneeName: string | null;
  podNote: string | null;
  updatedAt: string;
  allowedStatuses: string[];
  order: {
    id: string;
    status: string;
    totalPaise: number;
    customer: { fullName: string | null; phone: string | null };
    partner: { businessName: string };
    mealSlot: { displayName: string } | null;
    address: {
      line1: string;
      pgName: string | null;
      roomFlat: string | null;
    } | null;
  };
};

type ListResponse = { items: Delivery[]; total: number };

/** Status changes besides (re)assigning; each shows only when the API allows it for the task. */
const STATUS_BUTTONS = [
  { status: "picked_up", label: "Picked up", className: "btn secondary" },
  { status: "delivered", label: "Delivered", className: "btn secondary" },
  { status: "failed", label: "Failed", className: "btn danger" },
  { status: "unassigned", label: "Unassign", className: "btn ghost" },
];

function DeliveriesInner() {
  const { get, setValues, setFilters } = useQueryState();
  const q = get("q");
  const status = get("status");
  const page = Number(get("page")) || 1;
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (status) params.set("status", status);
      if (page > 1) params.set("page", String(page));
      setData(await adminFetch<ListResponse>(`/deliveries?${params}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, [q, status, page]);

  useEffect(() => {
    void load();
  }, [load]);

  async function update(id: string, body: Record<string, string>) {
    setBusyId(id);
    setError(null);
    try {
      await adminFetch(`/deliveries/${id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusyId(null);
    }
  }

  function assign(task: Delivery) {
    const assigneeName = window
      .prompt("Rider / assignee name", task.assigneeName ?? "")
      ?.trim();
    if (!assigneeName) return;
    void update(task.id, { assigneeName, status: "assigned" });
  }

  function setStatus(task: Delivery, next: string) {
    // Cancelling a prompt aborts the change; an empty answer just means "no note".
    if (next === "delivered" || next === "failed") {
      const podNote = window.prompt(
        next === "delivered"
          ? "Proof of delivery note (optional)"
          : "What went wrong? (optional)",
      );
      if (podNote === null) return;
      void update(task.id, { status: next, podNote: podNote.trim() });
      return;
    }
    if (next === "unassigned" && !window.confirm("Remove the rider from this delivery?")) return;
    void update(task.id, { status: next });
  }

  return (
    <div>
      <PageHeader
        title="Delivery assignment"
        description="Manual rider assignment and proof-of-delivery for the pilot."
      />
      <AdminListChrome
        loading={loading && !data}
        error={error}
        empty={data && data.items.length === 0 ? "No delivery tasks yet." : null}
        total={data?.total}
        page={page}
        onPage={(next) => setValues({ page: next > 1 ? String(next) : null })}
        toolbar={
          <>
            <input
              className="input"
              placeholder="Search order / rider / kitchen"
              defaultValue={q}
              onBlur={(e) => setFilters({ q: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  setFilters({ q: (e.target as HTMLInputElement).value });
                }
              }}
            />
            <select
              className="select"
              value={status}
              onChange={(e) => setFilters({ status: e.target.value })}
            >
              <option value="">All statuses</option>
              <option value="unassigned">Unassigned</option>
              <option value="assigned">Assigned</option>
              <option value="picked_up">Picked up</option>
              <option value="delivered">Delivered</option>
              <option value="failed">Failed</option>
            </select>
            <button className="btn secondary" type="button" onClick={() => void load()}>
              Refresh
            </button>
          </>
        }
      >
        {data ? (
          <table className="table">
            <thead>
              <tr>
                <th>Order</th>
                <th>Address</th>
                <th>Assignee</th>
                <th>Status</th>
                <th>Updated</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((task) => (
                <tr key={task.id}>
                  <td>
                    <div className="stack-sm">
                      <strong>{task.order.id.slice(0, 10)}…</strong>
                      <span className="muted">
                        {task.order.partner.businessName} ·{" "}
                        {task.order.mealSlot?.displayName ?? "—"} ·{" "}
                        {formatInrFromPaise(task.order.totalPaise)}
                      </span>
                      <span className="muted">
                        {task.order.customer.fullName} {task.order.customer.phone}
                      </span>
                    </div>
                  </td>
                  <td>
                    {task.order.address
                      ? `${task.order.address.line1}${
                          task.order.address.pgName
                            ? `, ${task.order.address.pgName}`
                            : ""
                        }${
                          task.order.address.roomFlat
                            ? ` · ${task.order.address.roomFlat}`
                            : ""
                        }`
                      : "—"}
                  </td>
                  <td>{task.assigneeName ?? "—"}</td>
                  <td>
                    <Badge tone={task.status === "unassigned" ? "warn" : "ok"}>
                      {task.status}
                    </Badge>
                  </td>
                  <td>{formatDateTime(task.updatedAt)}</td>
                  <td>
                    {task.allowedStatuses.length === 0 ? (
                      <span className="muted">Done</span>
                    ) : (
                      <div className="row-actions">
                        {task.allowedStatuses.includes("assigned") ? (
                          <button
                            className="btn"
                            type="button"
                            disabled={busyId === task.id}
                            onClick={() => assign(task)}
                          >
                            {task.assigneeName ? "Reassign" : "Assign"}
                          </button>
                        ) : null}
                        {STATUS_BUTTONS.filter(({ status }) =>
                          task.allowedStatuses.includes(status),
                        ).map(({ status, label, className }) => (
                          <button
                            key={status}
                            className={className}
                            type="button"
                            disabled={busyId === task.id}
                            onClick={() => setStatus(task, status)}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    )}
                    {task.podNote ? (
                      <div className="muted" style={{ marginTop: "0.35rem" }}>
                        Note: {task.podNote}
                      </div>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
      </AdminListChrome>
    </div>
  );
}

export default function DeliveriesPage() {
  return (
    <Suspense fallback={<div className="empty-state">Loading…</div>}>
      <DeliveriesInner />
    </Suspense>
  );
}
