"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import { ArrowLeft, ArrowRight, CheckCircle2, Building2 } from "lucide-react";
import { Button, Card, StatusBadge } from "@/components/ui/primitives";

const STEPS = [
  "Venue Profile",
  "Floor Plan",
  "Menu & Supplier",
  "Channels & AI",
  "Launch Account",
];

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [form, setForm] = useState({
    venueName: "Copper Kettle Bistro",
    venueType: "BISTRO" as "CAFE" | "BISTRO" | "RESTAURANT",
    currency: "USD",
    currencySymbol: "$",
    timezone: "Asia/Singapore",
    address: "24Club Street, Singapore 069412",
    mapsUrl: "https://maps.google.com/?q=Club+Street+Singapore",
    googleReviewUrl: "https://g.page/r/copper-kettle/review",
    tableCount: 8,
    sampleItemName: "Truffle Brioche Burger",
    sampleItemPrice: 22,
    supplierName: "FreshHarvest Produce",
    supplierPhone: "+65 6555 8899",
    enabledChannels: ["GRABFOOD", "DIRECT_WEB"],
    whatsappMode: "SANDBOX" as "SANDBOX" | "CLOUD_API",
    ownerName: "Liam Tan",
    ownerEmail: "owner@copperkettle.sg",
    ownerPassword: "password123",
  });

  function toggleChannel(ch: string) {
    setForm((prev) => ({
      ...prev,
      enabledChannels: prev.enabledChannels.includes(ch)
        ? prev.enabledChannels.filter((c) => c !== ch)
        : [...prev.enabledChannels, ch],
    }));
  }

  async function submitOnboarding(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/onboarding", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...form,
          tableCount: Number(form.tableCount),
          sampleItemPrice: Number(form.sampleItemPrice),
        }),
      });
      const json = (await res.json()) as { ok: boolean; error?: string };
      if (!json.ok) {
        setError(json.error ?? "Onboarding failed");
        return;
      }
      router.push("/");
      router.refresh();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#FAFAF9] px-4 py-10 dark:bg-[#111110]">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-center justify-between">
          <Link
            href="/login"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#57534E] hover:text-[#1C1917]"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
          </Link>
          <StatusBadge tone="terracotta">RMS · 5-Min Venue Onboarding</StatusBadge>
        </div>

        <div className="flex items-center gap-3">
          <Image
            src="/branding/rms-icon.png"
            alt="RMS"
            width={44}
            height={44}
            className="h-11 w-11 shrink-0 rounded-xl border border-[#E7E5E4]"
          />
          <div>
            <h1 className="text-2xl font-semibold text-[#1C1917] dark:text-stone-100">
              Launch your RMS Workspace
            </h1>
            <p className="mt-0.5 text-sm text-[#57534E]">
              Configure your floor plan, BOM supplier, channels, and WhatsApp AI in 5 quick steps.
            </p>
          </div>
        </div>

        {/* Stepper */}
        <div className="grid grid-cols-5 gap-2">
          {STEPS.map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => setStep(idx)}
              className={`rounded-lg border px-2 py-2 text-center text-[11px] font-medium cursor-pointer ${
                idx === step
                  ? "border-[#C2410C] bg-orange-50 text-[#C2410C]"
                  : idx < step
                    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                    : "border-[#E7E5E4] bg-white text-[#57534E]"
              }`}
            >
              {idx + 1}. {label}
            </button>
          ))}
        </div>

        <Card className="p-6">
          <form onSubmit={submitOnboarding} className="space-y-4">
            {step === 0 && (
              <div className="space-y-3">
                <h2 className="text-sm font-semibold flex items-center gap-2">
                  <Building2 className="h-4 w-4 text-[#C2410C]" /> Venue Profile & Location
                </h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs text-[#57534E]">Restaurant / Cafe Name</label>
                    <input
                      required
                      value={form.venueName}
                      onChange={(e) => setForm({ ...form, venueName: e.target.value })}
                      className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-[#57534E]">Venue Type</label>
                    <select
                      value={form.venueType}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          venueType: e.target.value as "CAFE" | "BISTRO" | "RESTAURANT",
                        })
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-2 text-sm"
                    >
                      <option value="CAFE">Independent Cafe</option>
                      <option value="BISTRO">Bistro</option>
                      <option value="RESTAURANT">Full-Service Restaurant</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-[#57534E]">Currency</label>
                    <select
                      value={form.currency}
                      onChange={(e) => {
                        const val = e.target.value;
                        const sym = val === "INR" ? "₹" : val === "MYR" ? "RM" : "$";
                        setForm({ ...form, currency: val, currencySymbol: sym });
                      }}
                      className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-2 text-sm"
                    >
                      <option value="USD">USD ($)</option>
                      <option value="INR">INR (₹)</option>
                      <option value="SGD">SGD ($)</option>
                      <option value="MYR">MYR (RM)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-[#57534E]">Timezone</label>
                    <input
                      value={form.timezone}
                      onChange={(e) => setForm({ ...form, timezone: e.target.value })}
                      className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs text-[#57534E]">Street Address</label>
                  <input
                    required
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs text-[#57534E]">Google Maps Link</label>
                    <input
                      required
                      value={form.mapsUrl}
                      onChange={(e) => setForm({ ...form, mapsUrl: e.target.value })}
                      className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-xs"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-[#57534E]">Google Review Link</label>
                    <input
                      required
                      value={form.googleReviewUrl}
                      onChange={(e) => setForm({ ...form, googleReviewUrl: e.target.value })}
                      className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-xs"
                    />
                  </div>
                </div>
              </div>
            )}

            {step === 1 && (
              <div className="space-y-3">
                <h2 className="text-sm font-semibold">Initial Floor Plan Setup</h2>
                <p className="text-xs text-[#57534E]">
                  We will auto-generate tables across Window, Indoor, and Patio zones.
                </p>
                <div>
                  <label className="text-xs text-[#57534E]">Number of Tables (T1–T{form.tableCount})</label>
                  <input
                    type="number"
                    min={2}
                    max={24}
                    value={form.tableCount}
                    onChange={(e) => setForm({ ...form, tableCount: Number(e.target.value) })}
                    className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-sm"
                  />
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="space-y-3">
                <h2 className="text-sm font-semibold">Starter Menu Item & Assigned Supplier</h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs text-[#57534E]">Signature Dish / Drink</label>
                    <input
                      required
                      value={form.sampleItemName}
                      onChange={(e) => setForm({ ...form, sampleItemName: e.target.value })}
                      className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-[#57534E]">Price ({form.currencySymbol})</label>
                    <input
                      type="number"
                      min={1}
                      value={form.sampleItemPrice}
                      onChange={(e) =>
                        setForm({ ...form, sampleItemPrice: Number(e.target.value) })
                      }
                      className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-[#57534E]">Primary Supplier Name</label>
                    <input
                      required
                      value={form.supplierName}
                      onChange={(e) => setForm({ ...form, supplierName: e.target.value })}
                      className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="text-xs text-[#57534E]">Supplier WhatsApp</label>
                    <input
                      required
                      value={form.supplierPhone}
                      onChange={(e) => setForm({ ...form, supplierPhone: e.target.value })}
                      className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
                    />
                  </div>
                </div>
              </div>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <h2 className="text-sm font-semibold">Delivery Channels & WhatsApp Mode</h2>
                <div className="flex flex-wrap gap-2">
                  {["SWIGGY", "ZOMATO", "GRABFOOD", "FOODPANDA", "UBEREATS", "DIRECT_WEB"].map(
                    (ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => toggleChannel(ch)}
                        className={`rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer ${
                          form.enabledChannels.includes(ch)
                            ? "border-[#C2410C] bg-orange-50 text-[#C2410C]"
                            : "border-[#E7E5E4] text-[#57534E]"
                        }`}
                      >
                        {ch}
                      </button>
                    ),
                  )}
                </div>
                <div>
                  <label className="text-xs text-[#57534E]">WhatsApp Adapter</label>
                  <select
                    value={form.whatsappMode}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        whatsappMode: e.target.value as "SANDBOX" | "CLOUD_API",
                      })
                    }
                    className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-2 text-sm"
                  >
                    <option value="SANDBOX">Interactive Sandbox Mode (Instant Demo)</option>
                    <option value="CLOUD_API">Meta WhatsApp Cloud API</option>
                  </select>
                </div>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-3">
                <h2 className="text-sm font-semibold">Create Owner Credentials</h2>
                <input
                  required
                  placeholder="Owner Full Name"
                  value={form.ownerName}
                  onChange={(e) => setForm({ ...form, ownerName: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
                />
                <input
                  required
                  type="email"
                  placeholder="Work Email"
                  value={form.ownerEmail}
                  onChange={(e) => setForm({ ...form, ownerEmail: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
                />
                <input
                  required
                  type="password"
                  placeholder="Password (min 6 chars)"
                  value={form.ownerPassword}
                  onChange={(e) => setForm({ ...form, ownerPassword: e.target.value })}
                  className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm"
                />
              </div>
            )}

            {error && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {error}
              </p>
            )}

            <div className="flex items-center justify-between border-t border-[#E7E5E4] pt-4">
              <Button
                type="button"
                variant="outline"
                disabled={step === 0}
                onClick={() => setStep((s) => Math.max(0, s - 1))}
              >
                Previous
              </Button>
              {step < STEPS.length - 1 ? (
                <Button type="button" onClick={() => setStep((s) => s + 1)}>
                  Next Step <ArrowRight className="h-4 w-4" />
                </Button>
              ) : (
                <Button type="submit" variant="emerald" disabled={submitting}>
                  <CheckCircle2 className="h-4 w-4" />
                  {submitting ? "Creating Venue..." : "Launch Venue Workspace"}
                </Button>
              )}
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
}
