import { ICS_MAX_LINE_OCTETS, ICS_SLUG_MAX_LENGTH } from '../constants/config';
import type { EventInput, EventPlan, ScheduleItem } from '../types/planner';
import { parseTimeToMinutes } from '../validators/planValidator';

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const utf8Encoder = new TextEncoder();

function extractCompactDate(dateStr: string): string | null {
  const match = DATE_PATTERN.exec(dateStr.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = new Date(Date.UTC(year, month - 1, day));
  if (
    utc.getUTCFullYear() !== year ||
    utc.getUTCMonth() !== month - 1 ||
    utc.getUTCDate() !== day
  ) {
    return null;
  }
  return `${match[1]}${match[2]}${match[3]}`;
}

function formatIcsTime(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return `${String(hours).padStart(2, '0')}${String(mins).padStart(2, '0')}00`;
}

function formatUtcTimestamp(date: Date): string {
  const yyyy = date.getUTCFullYear();
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const min = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${yyyy}${mm}${dd}T${hh}${min}${ss}Z`;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

function foldIcsLine(line: string): string {
  if (utf8Encoder.encode(line).byteLength <= ICS_MAX_LINE_OCTETS) {
    return line;
  }

  const chunks: string[] = [];
  let current = '';
  let currentBytes = 0;
  const limit = ICS_MAX_LINE_OCTETS;

  for (const char of line) {
    const charBytes = utf8Encoder.encode(char).byteLength;
    if (currentBytes + charBytes > limit && current.length > 0) {
      chunks.push(current);
      current = ` ${char}`;
      currentBytes = 1 + charBytes;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }

  if (current.length > 0) {
    chunks.push(current);
  }

  return chunks.join('\r\n');
}

function toSafeSlug(value: string, fallback: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, ICS_SLUG_MAX_LENGTH) || fallback
  );
}

/**
 * Generates an RFC 5545 .ics calendar document from an EventPlan schedule and EventInput date.
 *
 * @param plan Verified or candidate event plan.
 * @param input Event brief containing date and eventType.
 * @returns CRLF-delimited, line-folded RFC 5545 VCALENDAR string.
 */
export function generateIcsContent(plan: EventPlan, input: EventInput): string {
  const dateCompact = extractCompactDate(input.date);
  const dtStamp = formatUtcTimestamp(new Date());
  const eventSlug = toSafeSlug(input.eventType, 'event');

  const rawLines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//TrioPlan//Event Planner//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(input.eventType.trim() || 'TrioPlan Event')}`,
  ];

  if (dateCompact) {
    const validSorted: Array<{
      item: ScheduleItem;
      idx: number;
      startMin: number;
      endMin: number;
    }> = [];

    plan.schedule.forEach((item, idx) => {
      const startMin = parseTimeToMinutes(item.startTime);
      const endMin = parseTimeToMinutes(item.endTime);
      if (startMin !== null && endMin !== null && endMin > startMin) {
        validSorted.push({ item, idx, startMin, endMin });
      }
    });

    validSorted.sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin || a.idx - b.idx);

    validSorted.forEach(({ item, idx, startMin, endMin }) => {
      const safeId = toSafeSlug(item.id, `slot-${idx}`);
      const descParts: string[] = [`Event: ${input.eventType}`];
      if (item.owner.trim()) {
        descParts.push(`Owner: ${item.owner.trim()}`);
      }
      if (item.notes.trim()) {
        descParts.push(`Notes: ${item.notes.trim()}`);
      }

      rawLines.push(
        'BEGIN:VEVENT',
        `UID:${eventSlug}-${dateCompact}-${safeId}-${idx}@trioplan.app`,
        `DTSTAMP:${dtStamp}`,
        `DTSTART:${dateCompact}T${formatIcsTime(startMin)}`,
        `DTEND:${dateCompact}T${formatIcsTime(endMin)}`,
        `SUMMARY:${escapeIcsText(item.title.trim() || input.eventType.trim() || 'Event Slot')}`,
        `LOCATION:${escapeIcsText(item.location.trim() || 'TBD')}`,
        `DESCRIPTION:${escapeIcsText(descParts.join('\n'))}`,
        'END:VEVENT'
      );
    });
  }

  rawLines.push('END:VCALENDAR');

  return `${rawLines.map(foldIcsLine).join('\r\n')}\r\n`;
}
