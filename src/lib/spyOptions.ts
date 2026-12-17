/**
 * Tape Trader daily log.
 *
 * `public/spy-options-daily.json` is overwritten once per trading day after
 * the close by an external script (GitHub contents API). Fetched at runtime
 * from the Pages base path so that overwrite needs no site rebuild.
 * The hourly market-data job writes only `public/market-data.json`.
 *
 * The parsed account is always the ••8542 mask. Order ids and longer
 * account numbers in free-text fields are dropped before render.
 */

export type TapeAction = "buy" | "sell";
export type TapeOptionType = "call" | "put";

export interface TapeTrade {
  time: string;
  action: TapeAction;
  type: TapeOptionType;
  expiry: string;
  strike: number;
  qty: number;
  fill: number;
  exitReason: string | null;
  pnl: number | null;
}

export interface TapeDay {
  date: string;
  realizedPnl: number;
  wins: number;
  losses: number;
  endingBuyingPower: number | null;
  note: string | null;
  trades: TapeTrade[];
}

export interface TapeMonthToDate {
  realizedPnl: number;
  trades: number;
  wins: number;
  losses: number;
}

export interface SpyOptionsDaily {
  updatedAt: string;
  /** Always the public mask. Never a full account number. */
  account: "••8542";
  strategy: string;
  monthToDate: TapeMonthToDate;
  days: TapeDay[];
}

const ACCOUNT_MASK = "••8542" as const;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const UUID =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\b/gi;
const LONG_DIGITS = /\d{8,}/g;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finiteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function nullableNumber(value: unknown): number | null | undefined {
  if (value == null) return null;
  return finiteNumber(value);
}

function requiredString(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

/** Drop UUIDs and 8+ digit runs (order ids, full account numbers). */
export function redactFreeText(value: string | null): string | null {
  if (value == null) return null;
  const cleaned = value
    .replace(UUID, "")
    .replace(LONG_DIGITS, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  return cleaned.length > 0 ? cleaned : null;
}

function nullableText(value: unknown): string | null | undefined {
  if (value == null) return null;
  if (typeof value !== "string") return undefined;
  return redactFreeText(value);
}

function parseTrade(value: unknown): TapeTrade | null {
  if (!isRecord(value)) return null;
  const time = requiredString(value.time);
  const action = requiredString(value.action);
  const type = requiredString(value.type);
  const expiry = requiredString(value.expiry);
  const strike = finiteNumber(value.strike);
  const qty = finiteNumber(value.qty);
  const fill = finiteNumber(value.fill);
  const exitReason = nullableText(value.exitReason);
  const pnl = nullableNumber(value.pnl);
  if (!time || !HHMM.test(time)) return null;
  if (action !== "buy" && action !== "sell") return null;
  if (type !== "call" && type !== "put") return null;
  if (!expiry || !ISO_DATE.test(expiry)) return null;
  if (strike == null || qty == null || fill == null) return null;
  if (exitReason === undefined || pnl === undefined) return null;
  return { time, action, type, expiry, strike, qty, fill, exitReason, pnl };
}

function parseDay(value: unknown): TapeDay | null {
  if (!isRecord(value)) return null;
  const date = requiredString(value.date);
  const realizedPnl = finiteNumber(value.realizedPnl);
  const wins = finiteNumber(value.wins);
  const losses = finiteNumber(value.losses);
  const endingBuyingPower = nullableNumber(value.endingBuyingPower);
  const note = nullableText(value.note);
  if (!date || !ISO_DATE.test(date)) return null;
  if (realizedPnl == null || wins == null || losses == null) return null;
  if (endingBuyingPower === undefined || note === undefined) return null;
  if (!Array.isArray(value.trades)) return null;
  const trades: TapeTrade[] = [];
  for (const trade of value.trades) {
    const parsed = parseTrade(trade);
    if (!parsed) return null;
    trades.push(parsed);
  }
  trades.sort((a, b) => a.time.localeCompare(b.time));
  return { date, realizedPnl, wins, losses, endingBuyingPower, note, trades };
}

/** Returns null when the payload does not match the daily-file schema. */
export function parseSpyOptionsDaily(data: unknown): SpyOptionsDaily | null {
  if (!isRecord(data)) return null;
  const updatedAt = requiredString(data.updatedAt);
  const account = requiredString(data.account);
  const strategy = requiredString(data.strategy);
  if (!updatedAt || !account || !strategy) return null;
  if (Number.isNaN(Date.parse(updatedAt))) return null;
  if (!isRecord(data.monthToDate) || !Array.isArray(data.days)) return null;

  const month = data.monthToDate;
  const realizedPnl = finiteNumber(month.realizedPnl);
  const trades = finiteNumber(month.trades);
  const wins = finiteNumber(month.wins);
  const losses = finiteNumber(month.losses);
  if (realizedPnl == null || trades == null || wins == null || losses == null) {
    return null;
  }

  const days: TapeDay[] = [];
  for (const day of data.days) {
    const parsed = parseDay(day);
    if (!parsed) return null;
    days.push(parsed);
  }

  return {
    updatedAt,
    account: ACCOUNT_MASK,
    strategy,
    monthToDate: { realizedPnl, trades, wins, losses },
    days,
  };
}

/**
 * Closed Tape Trader P&L to add to equity-book cash.
 * `monthToDate.realizedPnl` is the running total the daily publish keeps.
 * The session list is used when it is ahead of that total, so a newly
 * logged day is not dropped, and a day list that is only a window does
 * not replace a larger published total.
 */
export function cumulativeRealizedPnl(book: SpyOptionsDaily | null): number {
  if (!book) return 0;
  const fromDays = book.days.reduce((sum, day) => sum + day.realizedPnl, 0);
  const published = book.monthToDate.realizedPnl;
  if (fromDays === 0 || published === 0) return published || fromDays;
  if (Math.sign(fromDays) !== Math.sign(published)) return fromDays;
  return Math.abs(published) >= Math.abs(fromDays) ? published : fromDays;
}

function dailyFileUrl(): string {
  const base = import.meta.env?.BASE_URL ?? "/agentic-trader/";
  return `${base}spy-options-daily.json`;
}

export async function fetchSpyOptionsDaily(): Promise<SpyOptionsDaily | null> {
  try {
    const url = `${dailyFileUrl()}?t=${Date.now()}`;
    const res = await fetch(url, { cache: "no-cache" });
    if (!res.ok) return null;
    return parseSpyOptionsDaily(await res.json());
  } catch {
    return null;
  }
}
