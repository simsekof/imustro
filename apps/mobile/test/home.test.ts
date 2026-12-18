import { describe, expect, it } from 'vitest';
import type { Task } from '../src/lib/forms';
import {
  DEFAULT_WIDGET_PREFS,
  greeting,
  homeCounts,
  moodCardVisible,
  tileSubtitle,
  widgetSnapshot,
} from '../src/lib/home';

const task = (id: string, purpose: Task['purpose'], nextDue: string | null = null): Task => ({
  assignmentId: id,
  versionId: `v${id}`,
  instrumentId: `i${id}`,
  name: `Gizli ad ${id}`,
  purpose,
  reminder: null,
  shared: true,
  definition: { items: [] } as unknown as Task['definition'],
  nextDue,
  done: 0,
  times: null,
  expertOnly: false,
  appointmentId: null,
});
const now = new Date('2026-12-16T10:00:00');
const week = {
  open: true,
  items: [
    { pageId: 'a', opensIn: 0 },
    { pageId: 'b', opensIn: 0 },
    { pageId: 'c', opensIn: 1 },
  ],
  done: new Set(['a']),
  practices: [1, 2],
};

describe('ana ekran sayıları', () => {
  it('açık ve tamamlanmamış adımları sayar, kilitli günü saymaz', () => {
    const c = homeCounts(week, [], {}, now);
    expect(c.programLeft).toBe(1);
    expect(c.exercises).toBe(2);
    expect(c.next).toBe('program');
    expect(tileSubtitle('program', c)).toBe('Bugün 1 adım');
  });

  it('bugün doldurulan ödev beklemez; sıradaki ödev olur', () => {
    const tasks = [task('1', 'exercise'), task('2', 'exercise'), task('3', 'assessment')];
    const c = homeCounts(
      { ...week, done: new Set(['a', 'b']) },
      tasks,
      { '1': '2026-12-16T08:00:00' },
      now,
    );
    expect(c.homework).toBe(1);
    expect(c.scales).toBe(1);
    expect(c.next).toBe('homework');
  });

  it('hafta yoksa her şey sıfır', () => {
    const c = homeCounts(null, [], {}, now);
    expect(c).toMatchObject({ programLeft: 0, exercises: 0, next: null });
    expect(tileSubtitle('program', c)).toBe('Henüz başlamadı');
  });

  it('selamlama saate göre', () => {
    expect(greeting(new Date('2026-12-16T08:00:00'))).toBe('Günaydın');
    expect(greeting(new Date('2026-12-16T20:00:00'))).toBe('İyi akşamlar');
  });
});

describe('widget', () => {
  const moods = [
    { key: 'happy', emoji: '😊' },
    { key: 'sad', emoji: '😢' },
  ];
  it('varsayılan yalnız duygular', () => {
    const s = widgetSnapshot(DEFAULT_WIDGET_PREFS, moods, null, true);
    expect(s.moods.map((m) => m.url)).toEqual(['imustro://?duygu=happy', 'imustro://?duygu=sad']);
    expect(s.rows).toEqual([]);
  });

  it('seçilenler tek widgetta; yalnız sayı, içerik adı yok', () => {
    const tasks = [task('1', 'exercise')];
    const c = homeCounts(week, tasks, {}, now);
    const s = widgetSnapshot(
      {
        mood: true,
        program: true,
        exercises: true,
        homework: true,
        scales: false,
        appointment: true,
      },
      moods,
      c,
      true,
      '17 Ara 14:00',
    );
    expect(s.rows.map((r) => [r.label, r.value])).toEqual([
      ['Bugünün adımları', '1'],
      ['Egzersiz', '2'],
      ['Ödev', '1'],
      ['Sıradaki görüşme', '17 Ara 14:00'],
    ]);
    expect(JSON.stringify(s)).not.toContain('Gizli ad');
  });

  it('klinik duygu kartını kapattıysa widgetta da yok', () => {
    expect(widgetSnapshot(DEFAULT_WIDGET_PREFS, moods, null, false).moods).toEqual([]);
  });
});

describe('tekrarlı ölçek', () => {
  it('sırası gelmemiş ölçek bekleyen sayısına girmez', () => {
    const c = homeCounts(
      null,
      [task('1', 'assessment', '2026-12-20'), task('2', 'assessment', '2026-12-16')],
      {},
      now,
    );
    expect(c.scales).toBe(1);
  });
});

describe('Duygu Kartları görünürlüğü', () => {
  it('eski "Gizle" tercihi kartı artık gizlemez', () => {
    expect(moodCardVisible(true, 5, { moodHidden: true })).toBe(true);
  });
  it('klinik ayarı kapalıysa ya da duygu yoksa gizli', () => {
    expect(moodCardVisible(false, 5, { moodHidden: false })).toBe(false);
    expect(moodCardVisible(true, 0)).toBe(false);
  });
});
