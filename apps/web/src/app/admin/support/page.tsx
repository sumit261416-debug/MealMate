"use client";

import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "@/lib/admin-api";
import { formatDateTime } from "@/lib/format";
import { Pager } from "@/components/AdminListChrome";
import {
  Badge,
  EmptyState,
  ErrorBanner,
  PageHeader,
} from "@/components/ui";

type Ticket = {
  id: string;
  subject: string;
  body: string;
  status: string;
  priority: string;
  createdAt: string;
  requester: { fullName: string | null; email: string | null };
  order: { id: string; status: string } | null;
};

type ListResponse = { items: Ticket[]; total: number };

/** Actions offered for each ticket status. */
const TICKET_ACTIONS: Record<string, { next: string; label: string; className: string }[]> = {
  open: [
    { next: "in_progress", label: "Start", className: "btn secondary" },
    { next: "resolved", label: "Resolve", className: "btn" },
    { next: "closed", label: "Close", className: "btn secondary" },
  ],
  in_progress: [
    { next: "resolved", label: "Resolve", className: "btn" },
    { next: "closed", label: "Close", className: "btn secondary" },
  ],
  resolved: [
    { next: "closed", label: "Close", className: "btn secondary" },
    { next: "open", label: "Reopen", className: "btn ghost" },
  ],
  closed: [{ next: "open", label: "Reopen", className: "btn ghost" }],
};

export default function SupportPage() {
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (status) params.set("status", status);
    if (page > 1) params.set("page", String(page));
    setData(await adminFetch<ListResponse>(`/support?${params}`));
    setError(null);
  }, [status, page]);

  useEffect(() => {
    void load().catch((err: Error) => setError(err.message));
  }, [load]);

  async function updateStatus(id: string, next: string) {
    setBusyId(id);
    try {
      await adminFetch(`/support/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: next }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="Support queue"
        description="Complaints and tickets. Status changes are audited."
      />
      {error ? <ErrorBanner message={error} /> : null}
      <div className="toolbar">
        <select
          className="select"
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All statuses</option>
          <option value="open">Open</option>
          <option value="in_progress">In progress</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
        </select>
        <button className="btn secondary" type="button" onClick={() => void load()}>
          Refresh
        </button>
      </div>
      {!data ? (
        <EmptyState message="Loading tickets…" />
      ) : (
        <div className="panel anim-rise">
          <table className="table">
            <thead>
              <tr>
                <th>Subject</th>
                <th>Requester</th>
                <th>Priority</th>
                <th>Status</th>
                <th>Created</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((ticket) => (
                <tr key={ticket.id}>
                  <td>
                    <div className="stack-sm">
                      <strong>{ticket.subject}</strong>
                      <span className="muted clamp-2" title={ticket.body}>{ticket.body}</span>
                      {ticket.order ? (
                        <span className="muted">Order {ticket.order.id}</span>
                      ) : null}
                    </div>
                  </td>
                  <td>
                    {ticket.requester.fullName ?? ticket.requester.email}
                  </td>
                  <td>
                    <Badge tone={ticket.priority === "high" ? "danger" : ticket.priority === "medium" ? "warn" : "neutral"}>
                      {ticket.priority}
                    </Badge>
                  </td>
                  <td>
                    <Badge
                      tone={
                        ticket.status === "open" || ticket.status === "in_progress"
                          ? "warn"
                          : "ok"
                      }
                    >
                      {ticket.status}
                    </Badge>
                  </td>
                  <td>{formatDateTime(ticket.createdAt)}</td>
                  <td>
                    <div className="row-actions">
                      {(TICKET_ACTIONS[ticket.status] ?? []).map((action) => (
                        <button
                          key={action.next}
                          className={action.className}
                          type="button"
                          disabled={busyId === ticket.id}
                          onClick={() => void updateStatus(ticket.id, action.next)}
                        >
                          {action.label}
                        </button>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.items.length === 0 ? <p className="muted">No tickets found.</p> : null}
          <div className="list-footer">
            <span className="muted">{data.total.toLocaleString("en-IN")} total</span>
            <Pager page={page} total={data.total} onPage={setPage} />
          </div>
        </div>
      )}
    </div>
  );
}
