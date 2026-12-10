/**
 * Test verisi: tamamen UYDURMA. Gerçek kişi, gerçek danışan verisi yok.
 *
 * - Deterministik: aynı girdi her seferinde aynı kimlikleri üretir, böylece
 *   üretici tekrar tekrar çalıştırılabilir (upsert) ve kopya oluşmaz.
 * - E-postalar `.invalid` alan adında (RFC 2606): hiçbir yere posta gitmez.
 * - Fiyatlar yer tutucudur; gerçek fiyatları yönetici panelden girer.
 */
import type { Block, Rule } from '@imustro/shared';

/** Tablo başına ayrı önek: 8. hane tabloyu, son 12 hane sırayı kodlar. */
export function seedId(table: number, n: number): string {
  if (table < 0 || table > 0xff || n < 0 || n > 0xffffffffffff)
    throw new Error('seedId aralık dışı');
  return `5eed${table.toString(16).padStart(4, '0')}-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
}
const T = {
  user: 1,
  program: 2,
  version: 3,
  module: 4,
  week: 5,
  day: 6,
  page: 7,
  block: 8,
  rule: 9,
  enrollment: 10,
  enrollmentWeek: 11,
  price: 12,
  split: 13,
} as const;

export const TEST_EMAIL_DOMAIN = 'test.invalid';

const FIRST = [
  'Deniz',
  'Ege',
  'Ada',
  'Kaan',
  'Elif',
  'Mert',
  'Zeynep',
  'Can',
  'Selin',
  'Arda',
  'Defne',
  'Emir',
];
const LAST = ['A.', 'B.', 'Ç.', 'D.', 'E.', 'G.', 'K.', 'Ö.', 'S.', 'T.', 'Y.', 'Z.'];

export interface SeedUser {
  id: string;
  email: string;
  displayName: string;
  roles: ('client' | 'expert' | 'admin' | 'org_admin')[];
  expert?: { titleCode: string; bio: string };
}

export interface SeedOptions {
  clients: number;
  /** Modül başına hafta sayısı (veride esnek; varsayılan 6 + 6). */
  weeksPerModule: [number, number];
  daysPerWeek: number;
}

export const DEFAULT_OPTIONS: SeedOptions = { clients: 8, weeksPerModule: [6, 6], daysPerWeek: 3 };

export const EXPERT_TITLES = [
  {
    code: 'clinical_psychologist',
    name: 'Klinik psikolog',
    required_documents: [
      { code: 'diploma', label: 'Lisans diploması', required: true },
      { code: 'master_diploma', label: 'Klinik psikoloji yüksek lisans diploması', required: true },
    ],
  },
  {
    code: 'psychological_counselor',
    name: 'Psikolojik danışman',
    required_documents: [{ code: 'diploma', label: 'PDR lisans diploması', required: true }],
  },
  {
    code: 'child_development_specialist',
    name: 'Çocuk gelişim uzmanı',
    required_documents: [{ code: 'diploma', label: 'Çocuk gelişimi diploması', required: true }],
  },
];

export const TRACKS = [
  { code: 'short_20', name: 'Kısa program (20 dk)', session_minutes: 20 },
  { code: 'classic_50', name: 'Klasik program (50 dk)', session_minutes: 50 },
];

export const PRICE_ITEMS = [
  { code: 'intake', name: 'Ön görüşme', description: 'İlk görüşme; ücretsiz.' },
  {
    code: 'program',
    name: '12 haftalık program',
    description: 'Program ücreti (seans türüne göre).',
  },
  {
    code: 'extra_week',
    name: 'Ek hafta',
    description: 'Ücretsiz tekrar hakkı bittikten sonraki hafta tekrarı.',
  },
  { code: 'single_session', name: 'Tekli seans', description: 'Program sonrası bireysel seans.' },
];

export function buildSeed(opts: SeedOptions = DEFAULT_OPTIONS) {
  const users: SeedUser[] = [];
  users.push({
    id: seedId(T.user, 1),
    email: `yonetici@${TEST_EMAIL_DOMAIN}`,
    displayName: 'Test Yönetici',
    roles: ['admin'],
  });
  EXPERT_TITLES.forEach((t, i) => {
    users.push({
      id: seedId(T.user, 100 + i),
      email: `uzman${i + 1}@${TEST_EMAIL_DOMAIN}`,
      displayName: `Test Uzman ${i + 1}`,
      roles: ['client', 'expert'],
      expert: { titleCode: t.code, bio: `${t.name}. Bu bir test hesabıdır.` },
    });
  });
  for (let i = 0; i < opts.clients; i++) {
    users.push({
      id: seedId(T.user, 1000 + i),
      email: `danisan${i + 1}@${TEST_EMAIL_DOMAIN}`,
      displayName: `${FIRST[i % FIRST.length]} ${LAST[(i * 5) % LAST.length]}`,
      roles: ['client'],
    });
  }

  // ---- Program ve içerik (2 modül, gün gün) ----
  const programId = seedId(T.program, 1);
  const versionId = seedId(T.version, 1);
  const modules = [
    {
      id: seedId(T.module, 1),
      program_version_id: versionId,
      position: 1,
      code: 'baslangic',
      title: 'Başlangıç',
    },
    {
      id: seedId(T.module, 2),
      program_version_id: versionId,
      position: 2,
      code: 'ileri',
      title: 'İleri düzey',
    },
  ];
  const weeks: {
    id: string;
    program_version_id: string;
    module_id: string;
    position: number;
    title: string;
  }[] = [];
  const days: {
    id: string;
    program_version_id: string;
    week_id: string;
    position: number;
    offset_days: number;
    title: string;
  }[] = [];
  const pages: {
    id: string;
    program_version_id: string;
    week_id: string;
    day_id: string | null;
    position: number;
    title: string;
    required: boolean;
    hidden_by_default: boolean;
  }[] = [];
  const blocks: {
    id: string;
    program_version_id: string;
    page_id: string;
    position: number;
    type: Block['type'];
    props: Block['props'];
  }[] = [];

  let w = 0;
  let d = 0;
  let p = 0;
  let b = 0;
  modules.forEach((m, mi) => {
    const count = opts.weeksPerModule[mi] ?? 0;
    for (let wi = 1; wi <= count; wi++) {
      const weekNo = ++w;
      const weekId = seedId(T.week, weekNo);
      weeks.push({
        id: weekId,
        program_version_id: versionId,
        module_id: m.id,
        position: wi,
        title: `Hafta ${weekNo}: örnek konu`,
      });
      let pagePos = 0;
      for (let di = 1; di <= opts.daysPerWeek; di++) {
        const dayId = seedId(T.day, ++d);
        days.push({
          id: dayId,
          program_version_id: versionId,
          week_id: weekId,
          position: di,
          offset_days: di - 1,
          title: `${di}. gün`,
        });
        const pageId = seedId(T.page, ++p);
        pages.push({
          id: pageId,
          program_version_id: versionId,
          week_id: weekId,
          day_id: dayId,
          position: ++pagePos,
          title: `Hafta ${weekNo}, gün ${di}`,
          required: true,
          hidden_by_default: false,
        });
        const kind = di % 3;
        const blockList: Block[] = [
          {
            type: 'text',
            props: { md: `Bu, ${weekNo}. haftanın ${di}. gününe ait **örnek** metindir.` },
          },
          kind === 1
            ? {
                type: 'video',
                props: { assetKey: `test/video-${weekNo}-${di}.m3u8`, durationSec: 480 },
              }
            : kind === 2
              ? { type: 'audio', props: { assetKey: `test/nefes-${weekNo}.m4a`, durationSec: 360 } }
              : {
                  type: 'exercise',
                  props: {
                    exerciseCode: 'duygu_gunlugu',
                    prompt: 'Bugün hangi duyguyu fark ettin?',
                  },
                },
        ];
        blockList.forEach((blk, bi) => {
          blocks.push({
            id: seedId(T.block, ++b),
            program_version_id: versionId,
            page_id: pageId,
            position: bi + 1,
            type: blk.type,
            props: blk.props,
          });
        });
      }
      // Her haftada, kuralla açılan gizli bir "ek destek" sayfası.
      const hiddenId = seedId(T.page, ++p);
      pages.push({
        id: hiddenId,
        program_version_id: versionId,
        week_id: weekId,
        day_id: null,
        position: ++pagePos,
        title: 'Ek destek (kuralla açılır)',
        required: false,
        hidden_by_default: true,
      });
      blocks.push({
        id: seedId(T.block, ++b),
        program_version_id: versionId,
        page_id: hiddenId,
        position: 1,
        type: 'text',
        props: {
          md: 'Bu sayfa yalnız ölçek puanı yüksek çıkan danışana gösterilir (örnek kural).',
        },
      });
    }
  });

  const firstHidden = pages.find((x) => x.hidden_by_default);
  const sampleRule: Omit<Rule, 'id'> = {
    name: 'Örnek: yüksek başlangıç puanı',
    enabled: true,
    priority: 10,
    trigger: { event: 'assessment_completed', ref: 'baslangic_olcegi' },
    when: { fact: 'assessment.baslangic_olcegi.score', op: 'gte', value: 15 },
    actions: [
      { type: 'show_page', pageId: firstHidden?.id ?? '' },
      { type: 'alert_expert', severity: 'high' },
    ],
  };
  const rules = [
    {
      id: seedId(T.rule, 1),
      program_version_id: versionId,
      name: sampleRule.name,
      enabled: sampleRule.enabled,
      priority: sampleRule.priority,
      trigger_event: sampleRule.trigger.event,
      trigger_ref: sampleRule.trigger.ref ?? null,
      condition: sampleRule.when,
      actions: sampleRule.actions,
    },
  ];

  // ---- Fiyatlar (YER TUTUCU) ve gelir paylaşımı (karar: 50/50) ----
  const validFrom = '2026-01-01T00:00:00Z';
  const priceLists = [
    { id: seedId(T.price, 1), item_code: 'intake', track_code: null, amount_kurus: 0 },
    { id: seedId(T.price, 2), item_code: 'program', track_code: 'short_20', amount_kurus: 100_00 },
    {
      id: seedId(T.price, 3),
      item_code: 'program',
      track_code: 'classic_50',
      amount_kurus: 200_00,
    },
    {
      id: seedId(T.price, 4),
      item_code: 'extra_week',
      track_code: 'short_20',
      amount_kurus: 10_00,
    },
    {
      id: seedId(T.price, 5),
      item_code: 'extra_week',
      track_code: 'classic_50',
      amount_kurus: 20_00,
    },
    {
      id: seedId(T.price, 6),
      item_code: 'single_session',
      track_code: 'classic_50',
      amount_kurus: 20_00,
    },
  ].map((x) => ({
    ...x,
    project_id: null,
    currency: 'TRY',
    options: { test: true },
    valid_from: validFrom,
  }));
  const revenueSplits = ['program', 'extra_week', 'single_session'].map((item, i) => ({
    id: seedId(T.split, i + 1),
    item_code: item,
    expert_share_bp: 5000,
    basis: 'net_of_vat_and_fees',
    valid_from: validFrom,
  }));

  // ---- Kayıtlar: ilk danışanlar aktif programda ----
  const firstExpert = users.find((u) => u.expert)?.id ?? '';
  const clients = users.filter((u) => u.roles.length === 1 && u.roles[0] === 'client');
  const firstWeek = weeks[0];
  const activeCount = Math.min(4, clients.length);
  const enrollments = clients.slice(0, activeCount).map((c, i) => ({
    id: seedId(T.enrollment, i + 1),
    client_id: c.id,
    expert_id: firstExpert,
    program_version_id: versionId,
    track_code: i === activeCount - 1 ? 'classic_50' : 'short_20',
    start_module_id: modules[0]?.id ?? '',
    status: 'active' as const,
    started_at: validFrom,
  }));
  const enrollmentWeeks = firstWeek
    ? enrollments.map((e, i) => ({
        id: seedId(T.enrollmentWeek, i + 1),
        enrollment_id: e.id,
        program_version_id: versionId,
        week_id: firstWeek.id,
        seq: 1,
        state: 'open' as const,
        opened_at: validFrom,
      }))
    : [];

  return {
    users,
    expertTitles: EXPERT_TITLES,
    tracks: TRACKS,
    priceItems: PRICE_ITEMS,
    program: { id: programId, code: 'ornek_program', name: 'Örnek program (test)' },
    version: { id: versionId, program_id: programId, version: 1 },
    modules,
    weeks,
    days,
    pages,
    blocks,
    rules,
    priceLists,
    revenueSplits,
    enrollments,
    enrollmentWeeks,
  };
}

export type Seed = ReturnType<typeof buildSeed>;
