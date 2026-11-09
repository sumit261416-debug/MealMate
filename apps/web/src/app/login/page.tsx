"use client";

import { FormEvent, PointerEvent, Suspense, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ErrorBanner } from "@/components/ui";
import { MealMateLogo } from "@/components/MealMateLogo";

const SUCCESS_HOLD_MS = 750;

function LoginForm() {
  const router = useRouter();
  const search = useSearchParams();
  const heroRef = useRef<HTMLElement>(null);
  const [email, setEmail] = useState("admin@mealmate.local");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  // Write CSS vars directly so pointer moves don't re-render.
  function onHeroPointerMove(event: PointerEvent<HTMLElement>) {
    const hero = heroRef.current;
    if (!hero) return;
    const rect = hero.getBoundingClientRect();
    hero.style.setProperty("--mx", `${event.clientX - rect.left}px`);
    hero.style.setProperty("--my", `${event.clientY - rect.top}px`);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.error ?? "Login failed");
      }
      const next = search.get("next");
      // Same-origin paths only: "//host" and "/\host" would leave the site.
      const target = next && /^\/(?![/\\])/.test(next) ? next : "/admin";

      setSuccess(true);
      router.prefetch(target);
      if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        await new Promise((resolve) => setTimeout(resolve, SUCCESS_HOLD_MS));
      }
      router.replace(target);
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Login failed");
      setShaking(true);
      window.setTimeout(() => setShaking(false), 500);
    } finally {
      setLoading(false);
    }
  }

  const cardClassName = [
    "login-card",
    shaking ? "anim-shake" : "",
    error && !loading ? "has-error" : "",
    success ? "is-success" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const submitClassName = [
    "btn",
    "login-submit",
    loading && !success ? "loading" : "",
    success ? "is-success" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={success ? "login-page is-leaving" : "login-page"}>
      <section
        ref={heroRef}
        className="login-hero"
        aria-label="MealMate"
        onPointerMove={onHeroPointerMove}
      >
        <div className="login-hero-bg" aria-hidden />
        <div className="login-orbs" aria-hidden>
          <span />
          <span />
          <span />
        </div>
        <div className="login-spotlight" aria-hidden />
        <div className="login-hero-content">
          <div style={{ display: "flex", alignItems: "center", gap: "1rem", marginBottom: "0.85rem" }}>
            <span className="login-logo-pop">
              <MealMateLogo size={52} className="brand-logo" />
            </span>
            <div>
              <p className="brand" style={{ margin: 0, lineHeight: 1.1 }}>
                Meal<span style={{ color: "#34d399" }}>Mate</span>
              </p>
              <p className="login-hero-tag" style={{ margin: 0 }}>Delhi NCR · daily tiffin marketplace</p>
            </div>
          </div>
          <p className="login-hero-copy">
            MealMate connects verified home kitchens with bachelors, PG
            residents, and working professionals who want reliable everyday
            meals — not last-minute food chaos.
          </p>
          <p className="login-hero-copy secondary">
            Operations console for the MealMate team — kitchen approvals, service
            areas, orders, refunds, and customer support in one place.
          </p>
          <ul className="login-hero-points">
            <li>
              <strong>Kitchen onboarding & approvals</strong>
              <span>
                Review partner documents, approve kitchens, and control which menus
                go live.
              </span>
            </li>
            <li>
              <strong>Orders & deliveries</strong>
              <span>
                Track every order across breakfast, lunch, and dinner slots and
                assign riders.
              </span>
            </li>
            <li>
              <strong>Refunds, payments & audit trail</strong>
              <span>
                Decide refunds, reconcile payments, and keep every action on record.
              </span>
            </li>
          </ul>
        </div>
      </section>

      <section className="login-panel">
        <form className={cardClassName} onSubmit={onSubmit}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.75rem", marginBottom: "1rem" }}>
            <MealMateLogo size={42} className="brand-logo" />
            <div>
              <p className="login-eyebrow" style={{ margin: 0 }}>MealMate Admin</p>
              <p style={{ margin: 0, fontSize: "0.82rem", color: "var(--color-text-muted)" }}>Operations console</p>
            </div>
          </div>
          <h1 style={{ marginTop: "0.25rem" }}>Welcome back</h1>
          <p className="muted login-desc">Sign in with your MealMate admin account.</p>
          {error ? <ErrorBanner message={error} shake /> : null}

          <div className="field" style={{ marginTop: "1rem" }}>
            <label htmlFor="email">Work email</label>
            <input
              id="email"
              className="input"
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input
              id="password"
              className="input"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <button
            className={submitClassName}
            type="submit"
            disabled={loading || success}
            aria-live="polite"
          >
            {success ? (
              <span className="login-submit-label">
                <svg
                  className="login-check"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  aria-hidden
                >
                  <path
                    d="M5 12.5l4.2 4.2L19 7"
                    pathLength={1}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.6"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
                Welcome back — opening workspace
              </span>
            ) : loading ? (
              "Signing in…"
            ) : (
              "Sign in to workspace"
            )}
          </button>
          <p className="login-footnote">
            Sessions expire automatically. Keep your credentials secure.
          </p>
        </form>
      </section>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="login-page">
          <section className="login-hero">
            <div className="login-hero-bg" />
          </section>
          <section className="login-panel">
            <div className="login-card anim-fade">Loading…</div>
          </section>
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
