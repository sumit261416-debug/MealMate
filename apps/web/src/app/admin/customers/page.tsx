"use client";

import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "@/lib/admin-api";
import { Pager } from "@/components/AdminListChrome";
import { formatDateTime } from "@/lib/format";
import { EmptyState, ErrorBanner, PageHeader } from "@/components/ui";

type Customer = {
  id: string;
  email: string | null;
  phone: string | null;
  fullName: string | null;
  isActive: boolean;
  createdAt: string;
  _count: { orders: number; addresses: number };
};

type ListResponse = { items: Customer[]; total: number };

type ResetCode = { name: string; code: string; expiresInMinutes: number };

export default function CustomersPage() {
  const [q, setQ] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resetCode, setResetCode] = useState<ResetCode | null>(null);
  const [resetBusyId, setResetBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (q) params.set("q", q);
    if (page > 1) params.set("page", String(page));
    setData(await adminFetch<ListResponse>(`/customers?${params}`));
  }, [q, page]);

  useEffect(() => {
    void load().catch((err: Error) => setError(err.message));
  }, [load]);

  async function createResetCode(customer: Customer) {
    if (
      !window.confirm(
        `Call ${customer.phone ?? "the registered number"} first and confirm it is ${customer.fullName ?? "the customer"}. Create a password reset OTP now?`,
      )
    ) {
      return;
    }
    setResetBusyId(customer.id);
    setError(null);
    try {
      const result = await adminFetch<{ code: string; expiresInMinutes: number }>(
        `/customers/${customer.id}/password-reset-code`,
        { method: "POST" },
      );
      setResetCode({ name: customer.fullName ?? customer.email ?? "the customer", ...result });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create a reset OTP");
    } finally {
      setResetBusyId(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="Customers"
        description="Safe search with pagination caps. No bulk export in MVP."
      />
      {error ? <ErrorBanner message={error} /> : null}
      {resetCode ? (
        <div className="panel">
          <p style={{ margin: 0 }}>
            Reset OTP for {resetCode.name}:{" "}
            <strong style={{ letterSpacing: "0.1em" }}>{resetCode.code}</strong>
            <br />
            <span className="muted">
              Read it to the customer on the call. It works once, for {resetCode.expiresInMinutes} minutes, and is
              not shown again.
            </span>
          </p>
        </div>
      ) : null}
      <div className="toolbar">
        <input
          className="input"
          placeholder="Search name / email / phone"
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setPage(1);
          }}
        />
        <button className="btn secondary" type="button" onClick={() => void load()}>
          Refresh
        </button>
      </div>
      {!data ? (
        <EmptyState message="Loading customers…" />
      ) : (
        <div className="panel anim-rise">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Contact</th>
                <th>Orders</th>
                <th>Addresses</th>
                <th>Joined</th>
                <th>App password</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((customer) => (
                <tr key={customer.id}>
                  <td>{customer.fullName ?? "—"}</td>
                  <td>
                    <div className="stack-sm">
                      <span>{customer.email}</span>
                      <span className="muted">{customer.phone}</span>
                    </div>
                  </td>
                  <td>{customer._count.orders}</td>
                  <td>{customer._count.addresses}</td>
                  <td>{formatDateTime(customer.createdAt)}</td>
                  <td>
                    {customer.isActive ? (
                      <button
                        className="btn secondary"
                        type="button"
                        disabled={resetBusyId === customer.id}
                        onClick={() => void createResetCode(customer)}
                      >
                        Reset OTP
                      </button>
                    ) : (
                      <span className="muted">Deleted</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="list-footer">
            <span className="muted">{data.total.toLocaleString("en-IN")} total</span>
            <Pager page={page} total={data.total} onPage={setPage} />
          </div>
        </div>
      )}
    </div>
  );
}
