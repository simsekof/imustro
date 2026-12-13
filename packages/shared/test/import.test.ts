import { describe, expect, it } from 'vitest';
import {
  EXERCISE_SCHEMA,
  IMPORT_SCHEMA,
} from '../../../supabase/functions/instrument-import/schema.js';
import {
  exerciseImportToDefinition,
  InstrumentDefinition,
  importToDefinition,
  type RawExerciseImport,
  type RawImport,
  scoreResponse,
} from '../src/index.js';

const likert = [
  { value: 0, label: 'Hiç' },
  { value: 1, label: 'Biraz' },
  { value: 2, label: 'Çok' },
];
const item = (number: number, extra: Partial<RawImport['items'][number]> = {}) => ({
  number,
  text: `Madde ${number}`,
  type: 'single_choice' as const,
  required: true,
  reverse: false,
  options: likert,
  min: null,
  max: null,
  ...extra,
});
const base = (over: Partial<RawImport> = {}): RawImport => ({
  name: 'Deneme Ölçeği',
  description: 'Açıklama',
  items: [item(1), item(2, { reverse: true }), item(3), item(4)],
  scoring: {
    total_method: 'sum',
    total_item_numbers: [],
    subscales: [
      { name: 'Uyku Sorunları', method: 'sum', item_numbers: [1, 2] },
      { name: 'Kaygı', method: 'mean', item_numbers: [3, 4] },
    ],
    bands: [
      { scale: 'total', min: 0, max: 3, label: 'Olağan', level: 0 },
      { scale: 'total', min: 4, max: 8, label: 'Yüksek', level: 2 },
      { scale: 'Uyku Sorunları', min: 3, max: 4, label: 'Uyku sorunu', level: 1 },
    ],
  },
  unsupported_rules: ['2 maddeden fazla boşsa puanlanmaz.'],
  notes: [],
  ...over,
});

describe('importToDefinition', () => {
  it('numaraları kimliklere, alt ölçek adlarını kodlara çevirir', () => {
    const r = importToDefinition(base());
    expect(r.valid).toBe(true);
    expect(InstrumentDefinition.safeParse(r.definition).success).toBe(true);
    expect(r.definition.items.map((i) => i.id)).toEqual(['s1', 's2', 's3', 's4']);
    expect(r.definition.scoring?.subscales?.map((s) => [s.code, s.items])).toEqual([
      ['uyku_sorunlari', ['s1', 's2']],
      ['kaygi', ['s3', 's4']],
    ]);
    expect(r.definition.scoring?.bands?.[2]?.scale).toBe('uyku_sorunlari');
    expect(r.warnings).toEqual(['Elle uygulanmalı: 2 maddeden fazla boşsa puanlanmaz.']);
    // Puanlama motoru taslağı çalıştırabilir: ters madde 2 → 0.
    const s = scoreResponse(r.definition, { s1: 2, s2: 2, s3: 1, s4: 1 });
    expect(s.total).toBe(4);
    expect(s.bands.total?.label).toBe('Yüksek');
  });

  it('bozuk girdiyi düzeltir ve uyarır', () => {
    const r = importToDefinition(
      base({
        items: [
          item(1, { options: [{ value: 1, label: 'Tek' }] }),
          item(1),
          item(3, { type: 'number', min: null, max: null, options: [] }),
        ],
        scoring: {
          total_method: 'mean',
          total_item_numbers: [2, 9],
          subscales: [{ name: 'Boş', method: 'sum', item_numbers: [42] }],
          bands: [
            { scale: 'Yok', min: 0, max: 1, label: 'X', level: 9 },
            { scale: 'toplam', min: 5, max: 1, label: 'Ters', level: 0 },
          ],
        },
        unsupported_rules: [],
        notes: ['Kesme puanları belgede net değil.'],
      }),
    );
    expect(r.valid).toBe(true);
    expect(r.definition.items.map((i) => i.type)).toEqual(['text', 'single_choice', 'number']);
    expect(r.definition.scoring?.total).toEqual({ method: 'mean', items: ['s2'] });
    expect(r.definition.scoring?.subscales).toBeUndefined();
    expect(r.definition.scoring?.bands).toBeUndefined();
    expect(r.warnings.length).toBeGreaterThanOrEqual(7);
    expect(r.warnings).toContain('Kesme puanları belgede net değil.');
  });

  it('aynı adlı alt ölçeklere ayrı kod verir', () => {
    const r = importToDefinition(
      base({
        scoring: {
          total_method: 'sum',
          total_item_numbers: [],
          subscales: [
            { name: 'Kaygı', method: 'sum', item_numbers: [1] },
            { name: 'Kaygı!', method: 'sum', item_numbers: [2] },
          ],
          bands: [],
        },
      }),
    );
    expect(r.definition.scoring?.subscales?.map((s) => s.code)).toEqual(['kaygi', 'kaygi_2']);
    expect(r.valid).toBe(true);
  });
});

describe('modele gönderilen şema', () => {
  const props = (o: unknown): string[] => Object.keys((o as { properties: object }).properties);
  it('ham yapıyla aynı alanlar', () => {
    const sample = base();
    expect(props(IMPORT_SCHEMA).sort()).toEqual(Object.keys(sample).sort());
    expect(props(IMPORT_SCHEMA.properties.items.items).sort()).toEqual(Object.keys(item(1)).sort());
    expect(props(IMPORT_SCHEMA.properties.scoring).sort()).toEqual(
      Object.keys(sample.scoring).sort(),
    );
  });
});

describe('egzersiz formu içe aktarma', () => {
  const raw: RawExerciseImport = {
    name: 'Düşünce kaydı',
    description: 'Otomatik düşünceleri fark etme',
    instructions: 'Zorlandığın bir anı yaz.',
    fields: [
      {
        number: 2,
        text: 'Otomatik düşünce',
        kind: 'long',
        required: true,
        options: [],
        min: null,
        max: null,
      },
      {
        number: 1,
        text: 'Durum',
        kind: 'short',
        required: true,
        options: [],
        min: null,
        max: null,
      },
      {
        number: 3,
        text: 'Duygu yoğunluğu',
        kind: 'scale',
        required: true,
        options: [],
        min: 0,
        max: 100,
      },
      {
        number: 4,
        text: 'Duygu',
        kind: 'choice',
        required: true,
        options: ['Üzüntü'],
        min: null,
        max: null,
      },
      {
        number: 5,
        text: 'Yaptım',
        kind: 'check',
        required: false,
        options: [],
        min: null,
        max: null,
      },
    ],
    notes: [],
  };
  it('alanları sırayla ve doğru türle çevirir', () => {
    const r = exerciseImportToDefinition(raw);
    expect(r.valid).toBe(true);
    expect(r.definition.instructions).toBe('Zorlandığın bir anı yaz.');
    expect(r.definition.items.map((i) => i.text)).toEqual([
      'Durum',
      'Otomatik düşünce',
      'Duygu yoğunluğu',
      'Duygu',
      'Yaptım',
    ]);
    expect(r.definition.items[1]).toMatchObject({ type: 'text', multiline: true });
    expect(r.definition.items[2]).toMatchObject({
      type: 'number',
      min: 0,
      max: 100,
      display: 'slider',
    });
    // Tek seçenekli "choice" kısa metne düşer ve uyarı verir.
    expect(r.definition.items[3]).toMatchObject({ type: 'text' });
    expect(r.warnings.join(' ')).toContain('4. alan');
    expect(r.definition.items[4]).toMatchObject({ display: 'checkbox', required: false });
  });
  it('şema alanları ham türle aynı', () => {
    const keys = Object.keys(EXERCISE_SCHEMA.properties).sort();
    expect(keys).toEqual(Object.keys(raw).sort());
    expect(Object.keys(EXERCISE_SCHEMA.properties.fields.items.properties).sort()).toEqual(
      Object.keys(raw.fields[0] ?? {}).sort(),
    );
  });
});
