"use client";

import { useState } from "react";
import { Calculator, ChevronDown, ChevronUp, Loader2, RefreshCw } from "lucide-react";
import { repriceDraft, type PricingModel } from "@/lib/api";

function money(n: number) {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

/**
 * Shown above the CLIN Pricing section when the draft was priced by the labor
 * cost model. Lets the user change the hourly rate / expense % / profit % for
 * THIS solicitation (rates differ by state) and re-price every CLIN instantly.
 * Staffing, hours and visits stay as read from the solicitation.
 */
export default function PricingAssumptionsPanel({
  pricingModel,
  draftId,
  noticeId,
  currentTotal,
  onApplied,
}: {
  pricingModel: PricingModel;
  draftId?: string | null;
  noticeId?: string;
  currentTotal?: number;
  onApplied: (clinData: string, model: PricingModel, grandTotal: number) => void;
}) {
  const p = pricingModel.params;
  const [rate, setRate] = useState(String(p?.laborRate ?? 65));
  const [expense, setExpense] = useState(String(p?.otherExpensePct ?? 10));
  const [profit, setProfit] = useState(String(p?.profitPct ?? 20));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [narrative, setNarrative] = useState("");
  const [showHow, setShowHow] = useState(false);
  // Inputs reset when the parent re-keys this panel on a new pricing model.

  const changed =
    parseFloat(rate) !== p?.laborRate ||
    parseFloat(expense) !== p?.otherExpensePct ||
    parseFloat(profit) !== p?.profitPct;

  const loaded = (parseFloat(rate) || 0) * (1 + (parseFloat(expense) || 0) / 100) * (1 + (parseFloat(profit) || 0) / 100);

  const recalc = async () => {
    const r = parseFloat(rate);
    if (!(r > 0)) {
      setError("Enter an hourly rate greater than $0.");
      return;
    }
    setBusy(true);
    setError("");
    const res = await repriceDraft({
      pricingModel,
      laborRate: r,
      otherExpensePct: parseFloat(expense) || 0,
      profitPct: parseFloat(profit) || 0,
      tier: pricingModel.tier || p?.tier,
      draftId,
      noticeId,
    });
    setBusy(false);
    if (!res.success || !res.clinData || !res.pricingModel) {
      setError(res.error || "Could not recalculate prices.");
      return;
    }
    setNarrative(res.narrative || "");
    onApplied(res.clinData, res.pricingModel, res.grandTotal || 0);
  };

  return (
    <div className="mb-4 sm:mb-5 rounded-xl border border-blue-200 bg-blue-50/50 p-3 sm:p-4">
      <div className="flex items-center gap-2 mb-2">
        <Calculator className="w-4 h-4 text-blue-600" />
        <h3 className="text-xs sm:text-sm font-bold text-slate-800">Labor pricing for this solicitation</h3>
        {typeof currentTotal === "number" && currentTotal > 0 && (
          <span className="ml-auto text-[11px] sm:text-xs font-semibold text-slate-600">Current total {money(currentTotal)}</span>
        )}
      </div>
      <p className="text-[11px] text-slate-600 mb-3">
        Staffing, hours and visit frequency come from the solicitation. Change the hourly rate for this location (or the
        margins) and every CLIN price is recalculated instantly.
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Hourly rate</label>
          <div className="relative w-32">
            <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">$</span>
            <input type="number" inputMode="decimal" min={1} step={0.25} value={rate} onChange={(e) => setRate(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white pl-6 pr-9 py-1.5 text-sm font-semibold text-slate-800 outline-none focus:border-blue-400" />
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">/hr</span>
          </div>
        </div>
        <div>
          <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Expenses</label>
          <div className="relative w-24">
            <input type="number" inputMode="decimal" min={0} step={0.5} value={expense} onChange={(e) => setExpense(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white pl-2.5 pr-7 py-1.5 text-sm font-semibold text-slate-800 outline-none focus:border-blue-400" />
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">%</span>
          </div>
        </div>
        <div>
          <label className="block text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">Profit</label>
          <div className="relative w-24">
            <input type="number" inputMode="decimal" min={0} step={0.5} value={profit} onChange={(e) => setProfit(e.target.value)}
              className="w-full rounded-lg border border-slate-200 bg-white pl-2.5 pr-7 py-1.5 text-sm font-semibold text-slate-800 outline-none focus:border-blue-400" />
            <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-slate-400">%</span>
          </div>
        </div>
        <button type="button" onClick={recalc} disabled={busy || !changed}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-40">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          Recalculate prices
        </button>
        <span className="text-[11px] text-slate-500 pb-2">Loaded rate {money(loaded)}/person-hour</span>
      </div>
      {error && <p className="mt-2 text-xs text-red-600">{error}</p>}
      {narrative && (
        <div className="mt-3">
          <button type="button" onClick={() => setShowHow((v) => !v)}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline">
            {showHow ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />} How these prices were built
          </button>
          {showHow && (
            <pre className="mt-2 max-h-64 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-white p-3 text-[11px] leading-relaxed text-slate-700">
              {narrative}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}
