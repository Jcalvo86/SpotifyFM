import type { CutPoint, EpisodeChapter, EpisodeSegment } from '../types/radio';

export function formatMs(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const totalSeconds = Math.floor(safe / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

function stripHtmlTags(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function parseTimestampToMs(timestamp: string): number | null {
  const parts = timestamp.split(':').map((p) => Number(p));
  if (parts.some((n) => Number.isNaN(n) || n < 0)) return null;

  if (parts.length === 2) {
    const [minutes, seconds] = parts;
    if (seconds >= 60) return null;
    return (minutes * 60 + seconds) * 1000;
  }

  if (parts.length === 3) {
    const [hours, minutes, seconds] = parts;
    if (minutes >= 60 || seconds >= 60) return null;
    return (hours * 3600 + minutes * 60 + seconds) * 1000;
  }

  return null;
}

function cleanChapterTitle(rawTitle: string, index: number): string {
  const cleaned = rawTitle
    .replace(/^[\s\-–—:|•·()[\]]+/, '')
    .replace(/[\s\-–—:|•·()[\]]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || `Bloque ${index + 1}`;
}

const LINE_TIMESTAMP_REGEX =
  /(?:^|\s)[[(]?((?:\d{1,2}:)?\d{1,2}:\d{2})[\])]?(?:\s*[-–—:|•]?\s*(.*))?$/;

export function parseEpisodeChapters(description: string, durationMs: number): EpisodeChapter[] {
  if (!description || durationMs <= 0) return [];

  const text = stripHtmlTags(description);
  const lines = text.split(/\r?\n/);

  const rawEntries: Array<{ startMs: number; title: string }> = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Caso común: "00:00 Intro" o "[12:34] - Noticias" o "(01:05:10) Cierre"
    const match = line.match(LINE_TIMESTAMP_REGEX);
    if (!match) continue;

    const timestampStr = match[1];
    const startMs = parseTimestampToMs(timestampStr);
    if (startMs === null) continue;
    if (startMs >= durationMs - 10_000) continue;

    // Si había texto antes del timestamp (ej: "Intro 00:00"), úsalo como fallback de título
    const beforeTimestamp = line.slice(0, match.index ?? 0).trim();
    const afterTimestamp = (match[2] ?? '').trim();
    const title = cleanChapterTitle(afterTimestamp || beforeTimestamp, rawEntries.length);

    rawEntries.push({ startMs, title });
  }

  if (rawEntries.length === 0) return [];

  // Ordenar ascendente y eliminar duplicados o saltos menores a 15s
  rawEntries.sort((a, b) => a.startMs - b.startMs);
  const filtered: Array<{ startMs: number; title: string }> = [];
  for (const entry of rawEntries) {
    const prev = filtered[filtered.length - 1];
    if (prev && entry.startMs - prev.startMs < 15_000) {
      continue;
    }
    filtered.push(entry);
  }

  return filtered.map((entry, idx) => {
    const next = filtered[idx + 1];
    return {
      title: entry.title,
      startMs: entry.startMs,
      endMs: next ? next.startMs : durationMs,
    };
  });
}

const MIN_CHAPTER_REMAINING_MS = 45_000;

export function getNextCutPoint(
  positionMs: number,
  durationMs: number,
  chapters: EpisodeChapter[],
  blockMinutes: number,
  preferChapters: boolean
): CutPoint {
  const safeDuration = Math.max(durationMs, 1);
  const safePos = Math.min(Math.max(0, positionMs), safeDuration);

  if (preferChapters && chapters.length >= 2) {
    const currentIdx = chapters.findIndex(
      (ch) => safePos >= ch.startMs && safePos < ch.endMs
    );
    const currentChapter = currentIdx >= 0 ? chapters[currentIdx] : null;

    // Buscar el primer límite de capítulo que esté al menos 45s por delante
    // para evitar cortar instantáneamente al retomar cerca de un cambio.
    const nextBoundaryIdx = chapters.findIndex(
      (ch) => ch.endMs - safePos >= MIN_CHAPTER_REMAINING_MS
    );

    if (nextBoundaryIdx >= 0) {
      const target = chapters[nextBoundaryIdx];
      const following = chapters[nextBoundaryIdx + 1] ?? null;
      const isEpisodeEnd = target.endMs >= safeDuration - 5_000;
      return {
        cutAtMs: target.endMs,
        reason: isEpisodeEnd ? 'episode_end' : 'chapter',
        currentChapterTitle: currentChapter?.title ?? target.title,
        nextChapterTitle: following?.title ?? null,
      };
    }

    return {
      cutAtMs: safeDuration,
      reason: 'episode_end',
      currentChapterTitle: currentChapter?.title ?? chapters[chapters.length - 1].title,
      nextChapterTitle: null,
    };
  }

  const timerTarget = safePos + Math.max(1, blockMinutes) * 60_000;
  if (timerTarget >= safeDuration - 5_000) {
    return {
      cutAtMs: safeDuration,
      reason: 'episode_end',
      currentChapterTitle: null,
      nextChapterTitle: null,
    };
  }

  return {
    cutAtMs: timerTarget,
    reason: 'timer',
    currentChapterTitle: null,
    nextChapterTitle: null,
  };
}

export function buildEpisodeSegments(
  durationMs: number,
  startFromMs: number,
  chapters: EpisodeChapter[],
  blockMinutes: number,
  preferChapters: boolean
): EpisodeSegment[] {
  const safeDuration = Math.max(durationMs, 1);
  let cursor = Math.min(Math.max(0, startFromMs), safeDuration);
  const rawSegments: Array<Omit<EpisodeSegment, 'total'>> = [];

  for (let i = 0; i < 24 && cursor < safeDuration - 5_000; i++) {
    const cut = getNextCutPoint(cursor, safeDuration, chapters, blockMinutes, preferChapters);
    const endMs = Math.max(cut.cutAtMs, cursor + 1_000);
    const title = cut.currentChapterTitle || `Segmento ${i + 1}`;
    rawSegments.push({
      index: i + 1,
      title,
      startMs: cursor,
      endMs: Math.min(endMs, safeDuration),
      cutReason: cut.reason,
    });
    if (endMs >= safeDuration - 5_000) break;
    cursor = endMs;
  }

  const total = rawSegments.length;
  return rawSegments.map((seg) => ({ ...seg, total }));
}
