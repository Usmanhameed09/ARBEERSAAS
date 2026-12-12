/**
 * API client for ARBER FastAPI backend.
 * Two-phase pipeline: Scan (fast metadata) → Analyze (AI pipeline via SSE).
 * Persists data to Supabase DB via backend endpoints.
 */

import type { Opportunity } from "@/data/opportunities";
import { API_BASE, DIRECT_BACKEND_API_BASE } from "@/lib/apiBase";

export { API_BASE };

function getAuthHeaders(): Record<string, string> {
  const token = typeof window !== "undefined" ? localStorage.getItem("arber_token") : null;
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

/**
 * Extract a clean, user-readable message from any backend response.
 *
 * The backend's global error handler returns:
 *   { success: false, error: { code, message, httpStatus } }
 * Older endpoints may return { error: "..." } or { detail: "..." }.
 * This normalizes all of them to a single string.
 */
export function parseApiError(data: unknown, fallback = "Something went wrong. Please try again."): string {
  if (!data || typeof data !== "object") return fallback;
  const d = data as Record<string, unknown>;
  const err = d.error;
  if (err && typeof err === "object" && "message" in err) {
    const m = (err as Record<string, unknown>).message;
    if (typeof m === "string" && m) return m;
  }
  if (typeof err === "string" && err) return err;
  if (typeof d.detail === "string" && d.detail) return d.detail;
  if (typeof d.message === "string" && d.message) return d.message;
  return fallback;
}

/**
 * Centralized fetch wrapper. Returns parsed JSON on success; on any failure
 * (network, non-2xx, structured error body) it surfaces a global toast and
 * throws an Error with the clean message. Use for calls where you want the
 * error shown to the user automatically.
 */
export async function apiCall<T = unknown>(
  path: string,
  init?: RequestInit & { base?: string; toastOnError?: boolean },
): Promise<T> {
  const base = init?.base || API_BASE;
  const toastOnError = init?.toastOnError !== false; // default: show toast
  let resp: Response;
  try {
    resp = await fetch(`${base}${path}`, {
      ...init,
      headers: { ...getAuthHeaders(), ...(init?.headers || {}) },
    });
  } catch (e) {
    const msg = e instanceof TypeError
      ? "Couldn't reach the server. Check your connection and try again."
      : (e instanceof Error ? e.message : "Network error.");
    if (toastOnError) void emitToast(msg);
    throw new Error(msg);
  }
  let data: unknown = null;
  try {
    data = await resp.json();
  } catch {
    data = null;
  }
  if (!resp.ok) {
    const msg = parseApiError(data, `Request failed (${resp.status}).`);
    if (toastOnError) void emitToast(msg);
    throw new Error(msg);
  }
  return data as T;
}

/** Fire a global error toast without importing the React component (avoids cycles). */
async function emitToast(message: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent("arber:toast", { detail: { kind: "error", message } }));
}

// ============================================================================
// Phase 1: SCAN — Fast SAM.gov metadata lookup + DB cross-reference
// ============================================================================

export interface ScanOpportunity {
  noticeId: string;
  title: string;
  agency: string;
  naicsCode: string;
  postedDate: string;
  dueDate: string;
  setAside: string;
  placeOfPerformance: string;
  type: string;
  isNew: boolean;
  existingStatus: string | null;
}

export interface ScanResult {
  totalOnSam: number;
  found: number;
  newCount: number;
  existingCount: number;
  opportunities: ScanOpportunity[];
  /** Present when the scan could not run; backend returns this instead of throwing
   *  so the caller can render an actionable banner. */
  error?: {
    code: "invalid_key" | "rate_limited" | "unavailable" | "network" | "unknown";
    message: string;
    httpStatus: number;
  };
}

/** Phase 1: Scan SAM.gov and cross-ref with DB to find new vs existing. */
export async function scanSamGov(
  naicsCodes: string[],
  noticeTypes: string = "k,o,p",
  setAside: string = "",
  limit: number = 50,
  dateRange: string = "3months",
  minDaysUntilDue: number = 14,
): Promise<ScanResult> {
  const resp = await fetch(`${API_BASE}/pipeline/scan`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ naicsCodes, noticeTypes, setAside, limit, dateRange, minDaysUntilDue }),
  });
  if (!resp.ok) {
    throw new Error(`Scan failed: ${resp.status}`);
  }
  return resp.json();
}

// ============================================================================
// Phase 2: ANALYZE — AI pipeline via SSE streaming
// ============================================================================

export interface StreamCallbacks {
  onMeta: (totalOnSam: number, totalToProcess: number) => void;
  onOpportunity: (opportunity: Opportunity, progress: number) => void;
  onDone: () => void;
  onError: (message: string) => void;
}

/**
 * Phase 2: Stream opportunities through AI pipeline via SSE.
 * When noticeIds is provided, only those specific opportunities are processed.
 * Each opportunity is saved to DB by the backend immediately (reload-safe).
 *
 * Returns an abort function to cancel the stream.
 */
export function streamOpportunities(
  naicsCodes: string[],
  limit: number = 50,
  callbacks: StreamCallbacks,
  offset: number = 0,
  noticeTypes: string = "k,o,p",
  setAside: string = "",
  noticeIds?: string[],
  dateRange: string = "3months",
  minDaysUntilDue: number = 14,
): () => void {
  const naicsParam = naicsCodes.join(",");
  let url = `${API_BASE}/test-pipeline/stream?naics=${encodeURIComponent(naicsParam)}&limit=${limit}&offset=${offset}&notice_types=${encodeURIComponent(noticeTypes)}&date_range=${encodeURIComponent(dateRange)}&min_days=${minDaysUntilDue}`;
  if (setAside) url += `&set_aside=${encodeURIComponent(setAside)}`;
  if (noticeIds && noticeIds.length > 0) {
    url += `&notice_ids=${encodeURIComponent(noticeIds.join(","))}`;
  }

  const abortController = new AbortController();

  (async () => {
    try {
      const response = await fetch(url, {
        signal: abortController.signal,
        headers: getAuthHeaders(),
      });

      if (!response.ok) {
        callbacks.onError(`Backend error: ${response.status}`);
        callbacks.onDone();
        return;
      }

      const reader = response.body?.getReader();
      if (!reader) {
        callbacks.onError("No response body");
        callbacks.onDone();
        return;
      }

      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });

        // Process complete SSE messages (end with \n\n)
        const parts = buffer.split("\n\n");
        buffer = parts.pop() || "";

        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data: ")) continue;

          try {
            const data = JSON.parse(line.slice(6));

            if (data.type === "meta") {
              callbacks.onMeta(data.totalOnSam, data.totalToProcess);
            } else if (data.type === "opportunity") {
              callbacks.onOpportunity(data.opportunity, data.progress);
            } else if (data.type === "error") {
              callbacks.onError(data.message);
            } else if (data.type === "done") {
              callbacks.onDone();
            }
          } catch {
            // Skip malformed SSE messages
          }
        }
      }

      // In case "done" wasn't received
      callbacks.onDone();
    } catch (err: unknown) {
      if (err instanceof Error && err.name === "AbortError") return;
      callbacks.onError(err instanceof Error ? err.message : "Unknown error");
      callbacks.onDone();
    }
  })();

  return () => abortController.abort();
}

// ============================================================================
// DB Persistence API (auth-protected)
// ============================================================================

/** Load all opportunities from Supabase (auth token identifies user) */
export async function loadOpportunitiesFromDB(
  _userId: string,
): Promise<{ opportunities: Opportunity[] }> {
  const resp = await fetch(`${API_BASE}/opp-store/load`, {
    headers: getAuthHeaders(),
  });
  return resp.json();
}

export interface PricingComparable {
  name: string;
  amount: number;
  years: number;
  annualRate: number;
  description: string;
  score: number;
}

export interface PricingComparablesResult {
  success: boolean;
  comparables: PricingComparable[];
  term?: number;
  termBasis?: string;
  selectedAnnualRate?: number | null;
  recommended?: number | null;
  low?: number | null;
  high?: number | null;
  note?: string;
  error?: string;
}

/** Fetch the comparable contracts behind a solicitation's bid estimate. */
export async function getPricingComparables(noticeId: string): Promise<PricingComparablesResult> {
  try {
    const resp = await fetch(`${API_BASE}/pricing/comparables?noticeId=${encodeURIComponent(noticeId)}`, {
      headers: getAuthHeaders(),
    });
    if (!resp.ok) return { success: false, comparables: [], error: `HTTP ${resp.status}` };
    return (await resp.json()) as PricingComparablesResult;
  } catch (e) {
    return { success: false, comparables: [], error: e instanceof Error ? e.message : "Network error" };
  }
}

export interface BidPriceRow {
  noticeId: string;
  title: string;
  agency: string;
  postedDate: string;
  predictedBid: number | null;   // scan-time prediction (incumbent-based)
  lowBid: number | null;
  highBid: number | null;
  draftTotal: number | null;     // AI-generated during draft creation (no incumbent needed)
  draftId: string | null;
}

/** Merged bid prices: scan-time predictions + draft-generated CLIN totals. */
export async function getBidPrices(): Promise<{ rows: BidPriceRow[]; total: number }> {
  const resp = await fetch(`${API_BASE}/bid-prices`, { headers: getAuthHeaders() });
  if (!resp.ok) return { rows: [], total: 0 };
  const data = await resp.json();
  return { rows: data.rows || [], total: data.total || 0 };
}

/** Delete a single archived opportunity by noticeId */
export async function deleteArchivedOpportunity(noticeId: string): Promise<{ success: boolean }> {
  const resp = await fetch(`${API_BASE}/opp-store/delete/${encodeURIComponent(noticeId)}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  return resp.json();
}

/** Delete all archived (non-saved) opportunities */
export async function clearArchivedOpportunities(): Promise<{ success: boolean; deleted: number }> {
  const resp = await fetch(`${API_BASE}/opp-store/clear-archived`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  return resp.json();
}

/** Delete a single saved opportunity by noticeId (reuses opp-store delete). */
export async function deleteSavedOpportunity(noticeId: string): Promise<{ success: boolean }> {
  return deleteArchivedOpportunity(noticeId);
}

/** Delete all saved opportunities for the current user. */
export async function clearAllSavedOpportunities(): Promise<{ success: boolean; deleted: number }> {
  const resp = await fetch(`${API_BASE}/saved-opportunities/clear-all`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  return resp.json();
}

/** Download opportunity attachments as a ZIP generated by the backend. */
export async function downloadOpportunityDocuments(opportunity: Opportunity): Promise<void> {
  const resp = await fetch(`${API_BASE}/opportunities/download-docs`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({
      noticeId: opportunity.noticeId,
      attachments: opportunity.attachments,
    }),
  });

  if (!resp.ok) {
    throw new Error(`Download failed: ${resp.status}`);
  }

  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `${opportunity.noticeId || "opportunity"}_documents.zip`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

/** Save fetch pagination state (auth token identifies user) */
export async function saveFetchState(
  _userId: string,
  state: { fetchOffset: number; totalOnSam: number; lastFetchTime: string; naicsCodes: string[] },
): Promise<void> {
  await fetch(`${API_BASE}/opp-store/save-fetch-state`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(state),
  });
}

/** Fetch full saved opportunities from DB */
export async function fetchSavedOpportunities(): Promise<{ opportunities: Opportunity[] }> {
  const resp = await fetch(`${API_BASE}/saved-opportunities/full`, {
    headers: getAuthHeaders(),
  });
  if (!resp.ok) return { opportunities: [] };
  return resp.json();
}

// ============================================================================
// RFQ Draft Generation
// ============================================================================

export interface DraftResult {
  success: boolean;
  draft?: {
    coverPage: string;
    coverLetter: string;
    companyProfile: string;
    complianceMatrix: string;
    technicalCapability: string;
    managementPlan: string;
    qualityControlPlan: string;
    pastPerformance: string;
    clinData: string;
    repsAndCerts: string;
    draftTitle: string;
    rawText?: string;
    // Legacy fields for backward compatibility
    clinPricing?: string;
    technicalResponse?: string;
  };
  opportunity?: {
    title: string;
    agency: string;
    noticeId: string;
    naicsCode: string;
    dueDate: string;
    bidType: string;
  };
  company?: {
    name: string;
    uei: string;
    cageCode: string;
    address?: string;
    samStatus?: string;
    businessType?: string;
    naicsCode?: string;
    website?: string;
    phone?: string;
    email?: string;
    annualRevenue?: string;
    employeeCount?: string;
    certifications?: string[];
    managerName?: string;
    jobTitle?: string;
  };
  attachmentAnalysis?: {
    sf1449Found: boolean;
    sf1449Source?: string;
    sf1449Pages?: number[];
    sf1449SourceUrl?: string;
    pricingFormatFound: boolean;
    pricingFormatSource?: string;
    pricingFormatType?: string;
    pricingFormatUrl?: string;
  };
  pricingExcel?: { base64: string; filename: string; generated: boolean; source?: string };
  /** Saved cost build — present when CLINs were priced by the labor cost model. */
  pricingModel?: PricingModel;
  error?: string;
}

// ============================================================================
// PRICING SETTINGS + PER-BID RATES
// ============================================================================

/** Account-level pricing defaults. Percentages are whole numbers (10 = 10%). */
export interface PricingSettings {
  laborRate: number;
  otherExpensePct: number;
  profitPctLow: number;
  profitPct: number;
  profitPctHigh: number;
}

/** Per-bid override sent with Generate / Recalculate. */
export interface PricingOverrides {
  laborRate?: number;
  otherExpensePct?: number;
  profitPct?: number;
}

export interface PricingModelParams {
  laborRate: number;
  otherExpensePct: number;
  profitPct: number;
  tier: string;
  loadedRate: number;
}

export interface PricingModel {
  version: number;
  params: PricingModelParams;
  driversHeader?: Record<string, unknown>;
  clinItems: Array<Record<string, unknown>>;
  breakdown: Array<Record<string, unknown>>;
  assumptions?: string[];
  referenceBid?: number;
  tier?: string;
}

export async function getPricingSettings(): Promise<{ settings: PricingSettings; defaults: PricingSettings; customized: boolean } | null> {
  try {
    const resp = await fetch(`${API_BASE}/profile/pricing-settings`, { headers: getAuthHeaders() });
    const data = await resp.json();
    if (!data?.success) return null;
    return { settings: data.settings, defaults: data.defaults, customized: Boolean(data.customized) };
  } catch {
    return null;
  }
}

// ── Proposal template (user-editable proposal format) ──────────────────────

export interface ProposalTemplateSubsection {
  number: string;
  title: string;
}

export interface ProposalTemplateSection {
  key: string;
  number: string;
  title: string;
  enabled: boolean;
  minWords: number;
  maxWords: number;
  subsections: ProposalTemplateSubsection[];
  instructions: string;
  example: string;
}

export interface ProposalTemplateDocument {
  coverTitle: string;
  businessDesignation: string;
  headerText: string;
  includeResponsePage: boolean;
  signatureAuthorityLabel: string;
  includeTableOfContents: boolean;
  proprietaryNotice: string;
  validityDays: number;
  includePriceSchedule: boolean;
  includeComplianceMatrix: boolean;
  globalInstructions: string;
}

export interface ProposalTemplate {
  version: number;
  name: string;
  active: boolean;
  document: ProposalTemplateDocument;
  sections: ProposalTemplateSection[];
}

export async function getProposalTemplate(): Promise<{ template: ProposalTemplate; defaultTemplate: ProposalTemplate; customized: boolean } | null> {
  try {
    const resp = await fetch(`${API_BASE}/profile/proposal-template`, { headers: getAuthHeaders() });
    const data = await resp.json();
    if (!data?.success) return null;
    return { template: data.template, defaultTemplate: data.defaultTemplate, customized: Boolean(data.customized) };
  } catch {
    return null;
  }
}

export async function saveProposalTemplate(template: ProposalTemplate): Promise<{ success: boolean; template?: ProposalTemplate; error?: string }> {
  try {
    const resp = await fetch(`${API_BASE}/profile/proposal-template`, {
      method: "PUT",
      headers: getAuthHeaders(),
      body: JSON.stringify({ template }),
    });
    const data = await resp.json();
    return { success: Boolean(data?.success), template: data?.template, error: data?.error ? parseApiError(data, "Could not save.") : undefined };
  } catch {
    return { success: false, error: "Couldn't reach the server. Check your connection and try again." };
  }
}

export async function resetProposalTemplate(): Promise<{ success: boolean; template?: ProposalTemplate; error?: string }> {
  try {
    const resp = await fetch(`${API_BASE}/profile/proposal-template`, { method: "DELETE", headers: getAuthHeaders() });
    const data = await resp.json();
    return { success: Boolean(data?.success), template: data?.template };
  } catch {
    return { success: false, error: "Couldn't reach the server. Check your connection and try again." };
  }
}

export async function savePricingSettings(settings: Partial<PricingSettings>): Promise<{ success: boolean; settings?: PricingSettings; error?: string }> {
  try {
    const resp = await fetch(`${API_BASE}/profile/pricing-settings`, {
      method: "PUT",
      headers: getAuthHeaders(),
      body: JSON.stringify({ settings }),
    });
    const data = await resp.json();
    return { success: Boolean(data?.success), settings: data?.settings, error: data?.error ? parseApiError(data, "Could not save.") : undefined };
  } catch {
    return { success: false, error: "Couldn't reach the server. Check your connection and try again." };
  }
}

export interface RepriceResult {
  success: boolean;
  clinData?: string;
  grandTotal?: number;
  pricingModel?: PricingModel;
  narrative?: string;
  error?: string;
}

/** Re-price a draft's CLINs with a new rate / expense % / profit % — instant, no AI call. */
export async function repriceDraft(payload: {
  pricingModel: PricingModel;
  laborRate: number;
  otherExpensePct: number;
  profitPct: number;
  tier?: string;
  draftId?: string | null;
  noticeId?: string;
}): Promise<RepriceResult> {
  try {
    const resp = await fetch(`${API_BASE}/draft/reprice`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({ ...payload, draftId: payload.draftId || undefined }),
    });
    const data = await resp.json();
    if (!data?.success) return { success: false, error: parseApiError(data, "Could not recalculate prices.") };
    return data as RepriceResult;
  } catch {
    return { success: false, error: "Couldn't reach the server. Check your connection and try again." };
  }
}

// ============================================================================
// V2 DRAFT RESPONSE — provenance + compliance types
// ============================================================================

export interface ProvenanceSource {
  type: "document" | "opportunity" | "company_profile" | "past_performance" | "ai_inference" | "industry_standard" | string;
  name: string;
  excerpt?: string;
  detail?: string;
}

export interface SectionProvenance {
  section_key: string;
  section_title: string;
  sources_used: ProvenanceSource[];
  section_l_rules_followed: string[];
  section_l_violations: string[];
  model_used: string;
  generation_reasoning: string;
  token_count: number;
}

export interface ComplianceViolation {
  rule: string;
  section: string;
  severity: "critical" | "high" | "medium" | "low" | string;
  detail: string;
}

export interface ComplianceVerification {
  overall_pass: boolean;
  total_rules_checked: number;
  rules_passed: number;
  rules_failed: number;
  violations: ComplianceViolation[];
  notes: string;
}

export interface DocAnalysisSummary {
  name: string;
  type: string;
  summary: string;
  pageCount: number;
  taskCount: number;
  clinCount: number;
  hasSectionL: boolean;
  hasSectionM: boolean;
  errors: string[];
}

export interface DraftResultV2 extends DraftResult {
  provenance?: Record<string, SectionProvenance>;
  compliance?: ComplianceVerification | null;
  docAnalyses?: DocAnalysisSummary[];
  errors?: string[];
}

/** V2 pipeline: Gemini 2.5 Pro per-document readers + section writers + compliance verifier */
export async function generateDraftV2(
  opportunity: Opportunity,
  selectedPricing?: "low" | "recommended" | "high",
  sectionsOverride?: string[],
  pricingOverrides?: PricingOverrides,
): Promise<DraftResultV2> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 35 * 60 * 1000); // 35 min timeout for v2 (Gemini section writers on dense SOWs + compliance verify can hit 25-30 min)
  try {
    const body: Record<string, unknown> = {
      opportunity,
      selectedPricing: selectedPricing || "recommended",
    };
    if (sectionsOverride && sectionsOverride.length > 0) {
      body.sectionsOverride = sectionsOverride;
    }
    if (pricingOverrides && Object.keys(pricingOverrides).length > 0) {
      body.pricingOverrides = pricingOverrides;
    }
    const resp = await fetch(`${DIRECT_BACKEND_API_BASE}/generate-draft-v2`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!resp.ok) {
      const data = await resp.json().catch(() => null);
      const msg = parseApiError(data, `Draft generation failed (${resp.status}).`);
      emitToast(msg);
      return { success: false, error: msg };
    }
    const data = await resp.json();
    console.log("[generateDraftV2] Response keys:", Object.keys(data));
    return data;
  } catch (err) {
    clearTimeout(timeout);
    if (err instanceof DOMException && err.name === "AbortError") {
      const msg = "Draft generation is taking longer than expected. The backend may still be processing — check your Drafts list in a minute.";
      emitToast(msg);
      return { success: false, error: msg };
    }
    if (err instanceof TypeError && err.message.includes("fetch")) {
      const msg = "Draft generation could not reach the backend. The connection may have dropped — your draft may still be saving, check the Drafts list shortly.";
      emitToast(msg);
      return { success: false, error: msg };
    }
    console.error("[generateDraftV2] Fetch error:", err);
    const msg = `Network error: ${err instanceof Error ? err.message : String(err)}`;
    emitToast(msg);
    return { success: false, error: msg };
  }
}

// ============================================================================
// MANUAL SOLICITATION UPLOAD — for solicitations emailed directly (not on SAM)
// ============================================================================

export interface ManualUploadMetadata {
  title: string;
  agency: string;
  naicsCode?: string;
  setAside?: string;
  bidType?: "RFQ" | "RFP" | "SOURCES_SOUGHT" | string;
  dueDate?: string;          // ISO YYYY-MM-DD or YYYY-MM-DDTHH:mm
  placeOfPerformance?: string;
  summary?: string;
}

export interface ManualUploadResponse {
  success: boolean;
  error?: string;
  opportunityId?: string;
  noticeId?: string;
  attachmentCount?: number;
  // Opportunity payload — ready to feed straight into generateDraftV2()
  opportunity?: Opportunity & { pricingPrediction?: { lowBid: number; predictedBid: number; highBid: number; source?: string } };
}

/**
 * Upload solicitation documents received outside SAM/PIEE (e.g. by email).
 * Backend stores files, creates an opportunity row, and returns a payload
 * shaped exactly like a SAM-scanned opportunity — pass `response.opportunity`
 * directly to generateDraftV2() to run the same drafting pipeline.
 */
export async function uploadManualSolicitation(
  metadata: ManualUploadMetadata,
  files: File[],
): Promise<ManualUploadResponse> {
  if (!files.length) return { success: false, error: "Pick at least one file." };
  const form = new FormData();
  form.append("title", metadata.title);
  form.append("agency", metadata.agency);
  if (metadata.naicsCode) form.append("naics_code", metadata.naicsCode);
  if (metadata.setAside) form.append("set_aside", metadata.setAside);
  if (metadata.bidType) form.append("bid_type", metadata.bidType);
  if (metadata.dueDate) form.append("due_date", metadata.dueDate);
  if (metadata.placeOfPerformance) form.append("place_of_performance", metadata.placeOfPerformance);
  if (metadata.summary) form.append("summary", metadata.summary);
  for (const f of files) form.append("files", f, f.name);

  const token = typeof window !== "undefined" ? localStorage.getItem("arber_token") : null;
  try {
    const resp = await fetch(`${DIRECT_BACKEND_API_BASE}/solicitations/upload`, {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    if (!resp.ok) {
      const txt = await resp.text().catch(() => "");
      return { success: false, error: `Upload failed (${resp.status}): ${txt.slice(0, 300)}` };
    }
    return (await resp.json()) as ManualUploadResponse;
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Network error" };
  }
}

/** Generate an RFQ proposal draft via GPT-4o */
export async function generateDraft(opportunity: Opportunity, selectedPricing?: "low" | "recommended" | "high"): Promise<DraftResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15 * 60 * 1000); // 15 min timeout
  try {
    const resp = await fetch(`${DIRECT_BACKEND_API_BASE}/generate-draft`, {
      method: "POST",
      headers: getAuthHeaders(),
      body: JSON.stringify({ opportunity, selectedPricing: selectedPricing || "recommended" }),
      signal: controller.signal,
    });
    clearTimeout(timeout);
    if (!resp.ok) {
      const text = await resp.text().catch(() => "");
      return { success: false, error: `Request failed: ${resp.status} ${text.slice(0, 200)}` };
    }
    const data = await resp.json();
    console.log("[generateDraft] Response keys:", Object.keys(data));
    console.log("[generateDraft] Draft keys:", data.draft ? Object.keys(data.draft) : "NO DRAFT");
    return data;
  } catch (err) {
    clearTimeout(timeout);
    if (err instanceof DOMException && err.name === "AbortError") {
      return { success: false, error: "Request timed out after 15 minutes. Please try again." };
    }
    console.error("[generateDraft] Fetch error:", err);
    return { success: false, error: `Network error: ${err instanceof Error ? err.message : String(err)}` };
  }
}

// ============================================================================
// DRAFT WORKSPACE
// ============================================================================

export interface SavedDraft {
  id: string;
  title: string;
  agency: string;
  notice_id: string;
  due_date: string | null;
  status: string;
  overall_progress: number;
  last_modified: string;
  created_at: string;
  version: number;
  bidType?: string | null;
  submitted_at?: string | null;
}

export interface PageLimit {
  volume: string;
  maxPages: number | null;
  source: string;
  isDefault?: boolean;
}

export interface FormattingReq {
  requirement: string;
  source: string;
}

/** Save or update a draft */
export async function saveDraft(payload: {
  draftId?: string | null;
  sectionsJson: Record<string, string>;
  opportunityJson: Record<string, unknown>;
  companyJson: Record<string, unknown>;
  title?: string;
  pageLimits?: PageLimit[];
  formattingRequirements?: FormattingReq[];
  createNewVersion?: boolean;
}): Promise<{ success: boolean; draftId?: string; version?: number; savedAt?: string; error?: string }> {
  const resp = await fetch(`${API_BASE}/drafts/save`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  return resp.json();
}

/** List all drafts for current user */
export async function listDrafts(): Promise<{ success: boolean; drafts: SavedDraft[] }> {
  const resp = await fetch(`${API_BASE}/drafts`, { headers: getAuthHeaders() });
  return resp.json();
}

/** Load a single draft by ID */
export async function loadDraft(draftId: string): Promise<DraftResult & { draftId?: string; pageLimits?: PageLimit[]; formattingRequirements?: FormattingReq[]; lastModified?: string; status?: string; submittedAt?: string | null }> {
  const resp = await fetch(`${API_BASE}/drafts/${draftId}`, { headers: getAuthHeaders() });
  return resp.json();
}

/** Delete a draft */
export async function deleteDraft(draftId: string): Promise<{ success: boolean; error?: string }> {
  const resp = await fetch(`${API_BASE}/drafts/${draftId}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  return resp.json();
}

/** Update a draft's status (submitted / in_progress / etc.) */
export async function updateDraftStatus(
  draftId: string,
  status: "draft" | "in_progress" | "ready_for_review" | "submitted",
): Promise<{ success: boolean; status?: string; submitted_at?: string | null; error?: string; trello?: { card_id?: string; action?: string; success?: boolean } }> {
  const resp = await fetch(`${API_BASE}/drafts/${draftId}/status`, {
    method: "PATCH",
    headers: getAuthHeaders(),
    body: JSON.stringify({ status }),
  });
  return resp.json();
}

/** AI rewrite a specific section */
export async function rewriteSection(payload: {
  sectionKey: string;
  sectionContent: string;
  instruction: string;
  conversationHistory?: { role: string; content: string }[];
  opportunityContext?: Record<string, unknown>;
  pageLimit?: number | null;
}): Promise<{ success: boolean; rewrittenContent?: string; assistantMessage?: string; error?: string }> {
  const resp = await fetch(`${API_BASE}/draft/rewrite-section`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  return resp.json();
}

/** Format Review — formatting-only improvements to a drafted section */
export async function formatReviewSection(payload: {
  sectionKey: string;
  sectionContent: string;
}): Promise<{ success: boolean; reformattedContent?: string; changesApplied?: string[]; error?: string }> {
  const resp = await fetch(`${API_BASE}/draft/format-review`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  return resp.json();
}

/** Extract page limits from solicitation */
export async function extractPageLimits(payload: {
  description: string;
  bidType: string;
  naicsCode?: string;
}): Promise<{ success: boolean; pageLimits: PageLimit[]; formattingRequirements: FormattingReq[]; hasExplicitLimits: boolean }> {
  const resp = await fetch(`${API_BASE}/draft/extract-page-limits`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  return resp.json();
}

// ============================================================================

/** Load fetch pagination state (auth token identifies user) */
export async function loadFetchState(
  _userId: string,
): Promise<{ fetchOffset: number; totalOnSam: number; lastFetchTime: string | null }> {
  const resp = await fetch(`${API_BASE}/opp-store/load-fetch-state`, {
    headers: getAuthHeaders(),
  });
  return resp.json();
}

// ============================================================================
// DRAFT CHAT ASSISTANT — ChatGPT-style refinement of generated drafts
// ============================================================================

export type ChatRole = "user" | "assistant" | "tool" | "system";

export interface ChatToolCall {
  id: string;
  name: string;
  args?: Record<string, unknown>;
  result?: string | null;
  applied?: boolean;
}

export interface ChatAttachmentRef {
  file_id: string;
  file_name: string;
}

export interface ChatMessage {
  id: string;
  draft_id: string;
  role: ChatRole;
  content: string;
  tool_calls?: ChatToolCall[] | null;
  attachments?: ChatAttachmentRef[] | null;
  section_snapshots?: Record<string, string> | null;
  created_at: string;
}

export interface ChatUploadRecord {
  id: string;
  file_name: string;
  page_count?: number;
  size_bytes?: number;
  created_at: string;
}

export interface ProposedChange {
  tool_id?: string;
  kind:
    | "edit_section"
    | "replace_section"
    | "append_to_section"
    | "add_new_section"
    | "delete_section"
    | "regenerate_pricing"
    | "download_file"
    | "attach_pdf";
  section_key?: string;
  before?: string;
  after?: string;
  title?: string;
  after_key?: string | null;
  instruction?: string;
  rationale?: string;
  appended_text?: string;
  target_bid?: number | null;
  tier?: string | null;
  // download_file
  file_id?: string;
  file_name?: string;
  mime_type?: string;
  size_bytes?: number;
  filled_count?: number;
  // attach_pdf
  source_file_id?: string;
  position?: string;
  label?: string;
  // PDF placement editor (filled scanned PDFs)
  placements?: Array<{
    page: number;
    x_pct: number;
    y_pct: number;
    text: string;
    font_size?: number;
  }>;
  editor_supported?: boolean;
}

export interface PdfInsert {
  id: string;
  source_file_id: string;
  position: string;
  label: string;
  sort_order?: number;
  created_at?: string;
  file_name?: string;
  mime_type?: string;
  page_count?: number;
  signed_url?: string;
}

export type ChatStreamEvent =
  | { type: "token"; delta: string }
  | { type: "tool_start"; id: string; name: string; args: Record<string, unknown> }
  | { type: "tool_result"; id: string; summary: string; data?: Record<string, unknown> }
  | { type: "proposed_change"; tool_id: string; change: ProposedChange }
  | { type: "final"; content: string; proposed_changes: ProposedChange[] }
  | { type: "error"; message: string }
  | { type: "done" };

/** GET /api/draft/chat/messages — load full chat history for a draft */
export async function listChatMessages(
  draftId: string,
): Promise<{ success: boolean; messages: ChatMessage[]; uploads: ChatUploadRecord[] }> {
  const resp = await fetch(
    `${API_BASE}/draft/chat/messages?draftId=${encodeURIComponent(draftId)}`,
    { headers: getAuthHeaders() },
  );
  if (!resp.ok) return { success: false, messages: [], uploads: [] };
  return resp.json();
}

/** DELETE /api/draft/chat/messages — clear conversation history */
export async function clearChatMessages(draftId: string): Promise<{ success: boolean }> {
  const resp = await fetch(
    `${API_BASE}/draft/chat/messages?draftId=${encodeURIComponent(draftId)}`,
    { method: "DELETE", headers: getAuthHeaders() },
  );
  return resp.json();
}

/** POST /api/draft/chat/upload — attach a file to chat for analysis */
export async function uploadChatFile(
  draftId: string,
  file: File,
): Promise<{ success: boolean; fileId?: string; fileName?: string; pageCount?: number; error?: string }> {
  const token = typeof window !== "undefined" ? localStorage.getItem("arber_token") : null;
  const fd = new FormData();
  fd.append("file", file);
  const resp = await fetch(
    `${API_BASE}/draft/chat/upload?draftId=${encodeURIComponent(draftId)}`,
    {
      method: "POST",
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: fd,
    },
  );
  return resp.json();
}

/** GET /api/draft/chat/upload/{file_id}/download — fetch chat-upload bytes (e.g. filled Excel) */
export async function downloadChatUpload(fileId: string, fileName?: string): Promise<void> {
  const token = typeof window !== "undefined" ? localStorage.getItem("arber_token") : null;
  const resp = await fetch(
    `${API_BASE}/draft/chat/upload/${encodeURIComponent(fileId)}/download`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} },
  );
  if (!resp.ok) throw new Error(`Download failed: HTTP ${resp.status}`);
  const blob = await resp.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName || "download";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** GET /api/draft/pdf-inserts — list PDF/image inserts registered for this draft */
export async function listPdfInserts(
  draftId: string,
): Promise<{ success: boolean; inserts: PdfInsert[] }> {
  const resp = await fetch(
    `${API_BASE}/draft/pdf-inserts?draftId=${encodeURIComponent(draftId)}`,
    { headers: getAuthHeaders() },
  );
  if (!resp.ok) return { success: false, inserts: [] };
  return resp.json();
}

/** POST /api/draft/pdf-inserts — register a PDF/image insert */
export async function createPdfInsert(payload: {
  draftId: string;
  sourceFileId: string;
  position: string;
  label?: string;
  sortOrder?: number;
}): Promise<{ success: boolean; id?: string; error?: string }> {
  const resp = await fetch(`${API_BASE}/draft/pdf-inserts`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  return resp.json();
}

/** DELETE /api/draft/pdf-inserts/{id} — remove a registered PDF insert */
export async function deletePdfInsert(insertId: string): Promise<{ success: boolean }> {
  const resp = await fetch(
    `${API_BASE}/draft/pdf-inserts/${encodeURIComponent(insertId)}`,
    { method: "DELETE", headers: getAuthHeaders() },
  );
  return resp.json();
}

/**
 * POST /api/draft/chat — stream the chat assistant response.
 * Yields each parsed SSE event in order until the server sends `{type:"done"}`.
 */
export async function* streamDraftChat(payload: {
  draftId: string;
  message: string;
  attachmentIds?: string[];
}): AsyncGenerator<ChatStreamEvent, void, void> {
  const resp = await fetch(`${API_BASE}/draft/chat`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  if (!resp.ok || !resp.body) {
    yield { type: "error", message: `HTTP ${resp.status}` };
    return;
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let nl: number;
    while ((nl = buffer.indexOf("\n\n")) !== -1) {
      const raw = buffer.slice(0, nl);
      buffer = buffer.slice(nl + 2);
      if (!raw.startsWith("data:")) continue;
      const json = raw.slice(5).trim();
      if (!json) continue;
      try {
        yield JSON.parse(json) as ChatStreamEvent;
      } catch (err) {
        console.warn("[chat-sse] parse error", err, json.slice(0, 80));
      }
    }
  }
}

// ============================================================================
// SUBCONTRACTORS — discovery + CRUD
// ============================================================================

export interface SubcontractorRecord {
  id: string;
  company: string;
  contactName?: string | null;
  contactEmail?: string | null;
  contactPhone?: string | null;
  website?: string | null;
  addressLine?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  source: "manual" | "usaspending_subaward" | "usaspending_prime" | "sam" | "google_places";
  uei?: string | null;
  cage?: string | null;
  naicsCodes?: string[];
  certifications?: string[];
  businessType?: string | null;
  samRegistered?: boolean | null;
  pastFederalAwardCount?: number;
  pastFederalAwardTotal?: number;
  lastFederalAwardDate?: string | null;
  trades?: string[];
  serviceRadiusMi?: number;
  insuranceStatus?: "verified" | "pending" | "expired" | "unknown";
  insuranceExpiresOn?: string | null;
  responseScore?: number;
  lastRespondedAt?: string | null;
  timesEmailed?: number;
  timesReplied?: number;
  timesQuoted?: number;
  preferred?: boolean;
  notes?: string | null;
  unsubscribed?: boolean;
  bounced?: boolean;
}

export interface DiscoveredSubItem {
  company: string;
  source: "usaspending_subaward" | "usaspending_prime" | "sam" | "google_places";
  source_external_id?: string | null;
  contact_name?: string | null;
  email?: string | null;
  phone?: string | null;
  website?: string | null;
  address_line?: string | null;
  city?: string | null;
  state?: string | null;
  zip?: string | null;
  uei?: string | null;
  cage?: string | null;
  naics_codes?: string[];
  certifications?: string[];
  business_type?: string | null;
  sam_registered?: boolean | null;
  past_federal_award_count?: number;
  past_federal_award_total?: number;
  last_federal_award_date?: string | null;
  discovery_payload?: Record<string, unknown>;
  relevance_score?: number;
  alreadyInNetwork?: boolean;
}

export interface DiscoverResponse {
  success: boolean;
  error?: string;
  subawards?: DiscoveredSubItem[];
  primes?: DiscoveredSubItem[];
  sam?: DiscoveredSubItem[];
  places?: DiscoveredSubItem[];
  merged?: DiscoveredSubItem[];
}

export async function listSubcontractors(): Promise<SubcontractorRecord[]> {
  const resp = await fetch(`${API_BASE}/subcontractors`, { headers: getAuthHeaders() });
  const data = await resp.json();
  return (data.subcontractors as SubcontractorRecord[]) || [];
}

export async function createSubcontractor(payload: Partial<SubcontractorRecord>): Promise<SubcontractorRecord | null> {
  const resp = await fetch(`${API_BASE}/subcontractors`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(payload),
  });
  const data = await resp.json();
  return data.success ? data.subcontractor : null;
}

export async function updateSubcontractor(id: string, patch: Partial<SubcontractorRecord>): Promise<SubcontractorRecord | null> {
  const resp = await fetch(`${API_BASE}/subcontractors/${id}`, {
    method: "PUT",
    headers: getAuthHeaders(),
    body: JSON.stringify(patch),
  });
  const data = await resp.json();
  return data.success ? data.subcontractor : null;
}

export async function deleteSubcontractor(id: string): Promise<boolean> {
  const resp = await fetch(`${API_BASE}/subcontractors/${id}`, {
    method: "DELETE",
    headers: getAuthHeaders(),
  });
  const data = await resp.json();
  return Boolean(data.success);
}

export type DiscoverSource = "subawards" | "primes" | "sam" | "places";

export interface DiscoverParams {
  naicsCodes: string[];
  state: string;
  city?: string;
  tradeKeyword?: string;
  monthsBack?: number;
  sources?: DiscoverSource[];   // omit/empty = all four
}

export async function discoverSubcontractors(params: DiscoverParams): Promise<DiscoverResponse> {
  const resp = await fetch(`${API_BASE}/subcontractors/discover`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(params),
  });
  return (await resp.json()) as DiscoverResponse;
}

export async function saveDiscoveredSubs(items: DiscoveredSubItem[]): Promise<{ savedCount: number; skippedDuplicates: number } | null> {
  const resp = await fetch(`${API_BASE}/subcontractors/save-batch`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ items }),
  });
  const data = await resp.json();
  return data.success ? { savedCount: data.savedCount || 0, skippedDuplicates: data.skippedDuplicates || 0 } : null;
}

// ============================================================================
// OUTREACH — settings + campaigns
// ============================================================================

export interface OutreachSettings {
  senderName?: string | null;
  senderEmail?: string | null;
  senderPhone?: string | null;
  senderTitle?: string | null;
  senderSignature?: string | null;
  sendgridVerifiedSender?: string | null;
  smtpHost?: string | null;
  smtpPort?: number | null;
  smtpUsername?: string | null;
  imapHost?: string | null;
  imapPort?: number | null;
  imapUsername?: string | null;
  alwaysPreviewFirst?: boolean;
  dailySendCap?: number;
  step2DelayDays?: number;
  step3DelayDays?: number;
  // Default cc / bcc applied to every outreach send (campaign + test + auto-reply)
  defaultCcEmails?: string[];
  defaultBccEmails?: string[];
  // Notify Arthur when a follow-up draft is queued
  notifyOnNewFollowup?: boolean;
  notifyEmail?: string | null;
  // Booleans indicating whether the encrypted secret is set (we never expose values)
  sendgrid_api_keySet?: boolean;
  smtp_passwordSet?: boolean;
  imap_passwordSet?: boolean;
  google_places_api_keySet?: boolean;
  sam_api_keySet?: boolean;
}

export type OutreachSettingsInput = Partial<OutreachSettings> & {
  // Plain-text fields used only when changing a secret. Send empty/undefined to leave unchanged.
  sendgrid_api_key?: string;
  smtp_password?: string;
  imap_password?: string;
  google_places_api_key?: string;
  sam_api_key?: string;
};

export interface SamKeyTestResult {
  ok: boolean;
  totalRecords?: number;
  code?: "invalid_key" | "rate_limited" | "unavailable" | "network" | "unknown";
  httpStatus?: number;
  message?: string;
}

/** Test a candidate SAM API key (or the stored one if no candidate). */
export async function testSamApiKey(candidate?: string): Promise<SamKeyTestResult> {
  const resp = await fetch(`${API_BASE}/settings/sam-key/test`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(candidate ? { key: candidate } : {}),
  });
  if (!resp.ok) {
    return { ok: false, code: "unknown", message: `HTTP ${resp.status}` };
  }
  return (await resp.json()) as SamKeyTestResult;
}

export interface SamKeyStatus {
  isSet: boolean;
  preview: string;
}

/** Whether a SAM key is configured + a masked preview. */
export async function getSamKeyStatus(): Promise<SamKeyStatus> {
  try {
    const resp = await fetch(`${API_BASE}/settings/sam-key`, { headers: getAuthHeaders() });
    if (!resp.ok) return { isSet: false, preview: "" };
    return (await resp.json()) as SamKeyStatus;
  } catch {
    return { isSet: false, preview: "" };
  }
}

export interface SamKeySaveResult {
  success: boolean;
  message?: string;
  code?: string;
}

/** Validate (against SAM.gov) then save a new SAM API key. Rejects bad keys. */
export async function saveSamApiKey(key: string): Promise<SamKeySaveResult> {
  try {
    const resp = await fetch(`${API_BASE}/settings/sam-key`, {
      method: "PUT",
      headers: getAuthHeaders(),
      body: JSON.stringify({ key }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) {
      return { success: false, message: data?.message || `Save failed (HTTP ${resp.status})` };
    }
    return data as SamKeySaveResult;
  } catch (e) {
    return { success: false, message: e instanceof Error ? e.message : "Network error saving key" };
  }
}

export async function getOutreachSettings(): Promise<OutreachSettings> {
  const resp = await fetch(`${API_BASE}/outreach/settings`, { headers: getAuthHeaders() });
  const data = await resp.json();
  return (data.settings || {}) as OutreachSettings;
}

export async function updateOutreachSettings(patch: OutreachSettingsInput): Promise<boolean> {
  const resp = await fetch(`${API_BASE}/outreach/settings`, {
    method: "PUT",
    headers: getAuthHeaders(),
    body: JSON.stringify(patch),
  });
  const data = await resp.json();
  return Boolean(data.success);
}

export async function outreachTestSend(to: string, opts?: { cc?: string[]; bcc?: string[] }): Promise<{ ok: boolean; provider?: string; error?: string }> {
  const resp = await fetch(`${API_BASE}/outreach/test-send`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ to, cc: opts?.cc, bcc: opts?.bcc }),
  });
  const data = await resp.json();
  return { ok: Boolean(data.success), provider: data.provider, error: data.error };
}

export interface OutreachCampaign {
  id: string;
  draftId?: string | null;
  opportunityNoticeId?: string | null;
  opportunityTitle?: string | null;
  opportunityAgency?: string | null;
  status: "draft" | "pending_approval" | "active" | "paused" | "closed";
  closedReason?: string | null;
  requiresApproval?: boolean;
  approvedAt?: string | null;
  scopeSummary?: string | null;
  tradeRequired?: string | null;
  locationCity?: string | null;
  locationState?: string | null;
  deadlineDate?: string | null;
  naicsCode?: string | null;
  step2DelayDays?: number;
  step3DelayDays?: number;
  ccEmails?: string[];
  bccEmails?: string[];
  createdAt?: string;
  closedAt?: string | null;
}

export interface CampaignRecipient {
  id: string;
  campaignId: string;
  subcontractorId: string;
  status: string;
  replyClassification?: string | null;
  replyExcerpt?: string | null;
  repliedAt?: string | null;
  currentStep?: number | null;
  nextSendAt?: string | null;
  personalNote?: string | null;
}

export interface CampaignDetailResponse {
  success: boolean;
  campaign: OutreachCampaign;
  recipients: CampaignRecipient[];
  subcontractors: Record<string, SubcontractorRecord>;
  emails: Array<{
    id: string;
    recipient_id: string;
    step: number;
    subject: string;
    sent_at: string;
    opened_at?: string | null;
    bounced_at?: string | null;
    provider: string;
  }>;
  timeline?: TimelineEvent[];
}

export type TimelineEvent =
  | {
      kind: "outbound";
      ts: string;
      subject?: string | null;
      fromEmail?: string | null;
      toEmail?: string | null;
      purpose?: "campaign" | "auto_reply" | "test" | string | null;
      recipientId?: string | null;
      subcontractorId?: string | null;
    }
  | {
      kind: "inbound";
      ts: string;
      classification?: string | null;
      replyExcerpt?: string | null;
      recipientId?: string | null;
      subcontractorId?: string | null;
      draftId?: string | null;
      draftStatus?: "pending" | "sent" | "dismissed" | string | null;
      draftSubject?: string | null;
    }
  | {
      kind: "draft";
      ts: string;
      draftId: string;
      draftStatus?: "pending" | "sent" | "dismissed" | string | null;
      draftSubject?: string | null;
      draftBody?: string | null;
      classification?: string | null;
      recipientId?: string | null;
      subcontractorId?: string | null;
      sentAt?: string | null;
    };

export async function listCampaigns(): Promise<OutreachCampaign[]> {
  const resp = await fetch(`${API_BASE}/outreach/campaigns`, { headers: getAuthHeaders() });
  const data = await resp.json();
  return (data.campaigns as OutreachCampaign[]) || [];
}

export async function getCampaign(id: string): Promise<CampaignDetailResponse | null> {
  const resp = await fetch(`${API_BASE}/outreach/campaigns/${id}`, { headers: getAuthHeaders() });
  const data = await resp.json();
  return data.success ? (data as CampaignDetailResponse) : null;
}

export interface CampaignCreateInput {
  draftId?: string;
  opportunityNoticeId?: string;
  opportunityTitle?: string;
  opportunityAgency?: string;
  scopeSummary?: string;
  tradeRequired?: string;
  locationCity?: string;
  locationState?: string;
  deadlineDate?: string;
  naicsCode?: string;
  step2DelayDays?: number;
  step3DelayDays?: number;
  ccEmails?: string[];
  bccEmails?: string[];
}

export async function createCampaign(input: CampaignCreateInput): Promise<OutreachCampaign> {
  const resp = await fetch(`${API_BASE}/outreach/campaigns`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(input),
  });
  if (resp.status === 401 || resp.status === 403) {
    throw new Error("Your session expired — please log out and log back in.");
  }
  let data: { success?: boolean; campaign?: OutreachCampaign; error?: string; detail?: string } = {};
  try { data = await resp.json(); } catch { /* non-JSON response */ }
  if (!resp.ok || !data.success || !data.campaign) {
    throw new Error(data.error || data.detail || `Create campaign failed (HTTP ${resp.status})`);
  }
  return data.campaign;
}

export interface MatchedSub extends SubcontractorRecord {
  matchScore: number;
  matchReasons: string[];
}

export async function matchCampaignSubs(campaignId: string, limit = 25): Promise<MatchedSub[]> {
  const resp = await fetch(`${API_BASE}/outreach/campaigns/${campaignId}/match`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ limit }),
  });
  const data = await resp.json();
  return data.success ? (data.matches as MatchedSub[]) : [];
}

export async function setCampaignRecipients(campaignId: string, subcontractorIds: string[]): Promise<number> {
  const resp = await fetch(`${API_BASE}/outreach/campaigns/${campaignId}/recipients`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ subcontractorIds }),
  });
  const data = await resp.json();
  return data.success ? (data.count || 0) : 0;
}

export interface LaunchCampaignResult {
  success: boolean;
  status: "active" | "pending_approval";
  reasons?: string[];
  previewStep1?: { subject: string; body: string; to: string; company: string };
  recipientCount?: number;
  sent?: number;
  skippedNoEmail?: number;
  failed?: number;
  error?: string;
}

export async function launchCampaign(campaignId: string, opts?: { bypassApproval?: boolean; predictedBid?: number }): Promise<LaunchCampaignResult> {
  const resp = await fetch(`${API_BASE}/outreach/campaigns/${campaignId}/launch`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(opts || {}),
  });
  const data = await resp.json();
  return data as LaunchCampaignResult;
}

export async function closeCampaign(campaignId: string, reason = "manual"): Promise<boolean> {
  const resp = await fetch(`${API_BASE}/outreach/campaigns/${campaignId}/close`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ reason }),
  });
  const data = await resp.json();
  return Boolean(data.success);
}

export async function generateOutreachBrief(input: {
  opportunityTitle?: string;
  opportunityAgency?: string;
  naicsCode?: string;
  tradeRequired?: string;
  locationCity?: string;
  locationState?: string;
  deadlineDate?: string;
  longScope?: string;
}): Promise<string | null> {
  const resp = await fetch(`${API_BASE}/outreach/generate-brief`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(input),
  });
  const data = await resp.json();
  return data.success ? (data.brief as string) : null;
}

// ============================================================================
// OUTREACH — AI-drafted follow-up replies (Pending Follow-ups inbox)
// ============================================================================

export interface FollowupDraft {
  id: string;
  classification: "interested" | "clarifying_question" | "quote_provided" | string;
  replyExcerpt?: string | null;
  campaignId?: string | null;
  campaignTitle?: string | null;
  noticeId?: string | null;
  tradeRequired?: string | null;
  deadlineDate?: string | null;
  recipientId?: string | null;
  subcontractorId?: string | null;
  subcontractorCompany?: string | null;
  subcontractorContactName?: string | null;
  subcontractorEmail?: string | null;
  suggestedSubject: string;
  suggestedBody: string;
  suggestedAttachmentIds?: string[];
  scopeSummary?: string | null;
  status: "pending" | "sent" | "dismissed";
  sentAt?: string | null;
  dismissedAt?: string | null;
  createdAt: string;
}

export interface FollowupAttachmentOption {
  id: string;
  source: "opportunity_attachment" | "certification";
  fileName?: string | null;
  fileType?: string | null;
  fileSize?: string | null;
  docType?: string | null;
}

export interface FollowupAttachmentOptions {
  opportunityDocs: FollowupAttachmentOption[];
  certifications: FollowupAttachmentOption[];
}

export async function listFollowupDrafts(status: "pending" | "sent" | "dismissed" | "all" = "pending"): Promise<{ drafts: FollowupDraft[]; pendingCount: number }> {
  const resp = await fetch(`${API_BASE}/outreach/followups?status=${encodeURIComponent(status)}`, { headers: getAuthHeaders() });
  const data = await resp.json();
  return { drafts: (data.drafts || []) as FollowupDraft[], pendingCount: data.pendingCount || 0 };
}

export async function getFollowupDraft(id: string): Promise<FollowupDraft | null> {
  const resp = await fetch(`${API_BASE}/outreach/followups/${id}`, { headers: getAuthHeaders() });
  const data = await resp.json();
  return data.success ? (data.draft as FollowupDraft) : null;
}

export async function getFollowupAttachmentOptions(id: string): Promise<FollowupAttachmentOptions | null> {
  const resp = await fetch(`${API_BASE}/outreach/followups/${id}/attachment-options`, { headers: getAuthHeaders() });
  const data = await resp.json();
  return data.success ? (data.options as FollowupAttachmentOptions) : null;
}

export interface SendFollowupInput {
  subject?: string;
  body?: string;
  attachments?: { source: string; refId: string }[];
  uploads?: { filename: string; base64: string; mimeType: string }[];
  cc?: string[];
  bcc?: string[];
}

export async function sendFollowupDraft(id: string, input: SendFollowupInput): Promise<{ success: boolean; provider?: string; attachments?: number; error?: string }> {
  const resp = await fetch(`${API_BASE}/outreach/followups/${id}/send`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify(input),
  });
  return await resp.json();
}

export async function dismissFollowupDraft(id: string): Promise<boolean> {
  const resp = await fetch(`${API_BASE}/outreach/followups/${id}/dismiss`, {
    method: "POST",
    headers: getAuthHeaders(),
  });
  const data = await resp.json();
  return Boolean(data.success);
}

// ============================================================================
// SF18 + AMENDMENT (cover-page attachments for the proposal PDF)
// ============================================================================
// Hits the DIRECT backend (bypassing Vercel) because the fills can be slow
// and Amendment PDFs can be up to 25 MB.

/** Fetch the bundled Amendment SF30 template (served as-is, no filling). */
export async function fetchAmendmentTemplate(): Promise<{
  success: boolean; pdfBase64?: string; fileName?: string; error?: string;
}> {
  const resp = await fetch(`${DIRECT_BACKEND_API_BASE}/draft/amendment-template`, {
    method: "GET",
    headers: getAuthHeaders(),
  });
  return await resp.json();
}

/** Fill the bundled blank SF18 template with draft data. */
export async function fillSF18(
  draftId: string,
  company?: { name?: string; address?: string; phone?: string },
): Promise<{ success: boolean; pdfBase64?: string; filled?: boolean; signatureBase64?: string;
             managerName?: string; jobTitle?: string; error?: string }> {
  const resp = await fetch(`${DIRECT_BACKEND_API_BASE}/draft/fill-sf18`, {
    method: "POST",
    headers: getAuthHeaders(),
    body: JSON.stringify({ draftId, company }),
  });
  return await resp.json();
}
