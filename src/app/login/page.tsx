import { CalendarPlus, KeyRound, ShieldCheck, TriangleAlert } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Logo } from "@/components/app-nav";
import { loginErrorMessage } from "@/lib/auth/login-errors";
import { getSessionUser } from "@/lib/auth/session";
import { env, ftConfigured } from "@/lib/env";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  if (await getSessionUser()) redirect("/");
  const { error } = await searchParams;
  const message = loginErrorMessage(error);

  return (
    <main className="grid min-h-dvh lg:grid-cols-2">
      {/* Story side */}
      <section className="relative hidden overflow-hidden border-r border-line bg-surface/40 p-12 lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -top-40 -left-40 size-[520px] rounded-full bg-brand/10 blur-3xl" />
        <div className="relative flex items-center gap-3 text-lg font-semibold">
          <Logo />
          <span>
            room<span className="text-brand">·</span>reserve
          </span>
        </div>
        <div className="relative">
          <h1 className="max-w-md text-4xl font-semibold leading-tight tracking-tight">
            The meeting room,
            <br />
            <span className="text-brand">one click</span> away.
          </h1>
          <ul className="mt-10 space-y-5 text-muted">
            <Feature icon={<CalendarPlus className="size-5" />} title="Book a slot">
              See free times and reserve in seconds — from the calendar or the terminal.
            </Feature>
            <Feature icon={<KeyRound className="size-5" />} title="Know who has the key">
              The Bocal locks the key to your login. Everyone sees when it comes back.
            </Feature>
            <Feature icon={<ShieldCheck className="size-5" />} title="Only for 1337 Benguerir">
              Sign in with your 42 intra account. Fair limits for everyone.
            </Feature>
          </ul>
        </div>
        <pre className="relative font-mono text-xs text-faint" aria-hidden>
          {`$ book tomorrow 14:00 45m\n✓ Booked #42 — Tomorrow 14:00–14:45`}
        </pre>
      </section>

      {/* Sign-in side */}
      <section className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm animate-slide-up">
          <div className="mb-10 flex items-center gap-3 text-lg font-semibold lg:hidden">
            <Logo />
            <span>
              room<span className="text-brand">·</span>reserve
            </span>
          </div>
          <h2 className="text-2xl font-semibold tracking-tight">Sign in</h2>
          <p className="mt-2 text-muted">Use your 42 intra account. Only students and staff of 1337 Benguerir can sign in.</p>

          {message && (
            <p role="alert" className="mt-6 flex gap-2.5 rounded-xl border border-overdue/30 bg-overdue/10 px-4 py-3 text-sm text-overdue">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" />
              {message}
            </p>
          )}

          <a
            href="/api/auth/42"
            className="mt-8 flex h-12 w-full items-center justify-center gap-3 rounded-xl bg-fg font-semibold text-bg transition hover:bg-white active:scale-[0.99]"
          >
            <FortyTwoMark />
            Sign in with 42
          </a>
          {!ftConfigured() && <p className="mt-3 text-center text-xs text-faint">42 sign-in needs FT_CLIENT_ID and FT_CLIENT_SECRET in .env.</p>}

          {env.devAuth && (
            <form action="/api/auth/dev" method="post" className="mt-10 rounded-2xl border border-dashed border-reserved/40 bg-reserved/5 p-4">
              <p className="text-sm font-medium text-reserved">Development sign-in</p>
              <p className="mt-1 text-xs text-muted">Only shown when DEV_AUTH=true. Never available in production.</p>
              <div className="mt-3 flex gap-2">
                <input
                  name="login"
                  required
                  placeholder="login"
                  pattern="[a-zA-Z0-9\-]{2,20}"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-surface-2 px-3 font-mono text-sm outline-none focus:border-brand"
                />
                <select name="role" className="h-10 rounded-lg border border-line bg-surface-2 px-2 text-sm outline-none focus:border-brand">
                  <option value="STUDENT">student</option>
                  <option value="STAFF">staff</option>
                  <option value="ADMIN">admin</option>
                </select>
              </div>
              <button type="submit" className="mt-3 h-10 w-full rounded-lg border border-line bg-surface-2 text-sm font-medium transition hover:border-reserved/50">
                Continue
              </button>
            </form>
          )}
        </div>
      </section>
    </main>
  );
}

function Feature({ icon, title, children }: { icon: React.ReactNode; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-4">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-line bg-surface-2 text-brand">{icon}</span>
      <span>
        <span className="block font-medium text-fg">{title}</span>
        <span className="text-sm">{children}</span>
      </span>
    </li>
  );
}

function FortyTwoMark() {
  return (
    <svg viewBox="0 0 57 40" className="h-4" fill="currentColor" aria-hidden>
      <path d="M31.6 0H21.1L0 21.1v8.5h21.1V40h10.5V21.1H10.5L31.6 0z" />
      <path d="M35.2 10.5L45.7 0H35.2v10.5zM56.3 10.5V0H45.7v10.5L35.2 21.1v10.5h10.5V21.1l10.6-10.6zM56.3 21.1L45.7 31.6h10.6V21.1z" />
    </svg>
  );
}
