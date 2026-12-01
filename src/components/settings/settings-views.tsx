"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, Save, Copy, CheckCircle2 } from "lucide-react";
import { Button, Card, StatusBadge } from "@/components/ui/primitives";
import { formatCurrency } from "@/lib/format";

export function MenuBomSettingsClient({
  menuItems,
  ingredients,
  currencySymbol,
}: {
  menuItems: Array<{
    id: string;
    name: string;
    category: string;
    price: number;
    bom: Array<{ id: string; ingredientId: string; ingredientName: string; quantityPerUnit: number; unit: string }>;
  }>;
  ingredients: Array<{ id: string; name: string; unit: string }>;
  currencySymbol: string;
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Mains");
  const [price, setPrice] = useState(18);
  const [bomMenuId, setBomMenuId] = useState(menuItems[0]?.id ?? "");
  const [bomIngId, setBomIngId] = useState(ingredients[0]?.id ?? "");
  const [bomQty, setBomQty] = useState(0.2);
  const [busy, setBusy] = useState(false);

  async function postInv(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      await fetch("/api/inventory", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Menu & Recipe Bill of Materials (BOM)</h1>
        <p className="text-sm text-[#57534E]">
          Map exact ingredient quantities consumed per menu item sold for real-time inventory deduction.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-7 space-y-4">
          <h2 className="text-sm font-semibold">Active Menu Items & Linked Recipes</h2>
          <div className="divide-y divide-[#E7E5E4] dark:divide-stone-800">
            {menuItems.map((m) => (
              <div key={m.id} className="py-3 space-y-2">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-sm font-semibold">{m.name}</span>
                    <span className="ml-2 text-xs text-[#57534E]">({m.category})</span>
                  </div>
                  <span className="font-mono text-sm font-semibold">
                    {formatCurrency(m.price, currencySymbol)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {m.bom.length === 0 ? (
                    <span className="text-xs text-[#57534E]">No BOM ingredients linked</span>
                  ) : (
                    m.bom.map((b) => (
                      <StatusBadge key={b.id} tone="slate">
                        {b.ingredientName}: <span className="font-mono">{b.quantityPerUnit} {b.unit}</span>
                      </StatusBadge>
                    ))
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>

        <div className="space-y-4 lg:col-span-5">
          <Card className="p-5">
            <h2 className="text-sm font-semibold mb-3">Link Ingredient to Recipe BOM</h2>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                postInv({
                  action: "ADD_BOM_LINK",
                  menuItemId: bomMenuId,
                  ingredientId: bomIngId,
                  quantityPerUnit: Number(bomQty),
                });
              }}
            >
              <select
                value={bomMenuId}
                onChange={(e) => setBomMenuId(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
              >
                {menuItems.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <select
                value={bomIngId}
                onChange={(e) => setBomIngId(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
              >
                {ingredients.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.name} ({i.unit})
                  </option>
                ))}
              </select>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={bomQty}
                onChange={(e) => setBomQty(Number(e.target.value))}
                className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-xs dark:border-stone-700 dark:bg-stone-950"
              />
              <Button type="submit" size="sm" disabled={busy} className="w-full">
                <Save className="h-3.5 w-3.5" /> Save Recipe Link
              </Button>
            </form>
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold mb-3">Add Menu Item</h2>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                postInv({
                  action: "CREATE_MENU_ITEM",
                  name,
                  category,
                  price: Number(price),
                });
                setName("");
              }}
            >
              <input
                required
                placeholder="Item name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-xs dark:border-stone-700 dark:bg-stone-950"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="h-9 rounded-lg border border-[#E7E5E4] px-2 text-xs dark:border-stone-700 dark:bg-stone-950"
                >
                  <option>Mains</option>
                  <option>Coffee & Drinks</option>
                  <option>Bakery</option>
                  <option>Combos</option>
                </select>
                <input
                  type="number"
                  min={1}
                  value={price}
                  onChange={(e) => setPrice(Number(e.target.value))}
                  className="h-9 rounded-lg border border-[#E7E5E4] px-3 font-mono text-xs dark:border-stone-700 dark:bg-stone-950"
                />
              </div>
              <Button type="submit" size="sm" variant="outline" disabled={busy} className="w-full">
                <Plus className="h-3.5 w-3.5" /> Add Menu Item
              </Button>
            </form>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function FloorPlanBuilderClient({
  tables,
  turnoverMinutes,
  openHour,
  closeHour,
}: {
  tables: Array<{ id: string; code: string; zone: string; capacity: number }>;
  turnoverMinutes: number;
  openHour: number;
  closeHour: number;
}) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [zone, setZone] = useState<"INDOOR" | "PATIO" | "WINDOW">("INDOOR");
  const [capacity, setCapacity] = useState(4);
  const [turnover, setTurnover] = useState(turnoverMinutes);
  const [openH, setOpenH] = useState(openHour);
  const [closeH, setCloseH] = useState(closeHour);
  const [busy, setBusy] = useState(false);

  async function save(payload: Record<string, unknown>) {
    setBusy(true);
    try {
      await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Floor Plan Builder & Service Hours</h1>
        <p className="text-sm text-[#57534E]">
          Configure seating capacity, dining zones, turnover duration, and operating hours.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-7">
          <h2 className="text-sm font-semibold mb-3">Active Floor Tables ({tables.length})</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {tables.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between rounded-xl border border-[#E7E5E4] bg-[#FAFAF9] p-3 dark:border-stone-800 dark:bg-stone-950"
              >
                <div>
                  <p className="font-mono text-sm font-bold">{t.code}</p>
                  <p className="text-xs text-[#57534E]">
                    {t.zone} · {t.capacity} pax
                  </p>
                </div>
                <button
                  onClick={() => save({ action: "DELETE_TABLE", tableId: t.id })}
                  className="text-stone-400 hover:text-rose-600 cursor-pointer"
                  title="Remove table"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </Card>

        <div className="space-y-4 lg:col-span-5">
          <Card className="p-5">
            <h2 className="text-sm font-semibold mb-3">Add Floor Table</h2>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                save({ action: "SAVE_TABLE", code, zone, capacity: Number(capacity) });
                setCode("");
              }}
            >
              <input
                required
                placeholder="Table code (e.g. T13)"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-xs dark:border-stone-700 dark:bg-stone-950"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={zone}
                  onChange={(e) => setZone(e.target.value as "INDOOR" | "PATIO" | "WINDOW")}
                  className="h-9 rounded-lg border border-[#E7E5E4] px-2 text-xs dark:border-stone-700 dark:bg-stone-950"
                >
                  <option value="INDOOR">INDOOR</option>
                  <option value="PATIO">PATIO</option>
                  <option value="WINDOW">WINDOW</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={20}
                  value={capacity}
                  onChange={(e) => setCapacity(Number(e.target.value))}
                  className="h-9 rounded-lg border border-[#E7E5E4] px-3 font-mono text-xs dark:border-stone-700 dark:bg-stone-950"
                />
              </div>
              <Button type="submit" size="sm" disabled={busy} className="w-full">
                <Plus className="h-3.5 w-3.5" /> Add Table
              </Button>
            </form>
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold mb-3">Turnover & Service Hours</h2>
            <div className="space-y-3">
              <div>
                <label className="text-xs text-[#57534E]">Table Turnover (minutes)</label>
                <input
                  type="number"
                  value={turnover}
                  onChange={(e) => setTurnover(Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-xs dark:border-stone-700 dark:bg-stone-950"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-xs text-[#57534E]">Open Hour (0-23)</label>
                  <input
                    type="number"
                    value={openH}
                    onChange={(e) => setOpenH(Number(e.target.value))}
                    className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-xs dark:border-stone-700 dark:bg-stone-950"
                  />
                </div>
                <div>
                  <label className="text-xs text-[#57534E]">Close Hour (0-23)</label>
                  <input
                    type="number"
                    value={closeH}
                    onChange={(e) => setCloseH(Number(e.target.value))}
                    className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-xs dark:border-stone-700 dark:bg-stone-950"
                  />
                </div>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  save({
                    action: "UPDATE_SETTINGS",
                    tableTurnoverMinutes: turnover,
                    serviceOpenHour: openH,
                    serviceCloseHour: closeH,
                  })
                }
                className="w-full"
              >
                Save Service Rules
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

export function AiWhatsappSettingsClient({
  tenant,
  settings,
}: {
  tenant: {
    name: string;
    address: string;
    mapsUrl: string;
    googleReviewUrl: string;
    currency: string;
    currencySymbol: string;
    timezone: string;
  };
  settings: {
    autopilotEnabled: boolean;
    autoSendDipPromos: boolean;
    keepPublicReviewLinkVisible: boolean;
    preBookingPingHours: number;
    noShowGraceMinutes: number;
    dipThresholdPct: number;
    whatsappMode: string;
    whatsappPhoneNumberId: string | null;
  };
}) {
  const router = useRouter();
  const [venueForm, setVenueForm] = useState(tenant);
  const [setForm, setSetForm] = useState({
    ...settings,
    whatsappPhoneNumberId: settings.whatsappPhoneNumberId ?? "",
  });
  const [saved, setSaved] = useState(false);

  async function saveAll() {
    setSaved(false);
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "UPDATE_VENUE", ...venueForm }),
    });
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "UPDATE_SETTINGS",
        autopilotEnabled: setForm.autopilotEnabled,
        autoSendDipPromos: setForm.autoSendDipPromos,
        keepPublicReviewLinkVisible: setForm.keepPublicReviewLinkVisible,
        preBookingPingHours: Number(setForm.preBookingPingHours),
        noShowGraceMinutes: Number(setForm.noShowGraceMinutes),
        dipThresholdPct: Number(setForm.dipThresholdPct),
        whatsappMode: setForm.whatsappMode as "SANDBOX" | "CLOUD_API",
        whatsappPhoneNumberId: setForm.whatsappPhoneNumberId,
      }),
    });
    setSaved(true);
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold">AI Agent & WhatsApp Cloud Settings</h1>
          <p className="text-sm text-[#57534E]">
            Configure automation thresholds, Google Maps/Review links, and WhatsApp Cloud API vs. Sandbox Mode.
          </p>
        </div>
        <Button onClick={saveAll}>
          <Save className="h-4 w-4" /> Save Settings
        </Button>
      </div>

      {saved && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900">
          <CheckCircle2 className="h-4 w-4" /> Settings saved successfully.
        </div>
      )}

      <Card className="p-5 space-y-4">
        <h2 className="text-sm font-semibold">Venue Details & Links</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label className="text-xs text-[#57534E]">Venue Name</label>
            <input
              value={venueForm.name}
              onChange={(e) => setVenueForm({ ...venueForm, name: e.target.value })}
              className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm dark:border-stone-700 dark:bg-stone-950"
            />
          </div>
          <div>
            <label className="text-xs text-[#57534E]">Address</label>
            <input
              value={venueForm.address}
              onChange={(e) => setVenueForm({ ...venueForm, address: e.target.value })}
              className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-sm dark:border-stone-700 dark:bg-stone-950"
            />
          </div>
          <div>
            <label className="text-xs text-[#57534E]">Google Maps Link (sent on booking confirm)</label>
            <input
              value={venueForm.mapsUrl}
              onChange={(e) => setVenueForm({ ...venueForm, mapsUrl: e.target.value })}
              className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-xs font-mono dark:border-stone-700 dark:bg-stone-950"
            />
          </div>
          <div>
            <label className="text-xs text-[#57534E]">Google Review Link</label>
            <input
              value={venueForm.googleReviewUrl}
              onChange={(e) => setVenueForm({ ...venueForm, googleReviewUrl: e.target.value })}
              className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 text-xs font-mono dark:border-stone-700 dark:bg-stone-950"
            />
          </div>
        </div>
      </Card>

      <Card className="p-5 space-y-4">
        <h2 className="text-sm font-semibold">WhatsApp & Automation Rules</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="text-xs text-[#57534E]">WhatsApp Mode</label>
            <select
              value={setForm.whatsappMode}
              onChange={(e) => setSetForm({ ...setForm, whatsappMode: e.target.value })}
              className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-2 text-xs dark:border-stone-700 dark:bg-stone-950"
            >
              <option value="SANDBOX">Interactive Sandbox Mode</option>
              <option value="CLOUD_API">Meta WhatsApp Cloud API</option>
            </select>
          </div>
          <div>
            <label className="text-xs text-[#57534E]">Pre-Booking Ping (hrs)</label>
            <input
              type="number"
              value={setForm.preBookingPingHours}
              onChange={(e) =>
                setSetForm({ ...setForm, preBookingPingHours: Number(e.target.value) })
              }
              className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-xs dark:border-stone-700 dark:bg-stone-950"
            />
          </div>
          <div>
            <label className="text-xs text-[#57534E]">No-Show Grace (mins)</label>
            <input
              type="number"
              value={setForm.noShowGraceMinutes}
              onChange={(e) =>
                setSetForm({ ...setForm, noShowGraceMinutes: Number(e.target.value) })
              }
              className="mt-1 h-9 w-full rounded-lg border border-[#E7E5E4] px-3 font-mono text-xs dark:border-stone-700 dark:bg-stone-950"
            />
          </div>
        </div>

        <div className="space-y-2.5 pt-2">
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={setForm.autopilotEnabled}
              onChange={(e) => setSetForm({ ...setForm, autopilotEnabled: e.target.checked })}
            />
            <span>Master AI Autopilot Enabled</span>
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={setForm.autoSendDipPromos}
              onChange={(e) => setSetForm({ ...setForm, autoSendDipPromos: e.target.checked })}
            />
            <span>Auto-Send Demand-Dip Promos without Morning Brief approval</span>
          </label>
          <label className="flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={setForm.keepPublicReviewLinkVisible}
              onChange={(e) =>
                setSetForm({ ...setForm, keepPublicReviewLinkVisible: e.target.checked })
              }
            />
            <span>Keep public Google review link accessible in private escalations (GBP policy compliant)</span>
          </label>
        </div>
      </Card>
    </div>
  );
}

export function ChannelsSettingsClient({
  tenantSlug,
  enabledChannels,
  webhookSecret,
}: {
  tenantSlug: string;
  enabledChannels: string[];
  webhookSecret: string;
}) {
  const router = useRouter();
  const [channels, setChannels] = useState<string[]>(enabledChannels);
  const [copied, setCopied] = useState<string | null>(null);

  const ALL_CHANNELS = ["SWIGGY", "ZOMATO", "GRABFOOD", "FOODPANDA", "UBEREATS", "DIRECT_WEB"];

  async function toggleChannel(ch: string) {
    const next = channels.includes(ch) ? channels.filter((c) => c !== ch) : [...channels, ch];
    setChannels(next);
    await fetch("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "UPDATE_SETTINGS", enabledChannels: next }),
    });
    router.refresh();
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-xl font-semibold">Channels & Webhook Integrations</h1>
        <p className="text-sm text-[#57534E]">
          Enable delivery aggregators and copy normalized webhook ingestion endpoints for {tenantSlug}.
        </p>
      </div>

      <Card className="p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold">Order Channels</h2>
          <span className="font-mono text-xs text-[#57534E]">
            Secret: {webhookSecret}
          </span>
        </div>

        <div className="divide-y divide-[#E7E5E4] dark:divide-stone-800">
          {ALL_CHANNELS.map((ch) => {
            const active = channels.includes(ch);
            const webhookPath = `/api/webhooks/orders/${ch.toLowerCase().replace("_", "-")}`;
            return (
              <div key={ch} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold">{ch.replace("_", " ")}</span>
                    <StatusBadge tone={active ? "emerald" : "slate"}>
                      {active ? "Connected" : "Disabled"}
                    </StatusBadge>
                  </div>
                  <p className="mt-0.5 font-mono text-xs text-[#57534E]">POST {webhookPath}</p>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      navigator.clipboard?.writeText(webhookPath);
                      setCopied(ch);
                    }}
                  >
                    <Copy className="h-3.5 w-3.5" />
                    {copied === ch ? "Copied" : "Copy Endpoint"}
                  </Button>
                  <Button
                    size="sm"
                    variant={active ? "outline" : "primary"}
                    onClick={() => toggleChannel(ch)}
                  >
                    {active ? "Disable" : "Enable"}
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
