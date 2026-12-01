import type { ActionItemDTO, Priority } from "../types";

export const DEFAULT_DURATION = 30;
export const SNAP_MINUTES = 15;
export const DAY_START_HOUR = 6;
export const DAY_END_HOUR = 23;
export const HOUR_PX = 64;
export const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];

const DAY_SECS = 86_400;
const RANK: Record<Priority, number> = { urgent: 0, high: 1, medium: 2, low: 3 };

/** Ascending compare where a missing value sorts last (and two missing values tie). */
const asc = (a = Infinity, b = Infinity) => (a === b ? 0 : a < b ? -1 : 1);

/** Priority first, then the hand-set order, then the nearest due date. */
export const byPriority = (a: ActionItemDTO, b: ActionItemDTO) =>
  RANK[a.priority] - RANK[b.priority] || asc(a.sortOrder, b.sortOrder) || asc(a.dueDate, b.dueDate);

/** Local midnight (unix seconds) of the day containing `ts`. */
export function dayStart(ts: number): number {
  const d = new Date(ts * 1000);
  d.setHours(0, 0, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

/** Adds whole calendar days, staying correct across DST changes. */
export function addDays(ts: number, days: number): number {
  const d = new Date(ts * 1000);
  d.setDate(d.getDate() + days);
  return Math.floor(d.getTime() / 1000);
}

/** Monday 00:00 of the week containing `ts`. */
export function weekStart(ts: number): number {
  const start = dayStart(ts);
  const dow = (new Date(start * 1000).getDay() + 6) % 7;
  return addDays(start, -dow);
}

export const sameDay = (a: number, b: number) => dayStart(a) === dayStart(b);

/** Converts a y offset in the timeline into a snapped start time on `day`. */
export function minuteAtOffset(y: number): number {
  const raw = DAY_START_HOUR * 60 + (y / HOUR_PX) * 60;
  const snapped = Math.round(raw / SNAP_MINUTES) * SNAP_MINUTES;
  return Math.min(Math.max(snapped, DAY_START_HOUR * 60), DAY_END_HOUR * 60 - SNAP_MINUTES);
}

export function atMinute(day: number, minuteOfDay: number): number {
  const d = new Date(dayStart(day) * 1000);
  d.setHours(0, minuteOfDay, 0, 0);
  return Math.floor(d.getTime() / 1000);
}

export function minuteOfDay(ts: number): number {
  const d = new Date(ts * 1000);
  return d.getHours() * 60 + d.getMinutes();
}

export const durationOf = (t: ActionItemDTO) => t.durationMinutes ?? DEFAULT_DURATION;

export interface PlacedBlock {
  task: ActionItemDTO;
  top: number;
  height: number;
  lane: number;
  lanes: number;
}

/**
 * Positions the day's scheduled tasks on the timeline. Overlapping tasks share
 * the width in side-by-side lanes.
 */
export function layoutDay(tasks: ActionItemDTO[], day: number): PlacedBlock[] {
  const items = tasks
    .filter((t) => t.scheduledStart !== undefined && sameDay(t.scheduledStart, day))
    .map((t) => {
      const start = minuteOfDay(t.scheduledStart!);
      return { task: t, start, end: start + durationOf(t) };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const placed: PlacedBlock[] = [];
  let cluster: { item: (typeof items)[number]; lane: number }[] = [];
  let clusterEnd = -1;

  const flush = () => {
    const lanes = Math.max(1, ...cluster.map((c) => c.lane + 1));
    for (const { item, lane } of cluster) {
      const top = ((item.start - DAY_START_HOUR * 60) / 60) * HOUR_PX;
      const height = Math.max((durationOf(item.task) / 60) * HOUR_PX, 22);
      placed.push({ task: item.task, top, height, lane, lanes });
    }
    cluster = [];
  };

  for (const item of items) {
    if (item.start >= clusterEnd) {
      flush();
      clusterEnd = -1;
    }
    const busy = new Set(cluster.filter((c) => c.item.end > item.start).map((c) => c.lane));
    let lane = 0;
    while (busy.has(lane)) lane++;
    cluster.push({ item, lane });
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  flush();
  return placed;
}

/** Minutes planned on `day` across scheduled, open tasks. */
export function plannedMinutes(tasks: ActionItemDTO[], day: number): number {
  return tasks
    .filter(
      (t) => !t.isCompleted && t.scheduledStart !== undefined && sameDay(t.scheduledStart, day),
    )
    .reduce((sum, t) => sum + durationOf(t), 0);
}

export function formatDuration(min: number): string {
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export interface ParsedQuickAdd {
  title: string;
  priority?: Priority;
  durationMinutes?: number;
  /** Unix seconds, from a phrase like "Friday 2pm" or "tomorrow". */
  dueDate?: number;
}

const WEEKDAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const TIME_RE = /\b(\d{1,2})(?::(\d{2}))?\s?(am|pm)\b|\b([01]?\d|2[0-3]):([0-5]\d)\b/i;
const DAY_RE =
  /\b(today|tonight|tomorrow|tmrw|mon(?:day)?|tue(?:s|sday)?|wed(?:nesday)?|thu(?:rs|rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/i;

/**
 * Natural-language due date: "Friday 2pm", "tomorrow", "today 14:30", "at 5pm".
 * A day with no time defaults to 09:00; a time with no day means today, or
 * tomorrow when that time has already passed. Returns the text with the phrase
 * removed.
 */
export function parseWhen(input: string, now: Date): { text: string; ts?: number } {
  let text = input;
  const day = DAY_RE.exec(text);
  const time = TIME_RE.exec(text);
  if (!day && !time) return { text: input };

  let hour = 9;
  let minute = 0;
  if (time) {
    if (time[3]) {
      hour = parseInt(time[1]!, 10) % 12;
      if (time[3].toLowerCase() === "pm") hour += 12;
      minute = time[2] ? parseInt(time[2], 10) : 0;
      if (parseInt(time[1]!, 10) > 12 || parseInt(time[1]!, 10) === 0) return { text: input };
    } else {
      hour = parseInt(time[4]!, 10);
      minute = parseInt(time[5]!, 10);
    }
  }

  const due = new Date(now);
  due.setHours(hour, minute, 0, 0);
  if (day) {
    const word = day[1]!.toLowerCase();
    if (word === "tomorrow" || word === "tmrw") {
      due.setDate(due.getDate() + 1);
    } else if (word === "tonight") {
      if (!time) due.setHours(20, 0, 0, 0);
    } else if (word !== "today") {
      const target = WEEKDAYS.indexOf(word.slice(0, 3));
      let diff = (target - now.getDay() + 7) % 7;
      if (diff === 0 && due.getTime() <= now.getTime()) diff = 7;
      due.setDate(due.getDate() + diff);
    }
  } else if (due.getTime() <= now.getTime()) {
    due.setDate(due.getDate() + 1);
  }

  // Remove the matched phrases plus a dangling "at"/"by"/"on" before them.
  for (const m of [time, day]) if (m) text = text.replace(m[0], " ");
  text = text
    .replace(/\b(at|by|on)\s*(?=\s|$)/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return { text, ts: Math.floor(due.getTime() / 1000) };
}

/**
 * Quick-add shorthand: `!urgent` `!high` `!low` set priority, `30m` / `1h` / `1.5h`
 * set the estimate. Everything else is the title.
 */
export function parseQuickAdd(input: string, now?: Date): ParsedQuickAdd {
  let priority: Priority | undefined;
  let durationMinutes: number | undefined;
  const when = now ? parseWhen(input, now) : { text: input, ts: undefined };
  const rest = when.text
    .split(/\s+/)
    .filter((tok) => {
      const p = tok.match(/^!(urgent|high|medium|low)$/i);
      if (p) {
        priority = p[1]!.toLowerCase() as Priority;
        return false;
      }
      const d = tok.match(/^(\d+(?:\.\d+)?)(m|min|h|hr)$/i);
      if (d) {
        const n = parseFloat(d[1]!);
        const mins = /^h/i.test(d[2]!) ? n * 60 : n;
        if (mins >= 5 && mins <= 720) {
          durationMinutes = Math.round(mins / 5) * 5;
          return false;
        }
      }
      return true;
    })
    .join(" ")
    .trim();
  return { title: rest, priority, durationMinutes, dueDate: when.ts };
}

export const DAY_SECONDS = DAY_SECS;
