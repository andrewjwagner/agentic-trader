import { useEffect, useState } from "react";
import { formatMoney } from "../lib/format";
import {
  fetchSpyOptionsDaily,
  type SpyOptionsDaily,
  type TapeDay,
  type TapeTrade,
} from "../lib/spyOptions";

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
] as const;

type LoadState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; book: SpyOptionsDaily };

function pnlClass(n: number): string {
  if (n > 0) return "pos";
  if (n < 0) return "neg";
  return "";
}

function formatSessionDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  const weekday = WEEKDAYS[utc.getUTCDay()];
  const mon = MONTHS[month - 1] ?? match[2];
  return `${weekday} ${mon} ${day}`;
}

function formatExpiry(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  return `${match[2]}/${match[3]}`;
}

function formatStrike(n: number): string {
  return Number.isInteger(n) ? n.toFixed(0) : n.toFixed(2);
}

function formatQty(n: number): string {
  return Number.isInteger(n) ? n.toFixed(0) : n.toFixed(2);
}

function formatUpdatedAt(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function TradeTable({ trades }: { trades: TapeTrade[] }) {
  return (
    <div className="tape-trades-scroll">
      <table className="tape-trades">
        <thead>
          <tr>
            <th>Time</th>
            <th>Side</th>
            <th>Contract</th>
            <th className="num">Qty</th>
            <th className="num">Fill</th>
            <th>Exit</th>
            <th className="num">P&amp;L</th>
          </tr>
        </thead>
        <tbody>
          {trades.map((trade, index) => (
            <tr key={`${trade.time}-${trade.action}-${trade.strike}-${index}`}>
              <td>{trade.time}</td>
              <td className="tape-side">{trade.action}</td>
              <td>
                {formatStrike(trade.strike)}
                {trade.type === "call" ? "C" : "P"} {formatExpiry(trade.expiry)}
              </td>
              <td className="num">{formatQty(trade.qty)}</td>
              <td className="num">{formatMoney(trade.fill)}</td>
              <td>{trade.exitReason ?? "—"}</td>
              <td className="num">
                {trade.pnl == null ? (
                  "—"
                ) : (
                  <span className={`delta ${pnlClass(trade.pnl)}`}>
                    {formatMoney(trade.pnl)}
                  </span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DayRows({ day }: { day: TapeDay }) {
  return (
    <>
      <tr>
        <td>
          <span className="sym">{formatSessionDate(day.date)}</span>
          <span className="sym-name">{day.date}</span>
        </td>
        <td className="num">
          <span className={`delta ${pnlClass(day.realizedPnl)}`}>
            {formatMoney(day.realizedPnl)}
          </span>
        </td>
        <td className="num">{day.wins}</td>
        <td className="num">{day.losses}</td>
        <td className="num">
          {day.endingBuyingPower == null ? "—" : formatMoney(day.endingBuyingPower)}
        </td>
        <td className="tape-note">{day.note ?? "—"}</td>
      </tr>
      {day.trades.length > 0 ? (
        <tr className="tape-trades-row">
          <td colSpan={6}>
            <TradeTable trades={day.trades} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

export function TapeResults() {
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const book = await fetchSpyOptionsDaily();
      if (cancelled) return;
      setState(book ? { status: "ready", book } : { status: "error" });
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (state.status === "loading") {
    return (
      <div className="stat-row cols-4" aria-busy="true">
        {["MTD realized", "Trades", "Wins", "Losses"].map((label) => (
          <div className="stat" key={label}>
            <p className="stat-label">{label}</p>
            <p className="stat-value">
              <span className="skeleton" />
            </p>
          </div>
        ))}
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <p className="tape-empty" role="status">
        <strong>Daily results unavailable.</strong>
        The results file did not load. Month-to-date figures appear here after
        the next successful read.
      </p>
    );
  }

  const { book } = state;
  const { monthToDate } = book;
  const days = [...book.days].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
      <div className="stat-row cols-4">
        <div className="stat">
          <p className="stat-label">MTD realized</p>
          <p className={`stat-value ${pnlClass(monthToDate.realizedPnl)}`}>
            {formatMoney(monthToDate.realizedPnl)}
          </p>
          <p className="stat-meta">Closed P&amp;L, this month</p>
        </div>
        <div className="stat">
          <p className="stat-label">Trades</p>
          <p className="stat-value">{monthToDate.trades}</p>
          <p className="stat-meta">Month to date</p>
        </div>
        <div className="stat">
          <p className="stat-label">Wins</p>
          <p className={`stat-value ${monthToDate.wins > 0 ? "pos" : ""}`}>
            {monthToDate.wins}
          </p>
          <p className="stat-meta">Closed winners</p>
        </div>
        <div className="stat">
          <p className="stat-label">Losses</p>
          <p className={`stat-value ${monthToDate.losses > 0 ? "neg" : ""}`}>
            {monthToDate.losses}
          </p>
          <p className="stat-meta">Closed losers</p>
        </div>
      </div>

      <p className="tape-meta">
        {book.account} · {book.strategy} · Updated {formatUpdatedAt(book.updatedAt)} ET
      </p>

      {days.length === 0 ? (
        <div className="tape-empty" role="status">
          <strong>No trades yet.</strong>
          First session Thu 12/17/2026. After that close, realized P&amp;L, wins,
          losses, ending buying power, and fills show up here.
        </div>
      ) : (
        <div className="table-wrap tape-days">
          <table className="book">
            <thead>
              <tr>
                <th>Date</th>
                <th className="num">Realized</th>
                <th className="num">Wins</th>
                <th className="num">Losses</th>
                <th className="num">Buying power</th>
                <th>Note</th>
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <DayRows key={day.date} day={day} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
