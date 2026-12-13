/**
 * Yapay zekâ ile ölçek içe aktarma: modelin döndürdüğü ham yapıyı ölçek
 * TASLAĞINA çevirir.
 *
 * Model soruları belgedeki numaralarıyla anar ("1, 4, 7. maddeler ters"),
 * çünkü belgede böyle yazar. Burada numaralar s1..sn kimliklerine, alt ölçek
 * adları kodlara çevrilir; şemaya uymayan her şey düzeltilir ve uyarı olarak
 * listelenir. Sonuç asla otomatik yayınlanmaz: klinik oluşturucuda inceler.
 *
 * Ham yapının JSON şeması supabase/functions/instrument-import/schema.ts'te
 * (modele gönderilen); iki tarafın alanları test/import.test.ts'te karşılaştırılır.
 */
import { InstrumentDefinition as DefinitionSchema, type InstrumentDefinition } from './schema.js';

export interface RawImportOption {
  value: number;
  label: string;
}
export interface RawImportItem {
  number: number;
  text: string;
  type: 'single_choice' | 'multi_choice' | 'number' | 'text';
  required: boolean;
  reverse: boolean;
  options: RawImportOption[];
  min: number | null;
  max: number | null;
}
export interface RawImportSubscale {
  name: string;
  method: 'sum' | 'mean';
  item_numbers: number[];
}
export interface RawImportBand {
  /** "total" ya da alt ölçeğin adı. */
  scale: string;
  min: number;
  max: number;
  label: string;
  level: number;
}
export interface RawImport {
  name: string;
  description: string;
  items: RawImportItem[];
  scoring: {
    total_method: 'sum' | 'mean';
    /** Boşsa puanlanan tüm maddeler. */
    total_item_numbers: number[];
    subscales: RawImportSubscale[];
    bands: RawImportBand[];
  };
  /** Motorun ifade edemediği kurallar (ör. "3'ten fazla boş madde varsa geçersiz"). */
  unsupported_rules: string[];
  notes: string[];
}

export interface ImportResult {
  name: string;
  description: string;
  definition: InstrumentDefinition;
  /** Klinik tarafından elle kontrol edilmesi gerekenler. */
  warnings: string[];
  /** Taslak şemaya uyuyor mu (uymuyorsa yine kaydedilir, oluşturucu sorunları gösterir). */
  valid: boolean;
}

const TR: Record<string, string> = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u' };

/** "Uyku Kalitesi Ölçeği" → "uyku_kalitesi_olcegi" (veritabanı kod kuralına uygun). */
export function slugCode(name: string, max = 60, prefix = 'olcek'): string {
  const s = name
    .toLocaleLowerCase('tr')
    .replace(/[çğıöşü]/g, (c) => TR[c] ?? c)
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, max);
  return /^[a-z]/.test(s) ? s : `${prefix}_${s}`.replace(/_+$/, '').slice(0, max);
}

const clip = (s: string, n: number): string => {
  const t = (s ?? '').trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t;
};
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

export function importToDefinition(raw: RawImport): ImportResult {
  const warnings: string[] = [];
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  if (rawItems.length > 200)
    warnings.push(`Belgede ${rawItems.length} madde var; ilk 200'ü alındı.`);

  // Madde numarası → kimlik. Numara yoksa ya da tekrarlıysa sıra numarası kullanılır.
  const byNumber = new Map<number, string>();
  const items: InstrumentDefinition['items'] = [];
  rawItems.slice(0, 200).forEach((r, i) => {
    const id = `s${i + 1}`;
    const num = finite(r.number) && !byNumber.has(r.number) ? r.number : i + 1;
    if (num !== r.number)
      warnings.push(`${i + 1}. maddenin numarası belirsizdi; sıra numarası verildi.`);
    byNumber.set(num, id);
    const text = clip(r.text, 1000) || `Madde ${num}`;
    const required = r.required !== false;
    const options = (Array.isArray(r.options) ? r.options : [])
      .filter((o) => finite(o.value) && typeof o.label === 'string')
      .slice(0, 20)
      .map((o) => ({ value: o.value, label: clip(o.label, 200) || String(o.value) }));
    const dupValues = new Set(options.map((o) => o.value)).size !== options.length;

    if ((r.type === 'single_choice' || r.type === 'multi_choice') && options.length >= 2) {
      if (dupValues) warnings.push(`Madde ${num}: aynı puan değerine sahip seçenekler var.`);
      if (r.type === 'single_choice')
        items.push({
          id,
          text,
          required,
          type: 'single_choice',
          options,
          ...(r.reverse ? { reverse: true } : {}),
        });
      else {
        if (r.reverse) warnings.push(`Madde ${num}: çoklu seçimde ters puanlama desteklenmiyor.`);
        items.push({ id, text, required, type: 'multi_choice', options });
      }
    } else if (r.type === 'number') {
      const min = finite(r.min) ? r.min : 0;
      let max = finite(r.max) ? r.max : 100;
      if (!finite(r.min) || !finite(r.max))
        warnings.push(`Madde ${num}: sayı aralığı belgede yoktu (${min}–${max} varsayıldı).`);
      if (max <= min) max = min + 1;
      items.push({ id, text, required, type: 'number', min, max });
    } else {
      if (r.type !== 'text')
        warnings.push(`Madde ${num}: seçenekleri bulunamadı; serbest metin olarak eklendi.`);
      items.push({ id, text, required, type: 'text' });
    }
  });

  const idsFor = (nums: readonly number[], where: string): string[] => {
    const out: string[] = [];
    for (const n of Array.isArray(nums) ? nums : []) {
      const id = byNumber.get(n);
      if (id) {
        if (!out.includes(id)) out.push(id);
      } else warnings.push(`${where}: ${n}. madde bulunamadı, çıkarıldı.`);
    }
    return out;
  };

  const scoring = raw.scoring ?? {
    total_method: 'sum',
    total_item_numbers: [],
    subscales: [],
    bands: [],
  };
  const codeOf = new Map<string, string>([['total', 'total']]);
  const subscales: NonNullable<NonNullable<InstrumentDefinition['scoring']>['subscales']> = [];
  for (const s of (scoring.subscales ?? []).slice(0, 20)) {
    const ids = idsFor(s.item_numbers, `Alt ölçek "${s.name}"`);
    if (ids.length === 0) {
      warnings.push(`Alt ölçek "${s.name}" maddesiz kaldı; eklenmedi.`);
      continue;
    }
    let code = slugCode(s.name, 28, 'alt');
    for (let n = 2; [...codeOf.values()].includes(code); n++)
      code = `${slugCode(s.name, 26, 'alt')}_${n}`;
    codeOf.set(s.name.trim().toLocaleLowerCase('tr'), code);
    subscales.push({
      code,
      name: clip(s.name, 200) || code,
      method: s.method === 'mean' ? 'mean' : 'sum',
      items: ids,
    });
  }

  const bands: NonNullable<NonNullable<InstrumentDefinition['scoring']>['bands']> = [];
  for (const b of (scoring.bands ?? []).slice(0, 50)) {
    const key = (b.scale ?? 'total').trim().toLocaleLowerCase('tr');
    const scale = key === 'total' || key === 'toplam' ? 'total' : codeOf.get(key);
    if (!scale) {
      warnings.push(`"${b.label}" aralığı bilinmeyen ölçeğe bağlı (${b.scale}); eklenmedi.`);
      continue;
    }
    if (!finite(b.min) || !finite(b.max) || b.min > b.max) {
      warnings.push(`"${b.label}" aralığının sınırları geçersiz; eklenmedi.`);
      continue;
    }
    bands.push({
      scale,
      min: b.min,
      max: b.max,
      label: clip(b.label, 100) || `${b.min}–${b.max}`,
      level: Math.min(5, Math.max(0, Math.round(finite(b.level) ? b.level : 0))),
    });
  }

  const totalItems = idsFor(scoring.total_item_numbers ?? [], 'Toplam puan');
  const definition: InstrumentDefinition = {
    items,
    scoring: {
      total: {
        method: scoring.total_method === 'mean' ? 'mean' : 'sum',
        ...(totalItems.length ? { items: totalItems } : {}),
      },
      ...(subscales.length ? { subscales } : {}),
      ...(bands.length ? { bands } : {}),
    },
  };

  for (const r of raw.unsupported_rules ?? [])
    if (r.trim()) warnings.push(`Elle uygulanmalı: ${clip(r, 300)}`);
  for (const n of raw.notes ?? []) if (n.trim()) warnings.push(clip(n, 300));
  if (items.length === 0) warnings.push('Belgede madde bulunamadı.');

  const parsed = DefinitionSchema.safeParse(definition);
  return {
    name: clip(raw.name, 200) || 'İçe aktarılan ölçek',
    description: clip(raw.description, 2000),
    definition,
    warnings,
    valid: parsed.success,
  };
}

// ---------------------------------------------------------------------------
// Egzersiz / ödev formu içe aktarma
// ---------------------------------------------------------------------------

export interface RawExerciseField {
  number: number;
  text: string;
  kind: 'short' | 'long' | 'scale' | 'choice' | 'multi' | 'check';
  required: boolean;
  options: string[];
  min: number | null;
  max: number | null;
}
export interface RawExerciseImport {
  name: string;
  description: string;
  instructions: string;
  fields: RawExerciseField[];
  notes: string[];
}

/** Modelin form yapısını egzersiz formu TASLAĞINA çevirir (puanlama yok). */
export function exerciseImportToDefinition(raw: RawExerciseImport): ImportResult {
  const warnings: string[] = [...(raw.notes ?? [])];
  const fields = [...(raw.fields ?? [])].sort((a, b) => a.number - b.number).slice(0, 200);
  const items: InstrumentDefinition['items'] = fields.map((f, i) => {
    const id = `s${i + 1}`;
    const text = (f.text || `Alan ${i + 1}`).slice(0, 1000);
    const opt = f.required === false ? { required: false } : {};
    const labels = (f.options ?? [])
      .map((o) => o.trim())
      .filter(Boolean)
      .slice(0, 20);
    switch (f.kind) {
      case 'long':
        return { id, text, type: 'text', multiline: true, ...opt };
      case 'scale': {
        const min = f.min ?? 0;
        const max = f.max ?? 10;
        if (!(min < max)) {
          warnings.push(`${f.number}. alan: aralık anlaşılamadı, 0–10 yapıldı.`);
          return { id, text, type: 'number', min: 0, max: 10, display: 'slider', ...opt };
        }
        return { id, text, type: 'number', min, max, display: 'slider', ...opt };
      }
      case 'choice':
      case 'multi':
        if (labels.length < 2) {
          warnings.push(`${f.number}. alan: seçenekler bulunamadı, kısa metin yapıldı.`);
          return { id, text, type: 'text', ...opt };
        }
        return {
          id,
          text,
          type: f.kind === 'multi' ? 'multi_choice' : 'single_choice',
          options: labels.map((label, j) => ({ value: j + 1, label: label.slice(0, 200) })),
          ...opt,
        };
      case 'check':
        return {
          id,
          text,
          type: 'single_choice',
          display: 'checkbox',
          options: [
            { value: 0, label: 'Hayır' },
            { value: 1, label: 'Evet' },
          ],
          ...opt,
        };
      default:
        return { id, text, type: 'text', ...opt };
    }
  });
  const definition: InstrumentDefinition = {
    instructions: (raw.instructions ?? '').slice(0, 4000),
    items,
  };
  return {
    name: (raw.name || 'İçe aktarılan form').slice(0, 200),
    description: (raw.description ?? '').slice(0, 2000),
    definition,
    warnings,
    valid: items.length > 0 && DefinitionSchema.safeParse(definition).success,
  };
}
