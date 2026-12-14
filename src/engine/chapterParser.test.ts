import { describe, expect, it } from 'vitest';
import {
  buildEpisodeSegments,
  formatMs,
  getNextCutPoint,
  parseEpisodeChapters,
} from './chapterParser';

describe('formatMs', () => {
  it('formatea mm:ss y h:mm:ss correctamente', () => {
    expect(formatMs(0)).toBe('00:00');
    expect(formatMs(65_000)).toBe('01:05');
    expect(formatMs(3_661_000)).toBe('1:01:01');
  });
});

describe('parseEpisodeChapters', () => {
  it('extrae capítulos en múltiples formatos de timestamps', () => {
    const desc = `
      Temas de hoy:
      00:00 Intro y bienvenida
      [10:30] - Noticias de tecnología
      (25:00) Debate sobre IA
      01:02:15 Cierre y recomendaciones
    `;
    const durationMs = 75 * 60_000;
    const chapters = parseEpisodeChapters(desc, durationMs);

    expect(chapters).toHaveLength(4);
    expect(chapters[0]).toEqual({
      title: 'Intro y bienvenida',
      startMs: 0,
      endMs: 10 * 60_000 + 30_000,
    });
    expect(chapters[1].title).toBe('Noticias de tecnología');
    expect(chapters[2].title).toBe('Debate sobre IA');
    expect(chapters[3]).toEqual({
      title: 'Cierre y recomendaciones',
      startMs: 3600_000 + 2 * 60_000 + 15_000,
      endMs: durationMs,
    });
  });

  it('filtra timestamps inválidos, fuera de rango o demasiado cercanos', () => {
    const desc = `
      00:00 Inicio
      00:05 Muy cerca del anterior (ignorado)
      99:99 Segundos inválidos
      55:00 Fuera de duración
    `;
    const chapters = parseEpisodeChapters(desc, 30 * 60_000);
    expect(chapters).toHaveLength(1);
    expect(chapters[0].title).toBe('Inicio');
  });
});

describe('getNextCutPoint', () => {
  const chapters = [
    { title: 'Intro', startMs: 0, endMs: 600_000 },
    { title: 'Tema Principal', startMs: 600_000, endMs: 1_500_000 },
    { title: 'Cierre', startMs: 1_500_000, endMs: 2_000_000 },
  ];

  it('corta al terminar el capítulo actual cuando preferChapters es true', () => {
    const cut = getNextCutPoint(120_000, 2_000_000, chapters, 10, true);
    expect(cut.cutAtMs).toBe(600_000);
    expect(cut.reason).toBe('chapter');
    expect(cut.currentChapterTitle).toBe('Intro');
    expect(cut.nextChapterTitle).toBe('Tema Principal');
  });

  it('salta al siguiente límite si faltan menos de 45s para el fin del capítulo actual', () => {
    const cut = getNextCutPoint(580_000, 2_000_000, chapters, 10, true);
    expect(cut.cutAtMs).toBe(1_500_000);
    expect(cut.reason).toBe('chapter');
  });

  it('usa el temporizador cuando no hay capítulos o preferChapters es false', () => {
    const cut = getNextCutPoint(120_000, 2_000_000, chapters, 10, false);
    expect(cut.cutAtMs).toBe(720_000);
    expect(cut.reason).toBe('timer');
  });

  it('indica episode_end cuando el corte llega al final del episodio', () => {
    const cut = getNextCutPoint(1_700_000, 2_000_000, [], 10, true);
    expect(cut.cutAtMs).toBe(2_000_000);
    expect(cut.reason).toBe('episode_end');
  });
});

describe('buildEpisodeSegments', () => {
  it('divide un episodio en segmentos ordenados según capítulos o bloques', () => {
    const chapters = [
      { title: 'Intro', startMs: 0, endMs: 600_000 },
      { title: 'Tema 1', startMs: 600_000, endMs: 1_200_000 },
      { title: 'Cierre', startMs: 1_200_000, endMs: 1_800_000 },
    ];
    const segments = buildEpisodeSegments(1_800_000, 0, chapters, 10, true);
    expect(segments).toHaveLength(3);
    expect(segments.map((s) => s.title)).toEqual(['Intro', 'Tema 1', 'Cierre']);
    expect(segments.every((s) => s.total === 3)).toBe(true);
    expect(segments[2].cutReason).toBe('episode_end');
  });
});
