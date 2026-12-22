"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { adminFetch } from "@/lib/admin-api";
import { formatDateTime, formatInrFromPaise } from "@/lib/format";
import {
  Badge,
  EmptyState,
  ErrorBanner,
  humanize,
  KeyValue,
  PageHeader,
  orderTone,
} from "@/components/ui";

type OrderDetail = {
  id: string;
  status: string;
  fulfillment: "delivery" | "pickup";
  distanceMeters: number | null;
  totalPaise: number;
  subtotalPaise: number;
  /** The kitchen offer's discount (older orders: 0). */
  discountPaise?: number;
  offerLabel?: string | null;
  deliveryFeePaise: number;
  platformFeePaise: number;
  taxPaise: number;
  createdAt: string;
  allowedTransitions: string[];
  customer: {
    fullName: string | null;
    email: string | null;
    phone: string | null;
  };
  partner: { businessName: string };
  mealSlot: { displayName: string } | null;
  serviceArea: { name: string } | null;
  items: {
    nameSnapshot: string;
    pricePaiseSnapshot: number;
    quantity: number;
  }[];
  statusHistory: {
    id: string;
    fromStatus: string | null;
    toStatus: string;
    note: string | null;
    createdAt: string;
  }[];
  payments: {
    id: string;
    status: string;
    amountPaise: number;
    provider: string;
    providerRef: string | null;
    refunds: {
      id: string;
      status: string;
      amountPaise: number;
      decisionNote: string | null;
    }[];
  }[];
  deliveryTask: {
    id: string;
    status: string;
    assigneeName: string | null;
  } | null;
};

/** Matches the API: a rider can only be sent while the order is still active. */
const RIDER_ORDER_STATUSES = [
  "placed",
  "accepted",
  "preparing",
  "ready",
  "out_for_delivery",
];

export default function OrderDetailPage() {
  const params = useParams<{ id: string }>();
  const [data, setData] = useState<OrderDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nextStatus, setNextStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    const order = await adminFetch<OrderDetail>(`/orders/${params.id}`);
    setData(order);
    setNextStatus(order.allowedTransitions[0] ?? "");
  }

  useEffect(() => {
    void load().catch((err: Error) => setError(err.message));
  }, [params.id]);

  async function overrideStatus() {
    if (!nextStatus || !data) return;
    // What the customer still has paid: matches what the API refunds on cancel.
    const paidPaise = data.payments
      .filter((payment) =>
        ["succeeded", "refund_pending", "partially_refunded"].includes(
          payment.status,
        ),
      )
      .reduce(
        (sum, payment) =>
          sum +
          Math.max(
            0,
            payment.amountPaise -
              payment.refunds
                .filter(
                  (refund) =>
                    refund.status === "approved" ||
                    refund.status === "processed",
                )
                .reduce((total, refund) => total + refund.amountPaise, 0),
          ),
        0,
      );
    const question =
      nextStatus === "cancelled"
        ? [
            "Cancel this order?",
            paidPaise > 0
              ? `The customer paid ${formatInrFromPaise(paidPaise)}; it will be refunded in full.`
              : null,
            "Optional reason (the customer and the kitchen see it):",
          ]
            .filter(Boolean)
            .join("\n\n")
        : `Move this order to "${nextStatus}"? Optional note:`;
    // Cancel aborts the change; an empty answer just means "no note".
    const note = window.prompt(question);
    if (note === null) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = await adminFetch<{
        refund: { amountPaise: number; status: string } | null;
      }>(`/orders/${params.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: nextStatus,
          note: note.trim() || undefined,
        }),
      });
      if (result.refund) {
        setNotice(
          result.refund.status === "processed"
            ? `Refunded ${formatInrFromPaise(result.refund.amountPaise)} to the customer.`
            : `Refund of ${formatInrFromPaise(result.refund.amountPaise)} is approved but the payment gateway didn't take it yet. Send it from the Refunds page.`,
        );
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusy(false);
    }
  }

  async function sendRider() {
    const assigneeName = window.prompt(
      "Rider / assignee name (leave blank to assign later)",
    );
    if (assigneeName === null) return;
    setBusy(true);
    setError(null);
    try {
      await adminFetch("/deliveries", {
        method: "POST",
        body: JSON.stringify({
          orderId: params.id,
          assigneeName: assigneeName.trim() || undefined,
        }),
      });
      await load();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not create the delivery",
      );
    } finally {
      setBusy(false);
    }
  }

  const canSendRider =
    data?.fulfillment === "delivery" &&
    !data.deliveryTask &&
    RIDER_ORDER_STATUSES.includes(data.status);

  return (
    <div>
      <PageHeader
        title="Order detail"
        description={data?.id}
        actions={
          <Link className="btn secondary" href="/admin/orders">
            Back to orders
          </Link>
        }
      />
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <p className="panel">{notice}</p> : null}
      {!data && !error ? <EmptyState message="Loading…" /> : null}
      {data ? (
        <div className="detail-grid">
          <div className="panel">
            <div className="panel-head">
              <h2>Summary</h2>
              <Badge tone={orderTone(data.status)}>{data.status}</Badge>
            </div>
            <KeyValue
              rows={[
                ["Customer", data.customer.fullName ?? data.customer.email],
                ["Kitchen", data.partner.businessName],
                [
                  "Fulfilment",
                  `${data.fulfillment === "delivery" ? "Kitchen delivery" : "Self pickup"}${
                    data.distanceMeters === null
                      ? ""
                      : ` · ${data.distanceMeters} m`
                  }`,
                ],
                ["Slot", data.mealSlot?.displayName ?? "—"],
                ["Area", data.serviceArea?.name ?? "—"],
                ["Created", formatDateTime(data.createdAt)],
                ["Subtotal", formatInrFromPaise(data.subtotalPaise)],
                ...(data.discountPaise
                  ? [
                      [
                        "Kitchen offer",
                        `− ${formatInrFromPaise(data.discountPaise)}${data.offerLabel ? ` (${data.offerLabel})` : ""}`,
                      ] as [string, string],
                    ]
                  : []),
                ["Delivery fee", formatInrFromPaise(data.deliveryFeePaise)],
                ["Platform fee", formatInrFromPaise(data.platformFeePaise)],
                ["Tax", formatInrFromPaise(data.taxPaise)],
                [
                  "Total",
                  <strong key="total">
                    {formatInrFromPaise(data.totalPaise)}
                  </strong>,
                ],
              ]}
            />
            <div className="panel-section">
              <h3>Admin status override</h3>
              {data.allowedTransitions.length === 0 ? (
                <p className="muted">No further transitions allowed.</p>
              ) : (
                <div className="toolbar" style={{ marginBottom: 0 }}>
                  <select
                    className="select"
                    value={nextStatus}
                    onChange={(e) => setNextStatus(e.target.value)}
                  >
                    {data.allowedTransitions.map((status) => (
                      <option key={status} value={status}>
                        {humanize(status)}
                      </option>
                    ))}
                  </select>
                  <button
                    className="btn"
                    type="button"
                    disabled={busy || !nextStatus}
                    onClick={() => void overrideStatus()}
                  >
                    {busy ? "Updating…" : "Apply status"}
                  </button>
                </div>
              )}
              {data.deliveryTask ? (
                <p className="muted" style={{ marginTop: "0.75rem" }}>
                  Delivery: {humanize(data.deliveryTask.status)}
                  {data.deliveryTask.assigneeName
                    ? ` · ${data.deliveryTask.assigneeName}`
                    : ""}{" "}
                  ·{" "}
                  <Link href={`/admin/deliveries?q=${data.id}`}>
                    Open delivery
                  </Link>
                </p>
              ) : null}
              {canSendRider ? (
                <div style={{ marginTop: "0.75rem" }}>
                  <p className="muted" style={{ margin: "0 0 0.5rem" }}>
                    The kitchen delivers this order itself. Send a MealMate
                    rider instead if needed.
                  </p>
                  <button
                    className="btn secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => void sendRider()}
                  >
                    Send a rider
                  </button>
                </div>
              ) : null}
            </div>
          </div>
          <div className="panel">
            <h2>Items</h2>
            <p
              className="muted"
              style={{ marginTop: "-0.5rem", marginBottom: "0.75rem" }}
            >
              Names and prices as they were when the order was placed.
            </p>
            <table className="table">
              <thead>
                <tr>
                  <th>Item</th>
                  <th>Qty</th>
                  <th>Price</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((item, index) => (
                  <tr key={`${item.nameSnapshot}-${index}`}>
                    <td>{item.nameSnapshot}</td>
                    <td>{item.quantity}</td>
                    <td>{formatInrFromPaise(item.pricePaiseSnapshot)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="panel detail-wide">
            <h2>Status history</h2>
            {data.statusHistory.length === 0 ? (
              <p className="muted">No status changes yet.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>From</th>
                    <th>To</th>
                    <th>Note</th>
                    <th>At</th>
                  </tr>
                </thead>
                <tbody>
                  {data.statusHistory.map((row) => (
                    <tr key={row.id}>
                      <td>
                        {row.fromStatus ? (
                          <Badge tone={orderTone(row.fromStatus)}>
                            {row.fromStatus}
                          </Badge>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        <Badge tone={orderTone(row.toStatus)}>
                          {row.toStatus}
                        </Badge>
                      </td>
                      <td>{row.note ?? "—"}</td>
                      <td>{formatDateTime(row.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          <div className="panel detail-wide">
            <h2>Payments</h2>
            {data.payments.length === 0 ? (
              <p className="muted">No payment records.</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>Status</th>
                    <th>Amount</th>
                    <th>Provider</th>
                    <th>Ref</th>
                    <th>Refunds</th>
                  </tr>
                </thead>
                <tbody>
                  {data.payments.map((payment) => (
                    <tr key={payment.id}>
                      <td>
                        <Badge>{payment.status}</Badge>
                      </td>
                      <td>{formatInrFromPaise(payment.amountPaise)}</td>
                      <td>{payment.provider}</td>
                      <td className="mono">{payment.providerRef ?? "—"}</td>
                      <td>
                        {payment.refunds.length === 0 ? (
                          "—"
                        ) : (
                          <div className="stack-sm">
                            {payment.refunds.map((refund) => (
                              <span key={refund.id}>
                                {formatInrFromPaise(refund.amountPaise)} ·{" "}
                                <Link href={`/admin/refunds?q=${data.id}`}>
                                  {refund.status === "approved"
                                    ? "approved, not sent"
                                    : refund.status}
                                </Link>
                              </span>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
