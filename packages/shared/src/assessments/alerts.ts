/**
 * Ölçeğe özel uyarı puanları. Her klinik, kullandığı her ölçek için toplam
 * ve alt ölçek puanlarına ayrı ayrı "… ve üstü" ya da "… ve altı" sınırı girer.
 * Değerler ölçek sürümünün dışında saklanır (public.instrument_alerts), bu yüzden
 * yayındaki ölçek yeni sürüm açmadan değiştirilebilir. Uyarı sunucuda doğar
 * (internal.raise_assessment_alert); buradaki checkAlerts aynı kuraldır ve testte
 * iki tarafın aynı sonucu verdiği sınanır. Uygulama hiçbir zaman değer önermez.
 */
import type { InstrumentDefinition } from './schema.js';
import type { Scores } from './score.js';

export type AlertOp = 'gte' | 'lte';
export interface AlertRule {
  op: AlertOp;
  value: number;
}
/** Ölçek kodu ('total' ya da alt ölçek kodu) → sınır. Boş nesne = uyarı yok. */
export type AlertRules = Record<string, AlertRule>;

export interface AlertHit {
  scale: string;
  score: number;
  op: AlertOp;
  value: number;
}

export const ALERT_OP_LABEL: Record<AlertOp, string> = { gte: 've üstü', lte: 've altı' };

/** Bir doldurmanın sonuçları sınırlardan birini aşıyor mu? (sunucudakiyle aynı) */
export function checkAlerts(rules: AlertRules, scores: Pick<Scores, 'total' | 'subscales'>) {
  const hits: AlertHit[] = [];
  for (const [scale, r] of Object.entries(rules)) {
    const v = scale === 'total' ? scores.total : scores.subscales[scale];
    if (v === null || v === undefined) continue;
    if (r.op === 'gte' ? v >= r.value : v <= r.value)
      hits.push({ scale, score: v, op: r.op, value: r.value });
  }
  return hits;
}

/** Ölçeğin puanlanan bölümleri: toplam + alt ölçekler (ad ve madde listesi). */
export function scoredScales(def: InstrumentDefinition) {
  const scored = def.items.filter((i) => i.type !== 'text').map((i) => i.id);
  if (scored.length === 0) return [];
  return [
    {
      code: 'total',
      name: 'Toplam puan',
      method: def.scoring?.total?.method ?? 'sum',
      items: def.scoring?.total?.items ?? scored,
    },
    ...(def.scoring?.subscales ?? []).map((s) => ({
      code: s.code,
      name: s.name,
      method: s.method,
      items: s.items,
    })),
  ];
}

/** Bir puanın alabileceği en küçük ve en büyük değer (yanıtsız isteğe bağlı soru 0 sayılır). */
export function scaleRange(def: InstrumentDefinition, code: string): { min: number; max: number } {
  const scale = scoredScales(def).find((s) => s.code === code);
  if (!scale) return { min: 0, max: 0 };
  const parts = scale.items.flatMap((id) => {
    const it = def.items.find((i) => i.id === id);
    if (!it || it.type === 'text') return [];
    let lo: number;
    let hi: number;
    if (it.type === 'number') {
      lo = it.min;
      hi = it.max;
    } else if (it.type === 'single_choice') {
      const vs = it.options.map((o) => o.value);
      lo = Math.min(...vs);
      hi = Math.max(...vs);
    } else {
      const vs = it.options.map((o) => o.value);
      lo = vs.filter((v) => v < 0).reduce((a, b) => a + b, 0);
      hi = vs.filter((v) => v > 0).reduce((a, b) => a + b, 0);
    }
    if (it.required === false) {
      lo = Math.min(lo, 0);
      hi = Math.max(hi, 0);
    }
    return [{ lo, hi }];
  });
  if (parts.length === 0) return { min: 0, max: 0 };
  if (scale.method === 'mean')
    return { min: Math.min(...parts.map((p) => p.lo)), max: Math.max(...parts.map((p) => p.hi)) };
  return {
    min: parts.reduce((a, p) => a + p.lo, 0),
    max: parts.reduce((a, p) => a + p.hi, 0),
  };
}

/** Girilen sınırları ölçeğe göre denetler; sorun yoksa boş dizi. */
export function validateAlertRules(def: InstrumentDefinition, rules: AlertRules): string[] {
  const out: string[] = [];
  const scales = scoredScales(def);
  for (const [code, r] of Object.entries(rules)) {
    const s = scales.find((x) => x.code === code);
    if (!s) {
      out.push(`Bilinmeyen alt ölçek: ${code}`);
      continue;
    }
    if (!Number.isFinite(r.value)) {
      out.push(`${s.name}: bir sayı girin`);
      continue;
    }
    const { min, max } = scaleRange(def, code);
    if (r.value < min || r.value > max)
      out.push(`${s.name}: uyarı puanı ${min} ile ${max} arasında olmalı`);
  }
  return out;
}

/** Uzmana gösterilen kısa açıklama: "Toplam puan 18 (uyarı: 16 ve üstü)". */
export function describeHits(
  hits: readonly AlertHit[],
  names: Record<string, string> = {},
): string {
  return hits
    .map(
      (h) =>
        `${names[h.scale] ?? (h.scale === 'total' ? 'Toplam puan' : h.scale)} ${h.score} (uyarı: ${h.value} ${ALERT_OP_LABEL[h.op]})`,
    )
    .join(', ');
}
