/**
 * Bankr skill runners for the Blockchain IQ x402 API.
 *
 *  - morning-brief     — brief ($0.01): BTC/ETH/SOL/XRP snapshot + next-48h events + risk flags
 *  - event-risk-watch  — event-risk ($0.05): scheduled market-moving events, next N days
 *  - dashboard-digest — dashboard-panel ($0.03): one chart + the analyst's read
 *
 * The composed morning briefing runs all three in order and renders one
 * plain-language report. Total: $0.09 USDC on Base (3 calls, each capped).
 *
 * Spend control is double: each runner refuses a call whose catalogue price
 * is above the configured per-call cap BEFORE paying (strictly greater —
 * a price exactly equal to the cap is allowed), and the x402 client itself
 * refuses any payment above that cap. Settlement is gasless for the payer
 * (EIP-3009): the only cost of a call is its listed price.
 *
 * No secret is ever logged or printed here. Runners take a client object,
 * never a private key. Render functions never throw on an unexpected data
 * shape — missing fields render as "unavailable".
 */

import {
  createBlockchainIQClient,
  type BlockchainIQClient,
  type BlockchainIQClientConfig,
  callPaidResource,
} from "./client.js";
import type { PaymentProof } from "./payment.js";
import { API_BASE, BASE_URL, RESOURCE_BY_ID, buildPath } from "./resources.js";

/* -------------------------------------------------- Types -------------------------------------------------- */

export type SkillResult<T = unknown> = {
  skill: string;
  resource: string;
  priceUsd: number;
  data: T;
  payment?: PaymentProof;
};

export type BriefingSection = {
  title: string;
  body: string;
};

export type MorningBriefing = {
  sections: BriefingSection[];
  totalUsd: number;
  report: string;
  payments: PaymentProof[];
};

export type EventRiskWatchResult = SkillResult & {
  days: number;
  events: Array<Record<string, unknown>>;
};

export type DashboardDigestResult = SkillResult & {
  slug: string;
  panel: string;
};

/* -------------------------------------------------- Errors -------------------------------------------------- */

function noWalletError(skillName: string): Error {
  return new Error(
    `Skill "${skillName}" is a paid Blockchain IQ resource and needs a wallet. ` +
      `Pass { privateKey } (a 0x key for a wallet holding USDC on Base) to ` +
      `createBankrSkills. Free resources work without one.`,
  );
}

function overCapError(
  skillName: string,
  priceUsd: number,
  maxUsdPerCall: number,
): Error {
  return new Error(
    `Skill "${skillName}" costs $${priceUsd.toFixed(2)} per call, above the ` +
      `configured cap of $${maxUsdPerCall.toFixed(2)} per call. Raise ` +
      `maxUsdPerCall to use it.`,
  );
}

function guardPaid(
  client: BlockchainIQClient,
  skillName: string,
  priceUsd: number,
): void {
  if (!client.payFetch) throw noWalletError(skillName);
  // Defense in depth: never trust the cap to be a finite number. A
  // missing/non-numeric cap is treated as 0, i.e. every paid call refuses.
  // (createBlockchainIQClient always sets a numeric cap — default 0.05 —
  // but the guard must hold even if the client ever changes.)
  const cap =
    typeof client.maxUsdPerCall === "number" &&
    Number.isFinite(client.maxUsdPerCall)
      ? client.maxUsdPerCall
      : 0;
  // Strictly less: a price exactly equal to the cap is allowed.
  if (cap < priceUsd) {
    throw overCapError(skillName, priceUsd, cap);
  }
}

/* -------------------------------------------------- Small helpers -------------------------------------------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function firstString(
  record: Record<string, unknown>,
  keys: string[],
): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}

function firstNumber(
  record: Record<string, unknown>,
  keys: string[],
): number | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() !== "") {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
}

function formatUsd(value: number): string {
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatSignedPct(value: number): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(2)}%`;
}

/* -------------------------------------------------- Skill runners -------------------------------------------------- */

/**
 * Run the morning-brief skill: one parameter-free call to `brief` ($0.01).
 */
export async function runMorningBrief(
  client: BlockchainIQClient,
): Promise<SkillResult> {
  const priceUsd = 0.01;
  guardPaid(client, "morning-brief", priceUsd);
  const { data, payment } = await callPaidResource(
    client.payFetch as NonNullable<BlockchainIQClient["payFetch"]>,
    `${API_BASE}/brief`,
  );
  return { skill: "morning-brief", resource: "brief", priceUsd, data, payment };
}

export interface EventRiskWatchOptions {
  /** Days ahead to look, 1-90. Default 7. */
  days?: number;
  /** Minimum event importance, 1-3. Default 1 (everything). */
  minImportance?: 1 | 2 | 3;
}

/**
 * Run the event-risk-watch skill: scheduled market-moving events for the
 * next N days ($0.05). Only `?days=` is sent to the API; the importance
 * filter is applied client-side afterwards.
 */
export async function runEventRiskWatch(
  client: BlockchainIQClient,
  opts: EventRiskWatchOptions = {},
): Promise<EventRiskWatchResult> {
  const priceUsd = 0.05;
  guardPaid(client, "event-risk-watch", priceUsd);
  const days = opts.days ?? 7;
  const minImportance = opts.minImportance ?? 1;
  if (!Number.isInteger(days) || days < 1 || days > 90) {
    throw new Error(
      `event-risk-watch: days must be an integer between 1 and 90 (got ${String(opts.days)}).`,
    );
  }
  if (minImportance !== 1 && minImportance !== 2 && minImportance !== 3) {
    throw new Error(
      `event-risk-watch: minImportance must be 1, 2 or 3 (got ${String(opts.minImportance)}).`,
    );
  }
  const url = `${API_BASE}/event-risk?days=${days}`;
  const { data, payment } = await callPaidResource(
    client.payFetch as NonNullable<BlockchainIQClient["payFetch"]>,
    url,
  );
  // Normalise the payload to an events array.
  let rawEvents: unknown[] = [];
  if (Array.isArray(data)) {
    rawEvents = data;
  } else if (isRecord(data)) {
    rawEvents = asArray(data.events ?? data.data ?? data.items);
  }
  const events = rawEvents
    .filter((event): event is Record<string, unknown> => isRecord(event))
    .filter((event) => {
      const importance = firstNumber(event, ["importance"]);
      // Events without a numeric importance are kept.
      return importance === undefined || importance >= minImportance;
    });
  return {
    skill: "event-risk-watch",
    resource: "event-risk",
    priceUsd,
    days,
    events,
    data,
    payment,
  };
}

export interface DashboardDigestOptions {
  /** Dashboard slug, e.g. "bitcoin-network". Default "bitcoin-network". */
  slug?: string;
  /** Panel slug, e.g. "active-addresses". Default "active-addresses". */
  panel?: string;
}

/**
 * Run the dashboard-digest skill: one chart from a network dashboard plus
 * the analyst's read ($0.03).
 */
export async function runDashboardDigest(
  client: BlockchainIQClient,
  opts: DashboardDigestOptions = {},
): Promise<DashboardDigestResult> {
  const priceUsd = 0.03;
  guardPaid(client, "dashboard-digest", priceUsd);
  const slug =
    typeof opts.slug === "string" && opts.slug.length > 0
      ? opts.slug
      : "bitcoin-network";
  const panel =
    typeof opts.panel === "string" && opts.panel.length > 0
      ? opts.panel
      : "active-addresses";
  const resource = RESOURCE_BY_ID.get("dashboard-panel");
  if (!resource) {
    throw new Error(
      `Skill "dashboard-digest": resource "dashboard-panel" is missing from the catalogue.`,
    );
  }
  const path = buildPath(resource, { slug, panel });
  // buildPath returns the FULL path ("/api/x402/v1/dashboards/..."), so
  // join it to the site root, not to API_BASE (that would double the prefix).
  const { data, payment } = await callPaidResource(
    client.payFetch as NonNullable<BlockchainIQClient["payFetch"]>,
    `${BASE_URL}${path}`,
  );
  return {
    skill: "dashboard-digest",
    resource: "dashboard-panel",
    priceUsd,
    slug,
    panel,
    data,
    payment,
  };
}

/* -------------------------------------------------- Renderers -------------------------------------------------- */

/** Find a coin entry (object) for a symbol inside arbitrary brief data. */
function findCoinEntry(data: unknown, symbol: string): Record<string, unknown> | undefined {
  const want = symbol.toLowerCase();
  const matches = (record: Record<string, unknown>): boolean => {
    const sym = firstString(record, ["symbol", "name", "coin", "id"]);
    return sym !== undefined && sym.toLowerCase() === want;
  };
  if (isRecord(data)) {
    // Direct key: data.btc / data.BTC / data["BTC"] ...
    for (const [key, value] of Object.entries(data)) {
      if (key.toLowerCase() === want && isRecord(value)) return value;
    }
    // Nested arrays: data.prices / data.coins / data.assets ...
    for (const value of Object.values(data)) {
      for (const item of asArray(value)) {
        if (isRecord(item) && matches(item)) return item;
      }
    }
    if (matches(data)) return data;
  }
  for (const item of asArray(data)) {
    if (isRecord(item) && matches(item)) return item;
  }
  return undefined;
}

/** Render the brief payload as plain-language lines. Never throws. */
export function renderMorningBrief(result: SkillResult): string {
  const lines: string[] = [];
  for (const symbol of ["BTC", "ETH", "SOL", "XRP"]) {
    const entry = findCoinEntry(result.data, symbol);
    if (!entry) {
      lines.push(`${symbol}: unavailable`);
      continue;
    }
    const price = firstNumber(entry, ["price", "priceUsd", "value"]);
    const change = firstNumber(entry, [
      "change24h",
      "change24H",
      "pct24h",
      "change_24h",
      "24h",
    ]);
    const priceText = price === undefined ? "unavailable" : formatUsd(price);
    const changeText =
      change === undefined ? "" : ` (24h ${formatSignedPct(change)})`;
    lines.push(`${symbol}: ${priceText}${changeText}`);
  }
  // Next-48h events: look for an events array under a few likely keys.
  const eventTitles: string[] = [];
  if (isRecord(result.data)) {
    for (const key of ["events", "upcomingEvents", "scheduledEvents", "nextEvents"]) {
      for (const item of asArray(result.data[key]).slice(0, 3)) {
        if (isRecord(item)) {
          const title = firstString(item, ["title", "name"]);
          if (title) eventTitles.push(title);
        }
      }
      if (eventTitles.length > 0) break;
    }
  }
  lines.push(`Next 48h: ${eventTitles.length > 0 ? eventTitles.join("; ") : "none listed"}`);
  // Risk flags: array of strings under a few likely keys.
  const flags: string[] = [];
  if (isRecord(result.data)) {
    for (const key of ["riskFlags", "flags", "risks", "risk_flags"]) {
      for (const item of asArray(result.data[key]).slice(0, 3)) {
        if (typeof item === "string") flags.push(item);
        else if (isRecord(item)) {
          const text = firstString(item, ["text", "title", "message"]);
          if (text) flags.push(text);
        }
      }
      if (flags.length > 0) break;
    }
  }
  lines.push(`Risk flags: ${flags.length > 0 ? flags.join("; ") : "none listed"}`);
  return lines.join("\n");
}

/** Render the event-risk-watch payload as plain-language lines. Never throws. */
export function renderEventRiskWatch(result: EventRiskWatchResult): string {
  const lines: string[] = [
    `Events ahead (next ${result.days} days): ${result.events.length} event${result.events.length === 1 ? "" : "s"}`,
  ];
  const sorted = [...result.events].sort((a, b) => {
    const dateA = firstString(a, ["date", "time", "timestamp"]) ?? "";
    const dateB = firstString(b, ["date", "time", "timestamp"]) ?? "";
    return dateA.localeCompare(dateB);
  });
  for (const event of sorted.slice(0, 8)) {
    const date = firstString(event, ["date", "time", "timestamp"]) ?? "?";
    const title = firstString(event, ["title", "name"]) ?? "untitled";
    const importance = firstNumber(event, ["importance"]);
    lines.push(
      `${date} — ${title} (importance ${importance === undefined ? "?" : importance})`,
    );
  }
  const counts = { 1: 0, 2: 0, 3: 0 };
  for (const event of result.events) {
    const importance = firstNumber(event, ["importance"]);
    if (importance === 1 || importance === 2 || importance === 3) {
      counts[importance] += 1;
    }
  }
  lines.push(
    `Importance count: 1=${counts[1]}, 2=${counts[2]}, 3=${counts[3]}`,
  );
  return lines.join("\n");
}

/** Extract the panel object from dashboard-panel data (envelope-tolerant). */
function findPanel(data: unknown): Record<string, unknown> | undefined {
  if (isRecord(data)) {
    if (isRecord(data.panel)) return data.panel;
    if (isRecord(data.data) && isRecord(data.data.panel)) {
      return data.data.panel as Record<string, unknown>;
    }
    // The payload itself may already be the panel.
    if (typeof data.panelSlug === "string") return data;
  }
  return undefined;
}

/** Render the dashboard-digest payload as plain-language lines. Never throws. */
export function renderDashboardDigest(result: DashboardDigestResult): string {
  const lines: string[] = [
    `Dashboard: ${result.slug} / ${result.panel}`,
  ];
  const panel = findPanel(result.data);
  if (!panel) {
    lines.push("Chart data: unavailable");
    return lines.join("\n");
  }
  // Latest value: last point of the first series array.
  let latest: string | undefined;
  const panelData = panel.data;
  if (isRecord(panelData)) {
    for (const series of asArray(panelData.series)) {
      if (!isRecord(series)) continue;
      const points = asArray(series.points);
      const last = points[points.length - 1];
      if (isRecord(last)) {
        const value = firstNumber(last, ["v", "value"]);
        const time = firstString(last, ["t", "time", "date"]);
        if (value !== undefined) {
          latest = `${value.toLocaleString("en-US")}${time ? ` (as of ${time})` : ""}`;
        }
      }
      if (latest) break;
    }
  }
  lines.push(`Latest value: ${latest ?? "unavailable"}`);
  const read = firstString(panel, ["analyst_read", "analystRead", "read"]);
  lines.push(
    `Analyst read: ${read ? read.slice(0, 400) : "unavailable"}`,
  );
  return lines.join("\n");
}

/* -------------------------------------------------- Composed briefing -------------------------------------------------- */

export interface ComposeBriefingOptions {
  eventDays?: number;
  dashboardSlug?: string;
  dashboardPanel?: string;
}

/**
 * Run all three skills in order and compose one plain-language morning
 * report. Total paid: $0.09 USDC on Base (3 calls, each capped at $0.05).
 */
export async function composeMorningBriefing(
  client: BlockchainIQClient,
  opts: ComposeBriefingOptions = {},
): Promise<MorningBriefing> {
  const brief = await runMorningBrief(client);
  const events = await runEventRiskWatch(client, {
    days: opts.eventDays ?? 7,
  });
  const digest = await runDashboardDigest(client, {
    slug: opts.dashboardSlug,
    panel: opts.dashboardPanel,
  });
  const sections: BriefingSection[] = [
    { title: "1. Market brief ($0.01)", body: renderMorningBrief(brief) },
    { title: "2. Events to watch ($0.05)", body: renderEventRiskWatch(events) },
    { title: "3. Chart digest ($0.03)", body: renderDashboardDigest(digest) },
  ];
  const payments: PaymentProof[] = [];
  for (const result of [brief, events, digest]) {
    if (result.payment) payments.push(result.payment);
  }
  const txHashes = payments
    .map((payment) => payment.txHash)
    .filter((hash): hash is string => typeof hash === "string");
  const report = [
    "# Morning briefing (Blockchain IQ x402)",
    "",
    `## ${sections[0].title}`,
    sections[0].body,
    "",
    `## ${sections[1].title}`,
    sections[1].body,
    "",
    `## ${sections[2].title}`,
    sections[2].body,
    "",
    "---",
    "",
    "Total paid: $0.09 USDC on Base (3 calls, each capped at $0.05). " +
      `Settlement: gasless EIP-3009; tx hashes: ${txHashes.length > 0 ? txHashes.join(", ") : "none"}.`,
    "",
  ].join("\n");
  return { sections, totalUsd: 0.09, report, payments };
}

/* -------------------------------------------------- Factory -------------------------------------------------- */

export type BlockchainIQSkillsConfig = BlockchainIQClientConfig;

export interface BankrSkills {
  brief: () => Promise<SkillResult>;
  eventRisk: (opts?: EventRiskWatchOptions) => Promise<EventRiskWatchResult>;
  dashboard: (opts?: DashboardDigestOptions) => Promise<DashboardDigestResult>;
  briefing: (opts?: ComposeBriefingOptions) => Promise<MorningBriefing>;
  client: BlockchainIQClient;
}

/**
 * Build the three Blockchain IQ Bankr skills.
 *
 * @example
 * ```ts
 * import { createBankrSkills } from "blockchainiq-bankr-skills";
 *
 * const skills = createBankrSkills({
 *   privateKey: process.env.AGENT_PRIVATE_KEY, // omit for free calls only
 *   maxUsdPerCall: 0.05, // default; refuses any pricier single call
 * });
 *
 * const report = await skills.briefing();
 * console.log(report.report);
 * ```
 */
export function createBankrSkills(
  config: BlockchainIQSkillsConfig = {},
): BankrSkills {
  const client = createBlockchainIQClient(config);
  return {
    brief: () => runMorningBrief(client),
    eventRisk: (opts) => runEventRiskWatch(client, opts),
    dashboard: (opts) => runDashboardDigest(client, opts),
    briefing: (opts) => composeMorningBriefing(client, opts),
    client,
  };
}
