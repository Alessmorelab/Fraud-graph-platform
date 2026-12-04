import type { DecimalValue } from "../api/types";

const TIME_ZONE = "Asia/Shanghai";

const integerFormat = new Intl.NumberFormat("zh-CN");
const scoreFormat = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 3,
  maximumFractionDigits: 3,
});
const amountFormat = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
const dateTimeFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const minuteFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
const dateFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const clockFormat = new Intl.DateTimeFormat("zh-CN", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

export const toNumber = (value: DecimalValue | null | undefined): number => Number(value ?? 0);

export const formatInteger = (value: number): string => integerFormat.format(value);

export const formatScore = (value: number | null | undefined): string =>
  value === null || value === undefined ? "—" : scoreFormat.format(value);

export const formatAmount = (value: DecimalValue): string => amountFormat.format(toNumber(value));

export const formatPercent = (value: number | null | undefined, digits = 1): string =>
  value === null || value === undefined ? "—" : `${(value * 100).toFixed(digits)}%`;

export const formatDateTime = (value: string): string => dateTimeFormat.format(new Date(value));
export const formatMinute = (value: string): string => minuteFormat.format(new Date(value));
export const formatDate = (value: string): string => dateFormat.format(new Date(value));
export const formatClock = (value: string): string => clockFormat.format(new Date(value));

/** Large CNY totals: ¥1.23 亿 / ¥4.5 万. */
export function formatLargeAmount(value: DecimalValue, withSymbol = true): string {
  const number = toNumber(value);
  const sign = withSymbol ? "¥" : "";
  const magnitude = Math.abs(number);
  if (magnitude >= 1e12) return `${sign}${(number / 1e12).toFixed(2)} 万亿`;
  if (magnitude >= 1e8) return `${sign}${(number / 1e8).toFixed(2)} 亿`;
  if (magnitude >= 1e4) return `${sign}${(number / 1e4).toFixed(1)} 万`;
  return `${sign}${amountFormat.format(number)}`;
}

/** Compact amount for edge labels on dense graphs. */
export function formatCompactAmount(value: DecimalValue): string {
  const number = Math.abs(toNumber(value));
  if (number >= 1e8) return `${(number / 1e8).toFixed(number >= 1e10 ? 0 : 1)}亿`;
  if (number >= 1e4) return `${(number / 1e4).toFixed(number >= 1e6 ? 0 : 1)}万`;
  return integerFormat.format(Math.round(number));
}

export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds} 秒`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} 分钟`;
  if (seconds < 86400) return `${(seconds / 3600).toFixed(1)} 小时`;
  return `${(seconds / 86400).toFixed(1)} 天`;
}

/** Shorten long opaque IDs for graph labels while keeping both ends visible. */
export function shortId(value: string, max = 12): string {
  return value.length > max ? `${value.slice(0, 5)}…${value.slice(-4)}` : value;
}

export function shortHash(value: string): string {
  return value.length > 24 ? `${value.slice(0, 12)}…${value.slice(-8)}` : value;
}
