import { normalize } from "./normalize";
import type { DateParse, DateRange } from "./types";

export function localKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function day(now: Date, delta = 0): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + delta);
}

const periods = [
  /\b(today|todays|ngayong araw|araw\s+na\s+ito|ngayon|karong adlawa|adlawng\s+kini|karon)\b/g,
  /\b(yesterday|yesterdays|kahapon|gahapon)\b/g,
  /\b(this week|this weeks|ngayong linggo|karong semanaha)\b/g,
  /\b(last week|last weeks|nakaraang linggo|miaging semana)\b/g,
  /\b(last 7 days|past 7 days|nakaraang 7 araw|miaging 7 ka adlaw)\b/g,
  /\b(this month|this months|ngayong buwan(?:a)?|karong buwan(?:a)?|karong bulan(?:a)?)\b/g,
  /\b(last month|last months|nakaraang buwan(?:a)?|miaging buwan(?:a)?|miaging bulan(?:a)?)\b/g,
];
const months = [
  "january|enero", "february|pebrero", "march|marso", "april|abril", "may|mayo", "june|hunyo",
  "july|hulyo", "august|agosto", "september|setyembre", "october|oktubre", "november|nobyembre", "december|disyembre",
];
const monthPattern = new RegExp(`\\b(${months.join("|")})\\s+(\\d{4})\\b`, "g");

const allTimePattern = /\b(all[- ]?time|ever|since opening|sukad(?!\s+(?:sa\s+)?(?:pag[- ]?sugod|karong|miaging|karon|gahapon))|sa tanang? panahon|tanan panahon|lahat ng panahon)\b/g;

export const timeOfDayPattern = /\b(ganihang\s+buntag|karong\s+buntag(?:a)?|kaninang\s+umaga|ngayong\s+umaga|this\s+morning|yesterday\s+morning|karong\s+hapon|ngayong\s+hapon|this\s+afternoon|yesterday\s+afternoon|karong\s+gabii(?:a)?|kagabi|gabii|last\s+night|kaninang\s+gabi|tonight|ngayong\s+gabi|yesterday\s+evening|yesterday\s+night|evening|earlier\s+today|earlier|ganiha|kaganina)\b/gi;

export function stripDates(text: string): string {
  let rest = normalize(text)
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, " ")
    .replace(monthPattern, " ")
    .replace(allTimePattern, " ")
    .replace(timeOfDayPattern, " ")
    .replace(/\bnext\s+(?:week|month|year|semana|buwan|bulan|adlaw|araw)\b/g, " ");
  for (const re of periods) rest = rest.replace(re, " ");
  return rest.replace(/\s+/g, " ").trim();
}

export function parseDates(raw: string, now = new Date()): DateParse {
  const bad = (reason: string): DateParse => ({ kind: "clarification", explicit: true, reason });
  if (!raw || raw.length > 500 || /[\u0000-\u0008\u000b-\u001f]/.test(raw)) return bad("date");
  const text = normalize(raw);
  if (!Number.isFinite(now.getTime())) return bad("date");
  if (/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b|\b(tomorrow|bukas|ugma|forecast|hour|oras|year|taon|tuig|next\s+(?:week|month|year|semana|buwan|bulan|adlaw|araw)|susunod\s+na\s+(?:linggo|buwan|araw)|sunod\s+(?:semana|buwan|bulan|adlaw))\b/.test(text)) return bad("date");
  const today = localKey(now);
  const isAllTime = Boolean(text.match(allTimePattern));
  const found: DateRange[] = [];
  for (let index = 0; index < periods.length; index++) {
    if (!text.match(periods[index])) continue;
    if (index === 0) found.push({ from: today, to: today });
    if (index === 1) found.push({ from: localKey(day(now, -1)), to: localKey(day(now, -1)) });
    const mondayOffset = (now.getDay() + 6) % 7;
    if (index === 2) found.push({ from: localKey(day(now, -mondayOffset)), to: today });
    if (index === 3) found.push({ from: localKey(day(now, -mondayOffset - 7)), to: localKey(day(now, -mondayOffset - 1)) });
    if (index === 4) found.push({ from: localKey(day(now, -6)), to: today });
    if (index === 5) found.push({ from: localKey(new Date(now.getFullYear(), now.getMonth(), 1)), to: today });
    if (index === 6) found.push({ from: localKey(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: localKey(new Date(now.getFullYear(), now.getMonth(), 0)) });
  }
  const iso = text.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
  for (const key of iso) {
    const [y, m, d] = key.split("-").map(Number);
    if (y < 1900 || localKey(new Date(y, m - 1, d)) !== key || key > today) return bad("date");
  }
  if (iso.length > 2 || (iso.length === 2 && !/\b\d{4}-\d{2}-\d{2}\s+(to|through|hanggang|hangtod)\s+\d{4}-\d{2}-\d{2}\b/.test(text))) return bad("date");
  const firstIso = iso[0];
  if (firstIso) found.push({ from: firstIso, to: iso[iso.length - 1] ?? firstIso });
  for (const match of text.matchAll(monthPattern)) {
    const m = months.findIndex(names => names.split("|").includes(match[1]));
    const y = Number(match[2]);
    const from = localKey(new Date(y, m, 1));
    const end = localKey(new Date(y, m + 1, 0));
    if (y < 1900 || from > today) return bad("date");
    found.push({ from, to: end > today ? today : end });
  }
  let timeOfDay: DateRange["timeOfDay"] | undefined;
  if (/\b(ganihang\s+buntag|karong\s+buntag(?:a)?|kaninang\s+umaga|ngayong\s+umaga|this\s+morning|yesterday\s+morning)\b/i.test(text)) {
    timeOfDay = "morning";
  } else if (/\b(karong\s+hapon|ngayong\s+hapon|this\s+afternoon|yesterday\s+afternoon)\b/i.test(text)) {
    timeOfDay = "afternoon";
  } else if (/\b(karong\s+gabii(?:a)?|kagabi|gabii|last\s+night|kaninang\s+gabi|tonight|ngayong\s+gabi|yesterday\s+evening|yesterday\s+night|evening)\b/i.test(text)) {
    timeOfDay = "evening";
  } else if (/\b(earlier\s+today|earlier|ganiha|kaganina)\b/i.test(text)) {
    timeOfDay = "earlier";
  }
  if (timeOfDay) {
    if (timeOfDay === "evening" && !/\bkarong\s+gabii(?:a)?\b/i.test(text) && /\b(kagabi|gabii|last\s+night)\b/i.test(text)) {
      if (found.length === 0) {
        const yday = localKey(day(now, -1));
        found.push({ from: yday, to: yday, timeOfDay });
      } else {
        if (found[0].from !== found[0].to) return bad("date");
        found[0].timeOfDay = timeOfDay;
      }
    } else {
      if (found.length === 0) {
        found.push({ from: today, to: today, timeOfDay });
      } else {
        if (found[0].from !== found[0].to) return bad("date");
        found[0].timeOfDay = timeOfDay;
      }
    }
  }
  // Unsupported date syntax must not silently become today's figures.
  let remaining = stripDates(text)
    .replace(/\b(?:karon|nato|ta|gahapon|ganiha)\s+day\b/gi, " ")
    .replace(/\bday\b(?=\s*$)/gi, " ")
    .replace(/\b(?:aling|anong)\s+araw\b/gi, " ")
    .replace(/\baraw\s+(?:ang\s+)?(?:may\s+)?pinaka\w+/gi, " ")
    .replace(/\b(highest|best|peak|recorded|per|bawat|kada|matag)\s+(?:sales\s+)?(?:calendar\s+)?(days?|adlaw|araw)\b/gi, " ")
    .replace(/\b(days?|adlaw|araw)\s+(?:nga\s+|na\s+)?pinaka\w+/gi, " ")
    .replace(/\bpinaka\w+\s+(?:nga\s+)?(?:halin|benta)?\s*(?:nga\s+|na\s+)?(days?|adlaw|araw)\b/gi, " ")
    .replace(/\b(last|past|huling|ulihing)\s+(?:recorded\s+)?(?:payments?|repayments?|paid|pay|nibayad|nagbayad|bayad)\b/gi, " ")
    .replace(/\b(siya|niya|he|she)\s+last(?:\s+(?:nibayad|nagbayad|paid|pay))?\b/gi, " ");
  if (/\b(last|past|days?|araw|adlaw)\b|\b\d{4}-\d|\b\d{4}\b|\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)\b/.test(remaining)) return bad("date");
  if (new RegExp(`\\b(${months.join("|").replace("may|", "")})\\b`).test(remaining)) return bad("date");
  if (found.length > 1 || (found[0] && found[0].from > found[0].to)) return bad("date");
  if (isAllTime) {
    if (found.length > 0) return bad("date");
    return { kind: "ok", range: { from: "1970-01-01", to: today }, explicit: true, allTime: true };
  }
  return { kind: "ok", range: found[0] ?? { from: today, to: today }, explicit: found.length > 0 };
}

export function addDays(key: string, delta: number): string {
  const [y, m, d] = key.split("-").map(Number);
  return localKey(new Date(y, m - 1, d + delta));
}

export function daysInclusive(from: string, to: string): number {
  const utc = (k: string) => { const [y, m, d] = k.split("-").map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((utc(to) - utc(from)) / 86400000) + 1;
}

export function utcBounds(range: DateRange): [string, string] {
  const [y, m, d] = range.from.split("-").map(Number);
  const [ey, em, ed] = range.to.split("-").map(Number);
  return [
    new Date(y, m - 1, d, 0, 0, 0, 0).toISOString(),
    new Date(ey, em - 1, ed + 1, 0, 0, 0, 0).toISOString()
  ];
}

export function utcShiftBounds(dateStr: string, shift: NonNullable<DateRange["timeOfDay"]>): [string, string] {
  const [y, m, d] = dateStr.split("-").map(Number);
  const shiftHours: Record<NonNullable<DateRange["timeOfDay"]>, [number, number]> = {
    early_morning: [0, 6],
    morning: [6, 12],
    afternoon: [12, 18],
    evening: [18, 24],
    earlier: [0, 24]
  };
  const [startHour, endHour] = shiftHours[shift];
  const startUtc = new Date(y, m - 1, d, startHour, 0, 0, 0).toISOString();
  const endUtc = new Date(y, m - 1, d, endHour, 0, 0, 0).toISOString();
  return [startUtc, endUtc];
}

export function parseComparisonDates(raw: string, now = new Date()): { first: DateRange; second: DateRange } | null {
  if (!raw || raw.length > 500 || /[\u0000-\u0008\u000b-\u001f]/.test(raw)) return null;
  const text = normalize(raw);
  if (!Number.isFinite(now.getTime())) return null;
  if (/\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b|\b(tomorrow|bukas|ugma|forecast|hour|oras|year|taon|tuig|next\s+(?:week|month|year|semana|buwan|bulan|adlaw|araw)|susunod\s+na\s+(?:linggo|buwan|araw)|sunod\s+(?:semana|buwan|bulan|adlaw))\b/i.test(text)) {
    return null;
  }
  const today = localKey(now);
  const allIso = text.match(/\b\d{4}-\d{2}-\d{2}\b/g) ?? [];
  for (const key of allIso) {
    const [y, m, d] = key.split("-").map(Number);
    if (y < 1900 || localKey(new Date(y, m - 1, d)) !== key || key > today) return null;
  }
  if (/\b(last\s+\d+|past\s+\d+|\d+\s+(?:days?|araw|adlaw))\b/i.test(text)) {
    if (!/\b(last|past)\s+7\s+(?:days?|araw|ka\s+adlaw)\b/i.test(text)) return null;
  }
  const mondayOffset = (now.getDay() + 6) % 7;
  const defs: { re: RegExp; get: () => DateRange }[] = [
    { re: /\b(today|todays|ngayong araw|ngayon|karong adlawa|karon)\b/g, get: () => ({ from: today, to: today }) },
    { re: /\b(yesterday|yesterdays|kahapon|gahapon)\b/g, get: () => ({ from: localKey(day(now, -1)), to: localKey(day(now, -1)) }) },
    { re: /\b(this week|this weeks|ngayong linggo|karong semanaha)\b/g, get: () => ({ from: localKey(day(now, -mondayOffset)), to: today }) },
    { re: /\b(last week|last weeks|nakaraang linggo|miaging semana)\b/g, get: () => ({ from: localKey(day(now, -mondayOffset - 7)), to: localKey(day(now, -mondayOffset - 1)) }) },
    { re: /\b(last 7 days|past 7 days|nakaraang 7 araw|miaging 7 ka adlaw)\b/g, get: () => ({ from: localKey(day(now, -6)), to: today }) },
    { re: /\b(this month|this months|ngayong buwan(?:a)?|karong buwan(?:a)?|karong bulan(?:a)?)\b/g, get: () => ({ from: localKey(new Date(now.getFullYear(), now.getMonth(), 1)), to: today }) },
    { re: /\b(last month|last months|nakaraang buwan(?:a)?|miaging buwan(?:a)?|miaging bulan(?:a)?)\b/g, get: () => ({ from: localKey(new Date(now.getFullYear(), now.getMonth() - 1, 1)), to: localKey(new Date(now.getFullYear(), now.getMonth(), 0)) }) },
  ];
  const matches: { index: number; range: DateRange }[] = [];
  for (const def of defs) {
    for (const m of text.matchAll(def.re)) {
      if (m.index !== undefined) matches.push({ index: m.index, range: def.get() });
    }
  }
  for (const m of text.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)) {
    if (m.index !== undefined) {
      const key = m[0];
      matches.push({ index: m.index, range: { from: key, to: key } });
    }
  }
  matches.sort((a, b) => a.index - b.index);
  const hasCompareKeyword = /\b(vs|versus|kumpara|kaysa|kaysang|tandi|itandi|batok|compared\s+(?:to|with)?|compare|difference|diperensya|growth|decline)\b/i.test(text);
  if (matches.length === 2 && hasCompareKeyword) {
    return { first: matches[0].range, second: matches[1].range };
  }
  return null;
}
