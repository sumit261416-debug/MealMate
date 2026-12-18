"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { adminFetch } from "@/lib/admin-api";
import { ADMIN_SECTIONS, type AdminPermission } from "@/lib/admin-access";
import { formatDateTime } from "@/lib/format";
import { Badge, EmptyState, ErrorBanner, PageHeader } from "@/components/ui";

type Employee = {
  id: string;
  email: string | null;
  fullName: string | null;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
  permissions: AdminPermission[];
  lastSignInAt: string | null;
};

type Draft = {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  permissions: AdminPermission[];
};

const EMPTY: Draft = { fullName: "", email: "", phone: "", password: "", permissions: [] };
const MIN_PASSWORD = 10;

/** 14 characters without look-alikes (0/O, 1/l/I), easy to read out. */
function generatePassword(): string {
  const chars = "abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.getRandomValues(new Uint32Array(14));
  return Array.from(bytes, (n) => chars[n % chars.length]).join("");
}

const labelOf = (permission: AdminPermission) =>
  ADMIN_SECTIONS.find((section) => section.permission === permission)?.label ?? permission;

function SectionPicker({
  value,
  onChange,
}: {
  value: AdminPermission[];
  onChange: (next: AdminPermission[]) => void;
}) {
  const all = ADMIN_SECTIONS.map((section) => section.permission);
  return (
    <fieldset className="section-fieldset">
      <legend>
        Sections they can use <span className="muted">({value.length} of {all.length})</span>
      </legend>
      <div className="row-actions" style={{ marginBottom: "0.6rem" }}>
        <button className="btn secondary btn-sm" type="button" onClick={() => onChange(all)}>
          Select all
        </button>
        <button className="btn secondary btn-sm" type="button" onClick={() => onChange([])}>
          Clear
        </button>
      </div>
      <div className="section-picker">
        {ADMIN_SECTIONS.map((section) => {
          const on = value.includes(section.permission);
          return (
            <label key={section.permission} className={on ? "section-option is-on" : "section-option"}>
              <input
                type="checkbox"
                checked={on}
                onChange={() =>
                  onChange(on ? value.filter((p) => p !== section.permission) : [...value, section.permission])
                }
              />
              <span>
                <strong>{section.label}</strong>
                <span>{section.hint}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export default function EmployeesPage() {
  const [employees, setEmployees] = useState<Employee[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [created, setCreated] = useState<{ email: string; password: string } | null>(null);

  const [editing, setEditing] = useState<Employee | null>(null);
  const [edit, setEdit] = useState<Draft>(EMPTY);
  const [newPassword, setNewPassword] = useState("");

  const load = useCallback(async () => {
    setEmployees(await adminFetch<Employee[]>("/employees"));
  }, []);

  useEffect(() => {
    void load().catch((err: Error) => setError(err.message));
  }, [load]);

  async function run(action: () => Promise<void>, fallback: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : fallback);
    } finally {
      setBusy(false);
    }
  }

  function startEdit(employee: Employee) {
    setAdding(false);
    setCreated(null);
    setEditing(employee);
    setNewPassword("");
    setEdit({
      fullName: employee.fullName ?? "",
      email: employee.email ?? "",
      phone: employee.phone ?? "",
      password: "",
      permissions: employee.permissions,
    });
  }

  async function addEmployee(event: FormEvent) {
    event.preventDefault();
    if (draft.permissions.length === 0 && !window.confirm("No sections are ticked, so they won't see anything yet. Add anyway?")) {
      return;
    }
    await run(async () => {
      const employee = await adminFetch<Employee>("/employees", {
        method: "POST",
        body: JSON.stringify({
          fullName: draft.fullName,
          email: draft.email,
          ...(draft.phone.trim() ? { phone: draft.phone.trim() } : {}),
          password: draft.password,
          permissions: draft.permissions,
        }),
      });
      setCreated({ email: employee.email ?? draft.email, password: draft.password });
      setDraft(EMPTY);
      setAdding(false);
      await load();
    }, "Could not add the employee");
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    await run(async () => {
      await adminFetch<Employee>(`/employees/${editing.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          fullName: edit.fullName,
          email: edit.email,
          phone: edit.phone.trim() || null,
          permissions: edit.permissions,
        }),
      });
      setNotice(`Saved. ${edit.fullName} gets the new access on their next click.`);
      setEditing(null);
      await load();
    }, "Could not save the changes");
  }

  async function setPassword(event: FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const employee = editing;
    const password = newPassword;
    await run(async () => {
      await adminFetch(`/employees/${employee.id}/password`, {
        method: "POST",
        body: JSON.stringify({ password }),
      });
      setCreated({ email: employee.email ?? "", password });
      setNewPassword("");
      setEditing(null);
    }, "Could not set the password");
  }

  async function setActive(employee: Employee, isActive: boolean) {
    const name = employee.fullName ?? employee.email ?? "this employee";
    const question = isActive
      ? `Let ${name} sign in again, with the same sections as before?`
      : `Deactivate ${name}? They are signed out right away and can't sign in until you activate them again.`;
    if (!window.confirm(question)) return;
    await run(async () => {
      await adminFetch(`/employees/${employee.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive }),
      });
      setNotice(isActive ? `${name} can sign in again.` : `${name} is deactivated and signed out.`);
      if (editing?.id === employee.id) setEditing(null);
      await load();
    }, "Could not change the status");
  }

  return (
    <div>
      <PageHeader
        title="Employees"
        description="Give staff their own sign-in with only the sections they need. Every change they make shows in the audit log under their name."
        actions={
          <button
            className="btn"
            type="button"
            style={{ whiteSpace: "nowrap" }}
            onClick={() => {
              setAdding((open) => !open);
              setEditing(null);
              setCreated(null);
            }}
          >
            {adding ? "Close" : "Add employee"}
          </button>
        }
      />
      {error ? <ErrorBanner message={error} /> : null}
      {notice ? <div className="empty-state" style={{ marginBottom: "1rem" }}>{notice}</div> : null}

      {created ? (
        <div className="panel" style={{ marginBottom: "1rem" }}>
          <p style={{ margin: 0 }}>
            Sign-in for <strong>{created.email}</strong>: password{" "}
            <strong style={{ letterSpacing: "0.05em" }}>{created.password}</strong>
            <br />
            <span className="muted">
              Give it to them in person. It isn&apos;t shown again; you can set a new one under Edit.
            </span>
          </p>
          <button className="btn secondary btn-sm" type="button" style={{ marginTop: "0.75rem" }} onClick={() => setCreated(null)}>
            Done
          </button>
        </div>
      ) : null}

      {adding ? (
        <form className="panel anim-rise" style={{ marginBottom: "1rem" }} onSubmit={(e) => void addEmployee(e)}>
          <h2 style={{ marginTop: 0 }}>New employee</h2>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="new-name">Full name</label>
              <input
                id="new-name"
                className="input"
                value={draft.fullName}
                onChange={(e) => setDraft({ ...draft, fullName: e.target.value })}
                minLength={2}
                maxLength={100}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="new-email">Email (they sign in with it)</label>
              <input
                id="new-email"
                className="input"
                type="email"
                value={draft.email}
                onChange={(e) => setDraft({ ...draft, email: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="new-phone">Phone (optional)</label>
              <input
                id="new-phone"
                className="input"
                type="tel"
                value={draft.phone}
                onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
                placeholder="+919876543210"
              />
            </div>
            <div className="field">
              <label htmlFor="new-password">Password (at least {MIN_PASSWORD} characters)</label>
              <div className="input-with-action">
                <input
                  id="new-password"
                  className="input"
                  type="text"
                  autoComplete="new-password"
                  value={draft.password}
                  onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                  minLength={MIN_PASSWORD}
                  maxLength={200}
                  required
                />
                <button
                  className="btn secondary"
                  type="button"
                  onClick={() => setDraft({ ...draft, password: generatePassword() })}
                >
                  Generate
                </button>
              </div>
            </div>
          </div>
          <SectionPicker value={draft.permissions} onChange={(permissions) => setDraft({ ...draft, permissions })} />
          <button className={busy ? "btn loading" : "btn"} type="submit" disabled={busy}>
            Add employee
          </button>
        </form>
      ) : null}

      {editing ? (
        <div className="panel anim-rise" style={{ marginBottom: "1rem" }}>
          <h2 style={{ marginTop: 0 }}>Edit {editing.fullName ?? editing.email}</h2>
          <form onSubmit={(e) => void saveEdit(e)}>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="edit-name">Full name</label>
                <input
                  id="edit-name"
                  className="input"
                  value={edit.fullName}
                  onChange={(e) => setEdit({ ...edit, fullName: e.target.value })}
                  minLength={2}
                  maxLength={100}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="edit-email">Email</label>
                <input
                  id="edit-email"
                  className="input"
                  type="email"
                  value={edit.email}
                  onChange={(e) => setEdit({ ...edit, email: e.target.value })}
                  required
                />
              </div>
              <div className="field">
                <label htmlFor="edit-phone">Phone (optional)</label>
                <input
                  id="edit-phone"
                  className="input"
                  type="tel"
                  value={edit.phone}
                  onChange={(e) => setEdit({ ...edit, phone: e.target.value })}
                />
              </div>
            </div>
            <SectionPicker value={edit.permissions} onChange={(permissions) => setEdit({ ...edit, permissions })} />
            <div className="row-actions">
              <button className={busy ? "btn loading" : "btn"} type="submit" disabled={busy}>
                Save changes
              </button>
              <button className="btn secondary" type="button" onClick={() => setEditing(null)}>
                Cancel
              </button>
            </div>
          </form>

          <form className="edit-password" onSubmit={(e) => void setPassword(e)}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label htmlFor="edit-password">New password (signs them out everywhere)</label>
              <div className="input-with-action">
                <input
                  id="edit-password"
                  className="input"
                  type="text"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  minLength={MIN_PASSWORD}
                  maxLength={200}
                  required
                />
                <button className="btn secondary" type="button" onClick={() => setNewPassword(generatePassword())}>
                  Generate
                </button>
                <button className="btn secondary" type="submit" disabled={busy}>
                  Set password
                </button>
              </div>
            </div>
          </form>
        </div>
      ) : null}

      {!employees ? (
        <EmptyState message={error ? "Could not load employees." : "Loading employees…"} />
      ) : employees.length === 0 ? (
        <EmptyState message="No employees yet. Add one to give someone access to only the sections they work on." />
      ) : (
        <div className="panel anim-rise">
          <table className="table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Sections</th>
                <th>Status</th>
                <th>Last sign-in</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {employees.map((employee) => (
                <tr key={employee.id}>
                  <td>
                    <div className="stack-sm">
                      <strong>{employee.fullName ?? "—"}</strong>
                      <span>{employee.email}</span>
                      {employee.phone ? <span className="muted">{employee.phone}</span> : null}
                    </div>
                  </td>
                  <td>
                    {employee.permissions.length === 0 ? (
                      <span className="muted">None yet</span>
                    ) : employee.permissions.length === ADMIN_SECTIONS.length ? (
                      <Badge tone="info">All sections</Badge>
                    ) : (
                      <div className="badge-list">
                        {employee.permissions.map((permission) => (
                          <Badge key={permission}>{labelOf(permission)}</Badge>
                        ))}
                      </div>
                    )}
                  </td>
                  <td>
                    {employee.isActive ? <Badge tone="ok">Active</Badge> : <Badge tone="danger">Deactivated</Badge>}
                  </td>
                  <td>{employee.lastSignInAt ? formatDateTime(employee.lastSignInAt) : <span className="muted">Never</span>}</td>
                  <td>
                    <div className="row-actions">
                      <button className="btn secondary btn-sm" type="button" onClick={() => startEdit(employee)}>
                        Edit
                      </button>
                      <button
                        className={employee.isActive ? "btn secondary btn-sm danger-text" : "btn secondary btn-sm"}
                        type="button"
                        disabled={busy}
                        onClick={() => void setActive(employee, !employee.isActive)}
                      >
                        {employee.isActive ? "Deactivate" : "Activate"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
