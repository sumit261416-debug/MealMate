"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { adminFetch } from "@/lib/admin-api";
import { formatInrFromPaise } from "@/lib/format";
import { DishPhoto } from "@/components/DishPhoto";
import {
  Badge,
  humanize,
  KeyValue,
  EmptyState,
  ErrorBanner,
  PageHeader,
  partnerTone,
} from "@/components/ui";

type PartnerDetail = {
  id: string;
  businessName: string;
  status: string;
  rejectionReason: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  offersDelivery: boolean;
  offersPickup: boolean;
  isOpen: boolean;
  serviceRadiusMeters: number;
  nearbyCustomers: number | null;
  allowedStatuses: string[];
  user: { email: string | null; fullName: string | null; phone: string | null };
  serviceAreas: { serviceArea: { name: string; code: string } }[];
  menus: {
    id: string;
    title: string;
    isPublished: boolean;
    items: {
      id: string;
      name: string;
      pricePaise: number;
      isAvailable: boolean;
      imageUrl: string | null;
    }[];
  }[];
  documents: {
    id: string;
    docType: string;
    originalName: string | null;
    mimeType: string | null;
    createdAt: string;
  }[];
};

/** Buttons for the status changes the API allows (`allowedStatuses`). */
const STATUS_ACTION: Record<string, { label: string; className: string }> = {
  under_review: { label: "Mark under review", className: "btn secondary" },
  approved: { label: "Approve", className: "btn" },
  rejected: { label: "Reject", className: "btn danger" },
  suspended: { label: "Suspend", className: "btn danger" },
};

export default function PartnerDetailPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<PartnerDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [docBusy, setDocBusy] = useState<string | null>(null);
  const [statusBusy, setStatusBusy] = useState(false);
  const [resetCode, setResetCode] = useState<{ code: string; expiresInMinutes: number } | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  useEffect(() => {
    void adminFetch<PartnerDetail>(`/partners/${params.id}`)
      .then(setData)
      .catch((err: Error) => setError(err.message));
  }, [params.id]);

  async function setStatus(next: string) {
    let rejectionReason: string | undefined;
    if (next === "rejected") {
      rejectionReason = window.prompt("Rejection reason (shown to the partner)")?.trim();
      if (!rejectionReason) return;
    }
    setStatusBusy(true);
    setError(null);
    try {
      await adminFetch(`/partners/${params.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: next, rejectionReason }),
      });
      setData(await adminFetch<PartnerDetail>(`/partners/${params.id}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setStatusBusy(false);
    }
  }

  async function createResetCode() {
    if (
      !window.confirm(
        `Call ${data?.user.phone ?? "the registered number"} first and confirm it is the owner. Create a password reset OTP now?`,
      )
    ) {
      return;
    }
    setResetBusy(true);
    setError(null);
    try {
      setResetCode(
        await adminFetch<{ code: string; expiresInMinutes: number }>(
          `/partners/${params.id}/password-reset-code`,
          { method: "POST" },
        ),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create a reset OTP");
    } finally {
      setResetBusy(false);
    }
  }

  async function openSecureDocument(docId: string) {
    setDocBusy(docId);
    setError(null);
    try {
      const access = await adminFetch<{ viewPath: string }>(
        `/partners/${params.id}/documents/${docId}/access`,
        { method: "POST" },
      );
      window.open(`/api/admin${access.viewPath.replace("/v1/admin", "")}`, "_blank", "noopener,noreferrer");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open document");
    } finally {
      setDocBusy(null);
    }
  }

  return (
    <div>
      <PageHeader
        title={data?.businessName ?? "Partner"}
        description="Check the location, documents and menu before approving."
        actions={
          <>
            {data?.allowedStatuses.map((next) => (
              <button
                key={next}
                className={STATUS_ACTION[next].className}
                type="button"
                disabled={statusBusy}
                onClick={() => void setStatus(next)}
              >
                {next === "approved" && data.status === "suspended" ? "Reactivate" : STATUS_ACTION[next].label}
              </button>
            ))}
            <Link className="btn secondary" href="/admin/partners">
              Back to list
            </Link>
          </>
        }
      />
      {error ? <ErrorBanner message={error} /> : null}
      {!data && !error ? <EmptyState message="Loading…" /> : null}
      {data ? (
        <div className="detail-grid">
          <div className="panel">
            <div className="panel-head">
              <h2>Profile</h2>
              <Badge tone={partnerTone(data.status)}>{data.status}</Badge>
            </div>
            {data.status === "draft" ? (
              <p className="muted">The partner hasn&apos;t finished onboarding and submitted yet.</p>
            ) : null}
            <KeyValue
              rows={[
                ["Taking orders", data.status === "approved" ? (data.isOpen ? "Open now" : "Closed by the partner") : null],
                ["Owner", data.user.fullName ?? "—"],
                ["Email", data.contactEmail ?? data.user.email],
                ["Phone", data.contactPhone ?? data.user.phone],
                ["Areas", data.serviceAreas.map((row) => row.serviceArea.name).join(", ") || "—"],
                ["Rejection reason", data.rejectionReason],
              ]}
            />
            <div className="panel-section">
            <h3>App password</h3>
            <p className="muted">
              Login: {data.user.email ?? "—"} · Registered phone: {data.user.phone ?? "—"}
            </p>
            {resetCode ? (
              <p>
                Reset OTP: <strong style={{ letterSpacing: "0.1em" }}>{resetCode.code}</strong>
                <br />
                <span className="muted">
                  Read it to the owner on the call. It works once, for {resetCode.expiresInMinutes} minutes,
                  and is not shown again.
                </span>
              </p>
            ) : null}
            <button
              className="btn secondary"
              type="button"
              disabled={resetBusy}
              onClick={() => void createResetCode()}
            >
              {resetCode ? "Create another OTP" : "Create password reset OTP"}
            </button>
            </div>
          </div>
          <div className="panel">
            <h2>Kitchen location</h2>
            {data.latitude === null || data.longitude === null ? (
              <p className="muted">
                Not set yet. The partner sets it from the partner app; approval is blocked until then.
              </p>
            ) : null}
            <KeyValue
              rows={[
                ["Address", data.latitude === null ? null : (data.address ?? "—")],
                [
                  "Map",
                  data.latitude === null || data.longitude === null ? null : (
                    <a
                      key="map"
                      href={`https://www.google.com/maps?q=${data.latitude},${data.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {data.latitude.toFixed(5)}, {data.longitude.toFixed(5)} ↗
                    </a>
                  ),
                ],
                [
                  `Customers within ${data.serviceRadiusMeters} m`,
                  data.latitude === null ? null : <strong key="near">{data.nearbyCustomers}</strong>,
                ],
                [
                  "Offers",
                  [data.offersDelivery && "Kitchen delivery", data.offersPickup && "Self pickup"]
                    .filter(Boolean)
                    .join(" · ") || "—",
                ],
              ]}
            />
          </div>
          <div className="panel">
            <h2>Documents</h2>
            <p className="muted">
              Private storage only. Links expire in 5 minutes and are audited.
            </p>
            {data.documents.length === 0 ? (
              <p className="muted">No documents uploaded.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>File</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {data.documents.map((doc) => (
                    <tr key={doc.id}>
                      <td>{humanize(doc.docType)}</td>
                      <td>{doc.originalName ?? "document"}</td>
                      <td>
                        <button
                          className="btn secondary"
                          type="button"
                          disabled={docBusy === doc.id}
                          onClick={() => void openSecureDocument(doc.id)}
                        >
                          {docBusy === doc.id ? "Opening…" : "Secure view"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="panel detail-wide">
            <h2>Menus</h2>
            {data.menus.length === 0 ? <p className="muted">No menus yet.</p> : null}
            {data.menus.map((menu) => (
              <div key={menu.id} className="menu-block">
                <div className="panel-head">
                  <strong>{menu.title}</strong>
                  <Badge tone={menu.isPublished ? "ok" : "warn"}>
                    {menu.isPublished ? "Published" : "Not published"}
                  </Badge>
                </div>
                <table className="table dish-table">
                  <thead>
                    <tr>
                      <th>Photo</th>
                      <th>Item</th>
                      <th>Price</th>
                      <th>Available</th>
                    </tr>
                  </thead>
                  <tbody>
                    {menu.items.map((item) => (
                      <tr key={item.id}>
                        <td>
                          <DishPhoto
                            item={item}
                            onRemoved={() => adminFetch<PartnerDetail>(`/partners/${params.id}`).then(setData)}
                            onError={setError}
                          />
                        </td>
                        <td>{item.name}</td>
                        <td>{formatInrFromPaise(item.pricePaise)}</td>
                        <td>{item.isAvailable ? "Yes" : "No"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
