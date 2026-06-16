"use client";

/**
 * Bid Prices — a single searchable table of every analyzed solicitation and its
 * AI Predicted Bid Price (recommended / low / high). Lets the client look up a
 * past bid in seconds instead of opening opportunity cards one by one.
 *
 * Reuses /api/opp-store/load (no new backend endpoint needed) — that already
 * returns each opportunity with its pricingPrediction.
 */

import { useEffect, useMemo, useState } from "react";
import { DollarSign, Search, Loader2, ArrowUpDown } from "lucide-react";
import { loadOpportunitiesFromDB } from "@/lib/api";
import type { Opportunity } from "@/data/opportunities";

function fmtMoney(n?: number): string {
  if (n == null || Number.isNaN(n)) return "—";
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toLocaleString()}`;
}

type SortKey = "date" | "price" | "title";

export default function BidPricesPage() {
  const [opps, setOpps] = useState<Opportunity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDesc, setSortDesc] = useState(true);
  const [onlyWithPrice, setOnlyWithPrice] = useState(true);

  useEffect(() => {
    (async () => {
      try {
        const res = await loadOpportunitiesFromDB("");
        setOpps(res.opportunities || []);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not load bid prices.");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const rows = useMemo(() => {
    let list = opps.slice();
    if (onlyWithPrice) {
      list = list.filter((o) => o.pricingPrediction?.predictedBid != null);
    }
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(
        (o) =>
          o.noticeId?.toLowerCase().includes(q) ||
          o.title?.toLowerCase().includes(q) ||
          o.agency?.toLowerCase().includes(q),
      );
    }
    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === "price") {
        cmp = (a.pricingPrediction?.predictedBid ?? -1) - (b.pricingPrediction?.predictedBid ?? -1);
      } else if (sortKey === "title") {
        cmp = (a.title || "").localeCompare(b.title || "");
      } else {
        cmp = (a.postedDate || "").localeCompare(b.postedDate || "");
      }
      return sortDesc ? -cmp : cmp;
    });
    return list;
  }, [opps, query, sortKey, sortDesc, onlyWithPrice]);

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortDesc((d) => !d);
    else {
      setSortKey(k);
      setSortDesc(true);
    }
  };

  const withPriceCount = opps.filter((o) => o.pricingPrediction?.predictedBid != null).length;

  return (
    <div className="p-3 sm:p-5">
      <div className="flex items-center gap-2 mb-4">
        <DollarSign className="w-5 h-5 text-emerald-500" />
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-gray-900">AI Bid Prices</h1>
          <p className="text-[10px] sm:text-xs text-gray-500 mt-0.5">
            {loading ? "Loading…" : `${withPriceCount} solicitations with a predicted bid price`}
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-2 sm:items-center mb-3">
        <div className="relative flex-1 sm:max-w-md">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            type="text"
            placeholder="Search by solicitation #, title, or agency…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full bg-white border border-gray-200 text-sm text-gray-700 placeholder-gray-400 rounded-lg pl-9 pr-3 py-2 outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-400"
          />
        </div>
        <label className="flex items-center gap-1.5 text-xs text-gray-600 whitespace-nowrap">
          <input
            type="checkbox"
            checked={onlyWithPrice}
            onChange={(e) => setOnlyWithPrice(e.target.checked)}
          />
          Only show ones with a price
        </label>
      </div>

      {loading && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-12 text-center">
          <Loader2 className="w-7 h-7 text-blue-400 mx-auto mb-2 animate-spin" />
          <p className="text-sm text-gray-500">Loading bid prices…</p>
        </div>
      )}

      {!loading && error && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 text-sm text-rose-700">{error}</div>
      )}

      {!loading && !error && rows.length === 0 && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm p-12 text-center">
          <Search className="w-7 h-7 text-gray-300 mx-auto mb-2" />
          <p className="text-sm text-gray-500">No matching solicitations.</p>
        </div>
      )}

      {!loading && !error && rows.length > 0 && (
        <div className="bg-white rounded-xl border border-gray-100 shadow-sm overflow-x-auto">
          <table className="w-full text-[11px] sm:text-[13px]" style={{ minWidth: "720px" }}>
            <thead>
              <tr className="bg-gray-50/80 text-left border-b border-gray-100">
                <th className="px-4 py-2.5 font-semibold text-gray-500 uppercase tracking-wider">
                  <button onClick={() => toggleSort("date")} className="inline-flex items-center gap-1 hover:text-gray-700">
                    Posted <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-4 py-2.5 font-semibold text-gray-500 uppercase tracking-wider">Solicitation #</th>
                <th className="px-4 py-2.5 font-semibold text-gray-500 uppercase tracking-wider">
                  <button onClick={() => toggleSort("title")} className="inline-flex items-center gap-1 hover:text-gray-700">
                    Title <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-4 py-2.5 font-semibold text-gray-500 uppercase tracking-wider text-right">
                  <button onClick={() => toggleSort("price")} className="inline-flex items-center gap-1 hover:text-gray-700">
                    Recommended <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="px-4 py-2.5 font-semibold text-gray-500 uppercase tracking-wider text-right">Low</th>
                <th className="px-4 py-2.5 font-semibold text-gray-500 uppercase tracking-wider text-right">High</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => {
                const pp = o.pricingPrediction;
                return (
                  <tr key={o.id || o.noticeId} className="border-b border-gray-50 hover:bg-blue-50/30 transition-colors">
                    <td className="px-4 py-2.5 text-gray-500 whitespace-nowrap">{o.postedDate || "—"}</td>
                    <td className="px-4 py-2.5 font-mono text-gray-600 whitespace-nowrap">{o.noticeId}</td>
                    <td className="px-4 py-2.5 text-gray-800">{o.title || "—"}</td>
                    <td className="px-4 py-2.5 text-right font-bold text-emerald-700 whitespace-nowrap">{fmtMoney(pp?.predictedBid)}</td>
                    <td className="px-4 py-2.5 text-right text-gray-500 whitespace-nowrap">{fmtMoney(pp?.lowBid)}</td>
                    <td className="px-4 py-2.5 text-right text-gray-500 whitespace-nowrap">{fmtMoney(pp?.highBid)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
