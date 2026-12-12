"use client";

import { useEffect, useMemo, useState } from "react";
import { Calculator, Check, Loader2, RotateCcw } from "lucide-react";
import AppIcon from "@/components/AppIcon";
import { getPricingSettings, savePricingSettings, type PricingSettings } from "@/lib/api";

type FieldKey = keyof PricingSettings;

const FIELDS: { key: FieldKey; label: string; hint: string; prefix?: string; suffix?: string }[] = [
  { key: "laborRate", label: "Default hourly labor rate", hint: "Per person, per hour. You can change it for each solicitation when you generate a draft.", prefix: "$", suffix: "/hr" },
  { key: "otherExpensePct", label: "Operating expenses", hint: "Supplies, equipment, transportation, fuel, admin — added on top of direct labor.", suffix: "%" },
  { key: "profitPctLow", label: "Profit — Aggressive", hint: "Used when you pick the Aggressive (low) pricing option.", suffix: "%" },
  { key: "profitPct", label: "Profit — Recommended", hint: "Used when you pick the Recommended pricing option.", suffix: "%" },
  { key: "profitPctHigh", label: "Profit — Safe High", hint: "Used when you pick the Safe High pricing option.", suffix: "%" },
];

function money(n: number) {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/**
 * Account-level pricing defaults for the labor cost model:
 *   Direct labor = personnel × hours × hourly rate
 *   + operating expenses %  → total cost
 *   + profit % (by pricing tier) → quoted price
 * Saved independently of the rest of the profile (own Save button).
 */
export default function PricingSettingsSection() {
  const [values, setValues] = useState<Record<FieldKey, string> | null>(null);
  const [defaults, setDefaults] = useState<PricingSettings | null>(null);
  const [saved, setSaved] = useState<Record<FieldKey, string> | null>(null);
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    getPricingSettings().then((res) => {
      if (!alive || !res) return;
      const v = Object.fromEntries(FIELDS.map((f) => [f.key, String(res.settings[f.key] ?? "")])) as Record<FieldKey, string>;
      setValues(v);
      setSaved(v);
      setDefaults(res.defaults);
    });
    return () => { alive = false; };
  }, []);

  const dirty = useMemo(
    () => !!values && !!saved && FIELDS.some((f) => values[f.key] !== saved[f.key]),
    [values, saved],
  );

  // Live worked example: 2 people × 4 hours (the example from the quotation process)
  const example = useMemo(() => {
    if (!values) return null;
    const rate = parseFloat(values.laborRate) || 0;
    const exp = (parseFloat(values.otherExpensePct) || 0) / 100;
    const prof = (parseFloat(values.profitPct) || 0) / 100;
    const labor = 2 * 4 * rate;
    const other = labor * exp;
    const cost = labor + other;
    const profit = cost * prof;
    return { rate, labor, other, cost, profit, price: cost + profit, loaded: rate * (1 + exp) * (1 + prof) };
  }, [values]);

  const onSave = async () => {
    if (!values) return;
    setStatus("saving");
    setError("");
    const payload = Object.fromEntries(FIELDS.map((f) => [f.key, parseFloat(values[f.key])])) as unknown as PricingSettings;
    const res = await savePricingSettings(payload);
    if (res.success && res.settings) {
      const v = Object.fromEntries(FIELDS.map((f) => [f.key, String(res.settings![f.key] ?? "")])) as Record<FieldKey, string>;
      setValues(v);
      setSaved(v);
      setStatus("saved");
      setTimeout(() => setStatus("idle"), 2500);
    } else {
      setStatus("error");
      setError(res.error || "Could not save pricing settings.");
    }
  };

  const onReset = () => {
    if (!defaults) return;
    setValues(Object.fromEntries(FIELDS.map((f) => [f.key, String(defaults[f.key])])) as Record<FieldKey, string>);
  };

  return (
    <section className="rounded-[1.35rem] border border-slate-200 bg-white shadow-[0_10px_26px_rgba(15,23,42,0.05)]">
      <div className="flex items-start justify-between gap-3 sm:gap-4 border-b border-slate-200 px-4 sm:px-6 py-3 sm:py-5">
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="flex h-9 w-9 sm:h-11 sm:w-11 items-center justify-center rounded-xl sm:rounded-2xl bg-slate-100 shrink-0">
            <AppIcon icon={Calculator} size="sm" tone="blue" />
          </div>
          <div>
            <h2 className="text-sm sm:text-[18px] font-bold text-slate-950">Pricing Settings</h2>
            <p className="text-[11px] sm:text-[13px] text-slate-500">
              Default labor rate and margins used to price CLINs. Override the rate per solicitation when you generate a draft.
            </p>
          </div>
        </div>
      </div>

      <div className="px-4 sm:px-6 py-4 sm:py-6 space-y-5">
        {!values ? (
          <div className="flex items-center gap-2 text-sm text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading pricing settings…
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-5">
              {FIELDS.map((f) => (
                <div key={f.key} className={f.key === "laborRate" ? "sm:col-span-2" : ""}>
                  <label className="block text-[12px] font-semibold text-slate-700 mb-1">{f.label}</label>
                  <div className="relative">
                    {f.prefix && <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">{f.prefix}</span>}
                    <input
                      type="number"
                      inputMode="decimal"
                      min={0}
                      step={f.suffix === "%" ? 0.5 : 0.25}
                      value={values[f.key]}
                      onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                      className={`w-full rounded-xl border border-slate-200 bg-slate-50 py-3 text-sm font-medium text-slate-800 outline-none transition-all focus:border-slate-400 focus:bg-white ${f.prefix ? "pl-7" : "pl-4"} pr-12`}
                    />
                    {f.suffix && <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">{f.suffix}</span>}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">{f.hint}</p>
                </div>
              ))}
            </div>

            {example && (
              <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 text-[12px] text-slate-700">
                <p className="font-semibold text-slate-800 mb-1">Example — 2 personnel × 4 hours (Recommended)</p>
                <p>
                  Direct labor {money(example.labor)} + expenses {money(example.other)} = cost {money(example.cost)} + profit{" "}
                  {money(example.profit)} = <span className="font-bold">{money(example.price)}</span>
                </p>
                <p className="mt-1 text-slate-500">Fully loaded rate: {money(example.loaded)} per person-hour.</p>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onSave}
                disabled={!dirty || status === "saving"}
                className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-40"
              >
                {status === "saving" ? <Loader2 className="h-4 w-4 animate-spin" /> : status === "saved" ? <Check className="h-4 w-4" /> : null}
                {status === "saved" ? "Saved" : "Save pricing settings"}
              </button>
              <button
                type="button"
                onClick={onReset}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3 py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                <RotateCcw className="h-4 w-4" /> Reset to defaults
              </button>
              {status === "error" && <span className="text-sm text-red-600">{error}</span>}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
