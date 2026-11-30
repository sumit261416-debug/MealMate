"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { adminFetch } from "@/lib/admin-api";
import { useQueryState } from "@/lib/use-query-state";
import { AdminListChrome } from "@/components/AdminListChrome";
import { Badge, PageHeader, partnerTone } from "@/components/ui";

type Partner = {
  id: string;
  businessName: string;
  status: string;
  contactEmail: string | null;
  contactPhone: string | null;
  _count: { menus: number; orders: number };
};

type ListResponse = { items: Partner[]; total: number };

function PartnersInner() {
  const { get, setValues, setFilters } = useQueryState();
  const q = get("q");
  const status = get("status");
  const page = Number(get("page")) || 1;
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (q) params.set("q", q);
      if (status) params.set("status", status);
      if (page > 1) params.set("page", String(page));
      setData(await adminFetch<ListResponse>(`/partners?${params}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, [q, status, page]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <PageHeader
        title="Kitchen partners"
        description="Review onboarding and suspend partners when needed. Filters sync to the URL."
      />
      <AdminListChrome
        loading={loading && !data}
        error={error}
        empty={data && data.items.length === 0 ? "No partners found." : null}
        total={data?.total}
        page={page}
        onPage={(next) => setValues({ page: next > 1 ? String(next) : null })}
        toolbar={
          <>
            <input
              className="input"
              placeholder="Search name / email / phone"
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
              <option value="pending">Pending review (submitted + under review)</option>
              <option value="submitted">Submitted</option>
              <option value="under_review">Under review</option>
              <option value="approved">Approved</option>
              <option value="rejected">Rejected</option>
              <option value="suspended">Suspended</option>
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
                <th>Business</th>
                <th>Status</th>
                <th>Contact</th>
                <th>Menus / Orders</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((partner) => (
                <tr key={partner.id}>
                  <td>
                    <Link href={`/admin/partners/${partner.id}`}>
                      {partner.businessName}
                    </Link>
                  </td>
                  <td>
                    <Badge tone={partnerTone(partner.status)}>
                      {partner.status}
                    </Badge>
                  </td>
                  <td>
                    <div className="stack-sm">
                      <span>{partner.contactEmail}</span>
                      <span className="muted">{partner.contactPhone}</span>
                    </div>
                  </td>
                  <td>
                    {partner._count.menus} / {partner._count.orders}
                  </td>
                  <td>
                    <Link className="btn secondary" href={`/admin/partners/${partner.id}`}>
                      Review
                    </Link>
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

export default function PartnersPage() {
  return (
    <Suspense fallback={<div className="empty-state">Loading…</div>}>
      <PartnersInner />
    </Suspense>
  );
}
