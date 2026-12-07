"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { Lock, UserCheck, ArrowRight, Sparkles, Building2, KeyRound } from "lucide-react";
import { Button, Card, StatusBadge } from "@/components/ui/primitives";

const DEMO_ACCOUNTS = [
  {
    label: "Platform Super Admin",
    venue: "RMS Operator Console",
    role: "SUPER_ADMIN",
    identifier: "admin@tableops.ai",
    tone: "terracotta" as const,
  },
  {
    label: "Aarav Mehta · Owner",
    venue: "Brew & Crumb Cafe (₹ INR)",
    role: "OWNER",
    identifier: "aarav@brewandcrumb.in",
    tone: "emerald" as const,
  },
  {
    label: "Meera Nair · Manager",
    venue: "Brew & Crumb Cafe (₹ INR)",
    role: "MANAGER",
    identifier: "meera@brewandcrumb.in",
    tone: "slate" as const,
  },
  {
    label: "Rohan Das · Waiter",
    venue: "Brew & Crumb Cafe (Mobile POS · EMP-BC-W1)",
    role: "WAITER",
    identifier: "waiter@brewandcrumb.in",
    tone: "terracotta" as const,
  },
  {
    label: "Priya Menon · Host",
    venue: "Brew & Crumb Cafe (Reception · EMP-BC-H1)",
    role: "HOST",
    identifier: "host@brewandcrumb.in",
    tone: "emerald" as const,
  },
  {
    label: "Chef Vikram · Kitchen",
    venue: "Brew & Crumb Cafe (KDS · EMP-BC-K1)",
    role: "KITCHEN_STAFF",
    identifier: "kitchen@brewandcrumb.in",
    tone: "amber" as const,
  },
  {
    label: "Chef Wei Lin · Owner",
    venue: "Bistro Rasa (SGD)",
    role: "OWNER",
    identifier: "wei@bistrorasa.sg",
    tone: "emerald" as const,
  },
];

export default function LoginPage() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("aarav@brewandcrumb.in");
  const [password, setPassword] = useState("demo1234");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [resetOpen, setResetOpen] = useState(false);
  const [resetId, setResetId] = useState("");
  const [resetToken, setResetToken] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [resetMessage, setResetMessage] = useState<string | null>(null);

  async function submitLogin(targetIdentifier: string, targetPassword: string) {
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: targetIdentifier, password: targetPassword }),
      });
      const json = (await res.json()) as {
        ok: boolean;
        error?: string;
        data?: { role: string; defaultWorkspace?: string };
      };
      if (!json.ok) {
        setError(json.error ?? "Login failed");
        return;
      }
      router.push(json.data?.defaultWorkspace ?? "/");
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  }

  async function requestReset() {
    setResetMessage(null);
    const res = await fetch("/api/auth/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "REQUEST_RESET", identifier: resetId }),
    });
    const json = (await res.json()) as { ok: boolean; message?: string; sandboxResetToken?: string };
    if (json.sandboxResetToken) {
      setResetToken(json.sandboxResetToken);
      setResetMessage(`Sandbox reset token ready: ${json.sandboxResetToken}`);
    } else {
      setResetMessage(json.message ?? "Recovery instructions issued.");
    }
  }

  async function confirmReset(e: React.FormEvent) {
    e.preventDefault();
    setResetMessage(null);
    const res = await fetch("/api/auth/reset-password", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "CONFIRM_RESET",
        identifier: resetId,
        token: resetToken,
        newPassword,
      }),
    });
    const json = (await res.json()) as { ok: boolean; error?: string; message?: string };
    if (json.ok) {
      setResetMessage(json.message ?? "Password updated. You can sign in now.");
      setIdentifier(resetId);
      setPassword(newPassword);
    } else {
      setResetMessage(json.error ?? "Reset failed");
    }
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-[#FAFAF9] px-4 py-10 dark:bg-[#111110]">
      <div className="w-full max-w-5xl space-y-6">
        <div className="text-center">
          <Image
            src="/branding/rms-logo.png"
            alt="RMS — Restaurant Management System"
            width={168}
            height={140}
            priority
            className="mx-auto mb-3 h-auto w-36 rounded-xl"
          />
          <h1 className="text-2xl font-semibold tracking-tight text-[#1C1917] dark:text-stone-100">
            Welcome to RMS
          </h1>
          <p className="mt-1 text-sm text-[#57534E] dark:text-stone-400">
            Restaurant Management System · One platform uniting Owners, Managers, Waiters, Kitchen Staff, Hosts &amp; Customers.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          <Card className="p-6">
            <h2 className="text-base font-semibold text-[#1C1917] dark:text-stone-100">
              Sign in with Email or Employee ID
            </h2>
            <p className="mt-1 text-xs text-[#57534E] dark:text-stone-400">
              All demo accounts use password <code className="font-mono">demo1234</code>. Waiter ID:{" "}
              <code className="font-mono">EMP-BC-W1</code>, Host ID: <code className="font-mono">EMP-BC-H1</code>.
            </p>

            {!resetOpen ? (
              <form
                className="mt-5 space-y-4"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitLogin(identifier, password);
                }}
              >
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#57534E]">
                    Work Email or Employee ID
                  </label>
                  <div className="relative">
                    <UserCheck className="absolute left-3 top-2.5 h-4 w-4 text-[#57534E]" />
                    <input
                      type="text"
                      required
                      placeholder="aarav@brewandcrumb.in or EMP-BC-W1"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      className="h-9 w-full rounded-lg border border-[#E7E5E4] bg-white pl-9 pr-3 text-sm outline-none focus:border-[#C2410C] dark:border-stone-700 dark:bg-stone-950"
                    />
                  </div>
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="block text-xs font-medium text-[#57534E]">Password</label>
                    <button
                      type="button"
                      onClick={() => {
                        setResetId(identifier);
                        setResetOpen(true);
                      }}
                      className="text-xs font-medium text-[#C2410C] hover:underline cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock className="absolute left-3 top-2.5 h-4 w-4 text-[#57534E]" />
                    <input
                      type="password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="h-9 w-full rounded-lg border border-[#E7E5E4] bg-white pl-9 pr-3 text-sm outline-none focus:border-[#C2410C] dark:border-stone-700 dark:bg-stone-950"
                    />
                  </div>
                </div>

                {error && (
                  <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                    {error}
                  </p>
                )}

                <Button type="submit" disabled={loading} className="w-full">
                  {loading ? "Signing in..." : "Sign In"}
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </form>
            ) : (
              <form className="mt-5 space-y-3" onSubmit={confirmReset}>
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[#1C1917]">
                    <KeyRound className="h-3.5 w-3.5 text-[#C2410C]" /> Account Recovery
                  </span>
                  <button
                    type="button"
                    onClick={() => setResetOpen(false)}
                    className="text-xs text-[#57534E] hover:underline cursor-pointer"
                  >
                    Back to Sign In
                  </button>
                </div>
                <input
                  type="text"
                  required
                  placeholder="Email or Employee ID"
                  value={resetId}
                  onChange={(e) => setResetId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
                />
                <Button type="button" variant="outline" size="sm" onClick={requestReset}>
                  Issue Recovery Token
                </Button>
                <input
                  type="text"
                  required
                  placeholder="Reset Token"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-xs"
                />
                <input
                  type="password"
                  required
                  minLength={6}
                  placeholder="New password (min 6 chars)"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
                />
                {resetMessage && (
                  <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 font-mono text-[11px] text-amber-900 break-all">
                    {resetMessage}
                  </p>
                )}
                <Button type="submit" className="w-full">
                  Reset Password
                </Button>
              </form>
            )}

            <div className="mt-5 flex items-center justify-between border-t border-[#E7E5E4] pt-4 text-xs text-[#57534E]">
              <span>Setting up a new restaurant?</span>
              <Link href="/onboarding" className="font-medium text-[#C2410C] hover:underline">
                Launch 5-Min Onboarding →
              </Link>
            </div>
          </Card>

          <Card className="p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#1C1917] dark:text-stone-100">
                1-Click Workspace Access
              </h2>
              <StatusBadge tone="amber">
                <Sparkles className="h-3 w-3" /> 6 Roles Live
              </StatusBadge>
            </div>
            <p className="mt-1 text-xs text-[#57534E] dark:text-stone-400">
              Jump directly into each dedicated workspace or verify tenant isolation.
            </p>

            <div className="mt-4 space-y-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.identifier}
                  type="button"
                  disabled={loading}
                  onClick={() => {
                    setIdentifier(acc.identifier);
                    setPassword("demo1234");
                    submitLogin(acc.identifier, "demo1234");
                  }}
                  className="flex w-full items-center justify-between rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] px-3.5 py-2 text-left transition-colors hover:border-[#C2410C] hover:bg-orange-50/40 dark:border-stone-800 dark:bg-stone-950 cursor-pointer"
                >
                  <div>
                    <p className="text-sm font-medium text-[#1C1917] dark:text-stone-100">
                      {acc.label}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1 text-xs text-[#57534E] dark:text-stone-400">
                      <Building2 className="h-3 w-3" />
                      {acc.venue}
                    </p>
                  </div>
                  <StatusBadge tone={acc.tone}>{acc.role}</StatusBadge>
                </button>
              ))}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
