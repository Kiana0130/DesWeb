import { randomBytes } from 'node:crypto';

export const OPERATIONAL_TIMEZONE = 'Asia/Makassar';

const makassarDateFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: OPERATIONAL_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/**
 * Mengembalikan tanggal kalender operasional dalam format YYYY-MM-DD (zona Asia/Makassar / WITA).
 */
export function getMakassarDateKey(date: Date): string {
  return makassarDateFormatter.format(date);
}

/**
 * Memeriksa apakah dua timestamp berada pada hari kalender operasional Asia/Makassar yang sama.
 */
export function isSameMakassarOperationalDay(a: Date, b: Date): boolean {
  return getMakassarDateKey(a) === getMakassarDateKey(b);
}

/**
 * Menghasilkan nomor dokumen unik yang mudah dibaca (berbasis tanggal WITA + 6 karakter acak).
 */
export function generateDocumentNumber(prefix: string, now: Date = new Date()): string {
  const datePart = getMakassarDateKey(now).replaceAll('-', '');
  const randomPart = randomBytes(4).toString('hex').toUpperCase();
  return `${prefix}-${datePart}-${randomPart}`;
}
