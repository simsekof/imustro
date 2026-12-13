/**
 * Test verisi: tamamen UYDURMA. Gerçek kişi, gerçek danışan verisi yok.
 *
 * - Deterministik: aynı girdi her seferinde aynı kimlikleri üretir, böylece
 *   üretici tekrar tekrar çalıştırılabilir (upsert) ve kopya oluşmaz.
 * - E-postalar `.invalid` alan adında (RFC 2606): hiçbir yere posta gitmez.
 * - Fiyatlar yer tutucudur; gerçek fiyatları yönetici panelden girer.
 */
import { AssessmentDefinition, type Block, type Rule, scoreAssessment } from '@imustro/shared';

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
  workspace: 14,
  assessment: 15,
  assessmentVersion: 16,
  assignment: 17,
  response: 18,
} as const;

/** Migration'ın açtığı platform (Imustro) çalışma alanı. */
export const PLATFORM_WORKSPACE_ID = '00000000-0000-4000-9000-000000000001';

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
    workspace_id: PLATFORM_WORKSPACE_ID,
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

  // ---- Çalışma alanları: platform (Imustro) + bir örnek klinik ----
  const clinicId = seedId(T.workspace, 1);
  const clinicUsers: SeedUser[] = [
    {
      id: seedId(T.user, 2000),
      email: `klinik-sahibi@${TEST_EMAIL_DOMAIN}`,
      displayName: 'Test Klinik Sahibi',
      roles: ['client', 'expert'],
      expert: { titleCode: 'clinical_psychologist', bio: 'Örnek kliniğin sahibi. Test hesabı.' },
    },
    {
      id: seedId(T.user, 2001),
      email: `klinik-uzman@${TEST_EMAIL_DOMAIN}`,
      displayName: 'Test Klinik Uzmanı',
      roles: ['client', 'expert'],
      expert: { titleCode: 'psychological_counselor', bio: 'Örnek klinikte uzman. Test hesabı.' },
    },
    ...[0, 1, 2].map((i) => ({
      id: seedId(T.user, 2100 + i),
      email: `klinik-danisan${i + 1}@${TEST_EMAIL_DOMAIN}`,
      displayName: `${FIRST[(i + 6) % FIRST.length]} ${LAST[(i * 7 + 3) % LAST.length]}`,
      roles: ['client' as const],
    })),
  ];
  users.push(...clinicUsers);
  const [clinicOwner, clinicExpert, ...clinicClients] = clinicUsers;
  const workspaces = [
    {
      id: clinicId,
      slug: 'ornek-klinik',
      name: 'Örnek Klinik (test)',
      kind: 'clinic' as const,
      branding: { primary_color: '#2E6F5E', accent_color: '#F2B544', tagline: 'Test kliniği' },
    },
  ];
  const enrolledClient = new Set(enrollments.map((e) => e.client_id));
  const members = [
    ...users
      .filter((u) => u.roles.includes('admin'))
      .map((u) => ({ workspace_id: PLATFORM_WORKSPACE_ID, user_id: u.id, role: 'owner' })),
    ...users
      .filter((u) => u.expert && !clinicUsers.includes(u))
      .map((u) => ({ workspace_id: PLATFORM_WORKSPACE_ID, user_id: u.id, role: 'expert' })),
    { workspace_id: clinicId, user_id: clinicOwner?.id ?? '', role: 'owner' },
    { workspace_id: clinicId, user_id: clinicExpert?.id ?? '', role: 'expert' },
  ].map((m) => ({ ...m, expert_id: null as string | null }));
  // Danışanlar sorumlu uzmanlarına bağlıdır (sonra eklenir: uzman önce üye olmalı).
  const clientMembers = [
    ...clients.map((c) => ({
      workspace_id: PLATFORM_WORKSPACE_ID,
      user_id: c.id,
      role: 'client',
      expert_id: enrolledClient.has(c.id) ? firstExpert : null,
    })),
    ...clinicClients.map((c) => ({
      workspace_id: clinicId,
      user_id: c.id,
      role: 'client',
      expert_id: clinicExpert?.id ?? null,
    })),
  ];

  // ---- Ölçekler: UYDURMA örnekler (gerçek, lisanslı ölçek metni değil) ----
  const choice = (id: string, text: string, reverse = false) => ({
    id,
    type: 'choice' as const,
    text,
    reverse,
    options: ['Hiç', 'Birkaç gün', 'Günlerin yarısından fazlası', 'Neredeyse her gün'].map(
      (label, value) => ({ value, label }),
    ),
  });
  const screening = AssessmentDefinition.parse({
    instructions: 'Son iki haftada aşağıdakileri ne sıklıkla yaşadınız? (Örnek, test ölçeği)',
    items: [
      choice('q1', 'Gün içinde gergin hissettim.'),
      choice('q2', 'Uykuya dalmakta zorlandım.'),
      choice('q3', 'Kendimi dinlenmiş hissettim.', true),
      choice('q4', 'Odaklanmakta zorlandım.'),
      choice('q5', 'Gün içinde keyif aldığım anlar oldu.', true),
      { id: 'not', type: 'text', text: 'Eklemek istediğiniz bir şey var mı?' },
    ],
    scales: [
      {
        code: 'toplam',
        label: 'Toplam puan',
        method: 'sum',
        items: ['q1', 'q2', 'q3', 'q4', 'q5'],
        bands: [
          { min: 0, max: 4, label: 'Düşük' },
          { min: 5, max: 9, label: 'Orta' },
          { min: 10, max: 15, label: 'Yüksek', flag: true },
        ],
      },
    ],
  });
  const mood = AssessmentDefinition.parse({
    items: [
      { id: 'duygu', type: 'number', text: 'Bu hafta genel ruh halin (0-10)?', min: 0, max: 10 },
      { id: 'enerji', type: 'number', text: 'Bu hafta enerjin (0-10)?', min: 0, max: 10 },
    ],
    scales: [
      { code: 'ortalama', label: 'Haftalık ortalama', method: 'mean', items: ['duygu', 'enerji'] },
    ],
  });
  const assessments = [
    {
      id: seedId(T.assessment, 1),
      workspace_id: null as string | null,
      code: 'ornek_tarama',
      name: 'Örnek tarama ölçeği (test)',
      description: 'Uydurma, 5 maddelik örnek ölçek. Gerçek bir ölçek değildir.',
      source_note: 'Test için üretilmiştir.',
      copyable: true,
    },
    {
      id: seedId(T.assessment, 2),
      workspace_id: clinicId as string | null,
      code: 'haftalik_duygu',
      name: 'Haftalık duygu takibi (klinik)',
      description: 'Örnek kliniğin kendi kısa ölçeği.',
      source_note: '',
      copyable: true,
    },
  ];
  const assessmentVersions = [
    {
      id: seedId(T.assessmentVersion, 1),
      assessment_id: seedId(T.assessment, 1),
      version: 1,
      definition: screening,
    },
    {
      id: seedId(T.assessmentVersion, 2),
      assessment_id: seedId(T.assessment, 2),
      version: 1,
      definition: mood,
    },
  ];

  // Gelişim için: her klinik danışanına 14 günde bir tekrarlanan tarama; 3 uygulama dolu, 1 bekliyor.
  const DAY = 86_400_000;
  const seriesStart = Date.parse('2026-11-01T09:00:00Z');
  const assignments: {
    id: string;
    workspace_id: string;
    client_id: string;
    assessment_version_id: string;
    assigned_by: string | null;
    available_from: string;
    due_at: string;
    repeat_every_days: number;
    series_id: string;
    share_results_with_client: boolean;
  }[] = [];
  const responses: {
    id: string;
    assignment_id: string;
    workspace_id: string;
    client_id: string;
    assessment_version_id: string;
    answers: Record<string, number | string>;
    scores: ReturnType<typeof scoreAssessment>;
    submitted_at: string;
  }[] = [];
  clinicClients.forEach((c, ci) => {
    const series = seedId(T.assignment, 10_000 + ci);
    for (let k = 0; k < 4; k++) {
      const from = seriesStart + k * 14 * DAY;
      const id = seedId(T.assignment, ci * 10 + k + 1);
      assignments.push({
        id,
        workspace_id: clinicId,
        client_id: c.id,
        assessment_version_id: seedId(T.assessmentVersion, 1),
        assigned_by: clinicExpert?.id ?? null,
        available_from: new Date(from).toISOString(),
        due_at: new Date(from + 3 * DAY).toISOString(),
        repeat_every_days: 14,
        series_id: series,
        share_results_with_client: ci === 0,
      });
      if (k < 3) {
        // Puan zamanla düşer (iyileşme örneği); deterministik.
        const level = Math.max(0, 3 - k - (ci % 2));
        const answers = { q1: level, q2: Math.min(3, level + 1), q3: 3 - level, q4: level, q5: 2 };
        responses.push({
          id: seedId(T.response, ci * 10 + k + 1),
          assignment_id: id,
          workspace_id: clinicId,
          client_id: c.id,
          assessment_version_id: seedId(T.assessmentVersion, 1),
          answers,
          scores: scoreAssessment(screening, answers),
          submitted_at: new Date(from + DAY).toISOString(),
        });
      }
    }
  });

  return {
    workspaces,
    members,
    clientMembers,
    assessments,
    assessmentVersions,
    assignments,
    responses,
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
