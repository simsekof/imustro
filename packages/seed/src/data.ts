/**
 * Test verisi: tamamen UYDURMA. Gerçek kişi, gerçek danışan verisi yok.
 *
 * - Deterministik: aynı girdi her seferinde aynı kimlikleri üretir, böylece
 *   üretici tekrar tekrar çalıştırılabilir (upsert) ve kopya oluşmaz.
 * - E-postalar `.invalid` alan adında (RFC 2606): hiçbir yere posta gitmez.
 * - Fiyatlar yer tutucudur; gerçek fiyatları yönetici panelden girer.
 */
import { type Block, InstrumentDefinition, type Rule, scoreResponse } from '@imustro/shared';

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
  instrument: 15,
  instrumentVersion: 16,
  assignment: 17,
  response: 18,
  invite: 19,
  track: 20,
  room: 21,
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

export type WorkspaceRole = 'owner' | 'admin' | 'expert' | 'secretary' | 'client';

export interface SeedUser {
  id: string;
  email: string;
  displayName: string;
  platformAdmin?: boolean;
  /** Hangi çalışma alanında hangi rollerle. */
  memberships: { workspace: WorkspaceKey; roles: WorkspaceRole[] }[];
  expert?: { titleCode: string; bio: string };
}

/** Demo çalışma alanları: platform (ortak kütüphane), bir klinik, bir tek uzman. */
export const WORKSPACES = {
  platform: {
    id: seedId(T.workspace, 1),
    kind: 'platform',
    slug: 'imustro-platform',
    name: 'Imustro',
    branding: { display_name: 'Imustro', primary_color: '#3d6b5a', accent_color: '#e0a458' },
  },
  clinic: {
    id: seedId(T.workspace, 2),
    kind: 'clinic',
    slug: 'demo-klinik',
    name: 'Demo Klinik (test)',
    branding: { display_name: 'Demo Klinik', primary_color: '#2c5282', accent_color: '#dd6b20' },
  },
  solo: {
    id: seedId(T.workspace, 3),
    kind: 'solo',
    slug: 'demo-uzman',
    name: 'Demo Uzman (test)',
    branding: {
      display_name: 'Demo Uzman Danışmanlık',
      primary_color: '#6b46c1',
      accent_color: '#38a169',
    },
  },
} as const;
export type WorkspaceKey = keyof typeof WORKSPACES;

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

/** Platform varsayılan seans türleri (kimlikler sabit: fiyat listeleri bunlara bağlı). */
export const TRACKS = [
  { id: seedId(T.track, 1), code: 'short_20', name: 'Kısa program (20 dk)', session_minutes: 20 },
  {
    id: seedId(T.track, 2),
    code: 'classic_50',
    name: 'Klasik program (50 dk)',
    session_minutes: 50,
  },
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
  // Platform yöneticisi (Imustro ekibi) aynı zamanda kendi çalışma alanının sahibi.
  users.push({
    id: seedId(T.user, 1),
    email: `yonetici@${TEST_EMAIL_DOMAIN}`,
    displayName: 'Test Platform Yöneticisi',
    platformAdmin: true,
    memberships: [{ workspace: 'platform', roles: ['owner'] }],
  });
  users.push({
    id: seedId(T.user, 2),
    email: `klinik@${TEST_EMAIL_DOMAIN}`,
    displayName: 'Test Klinik Sahibi',
    memberships: [{ workspace: 'clinic', roles: ['owner'] }],
  });
  // Uzman 1-2 klinikte; uzman 3 kendi başına çalışıyor (sahip + uzman).
  EXPERT_TITLES.forEach((t, i) => {
    users.push({
      id: seedId(T.user, 100 + i),
      email: `uzman${i + 1}@${TEST_EMAIL_DOMAIN}`,
      displayName: `Test Uzman ${i + 1}`,
      memberships:
        i < 2
          ? [{ workspace: 'clinic', roles: ['expert'] }]
          : [{ workspace: 'solo', roles: ['owner', 'expert'] }],
      expert: { titleCode: t.code, bio: `${t.name}. Bu bir test hesabıdır.` },
    });
  });
  // Klinik sekreteri: takvimi yönetir, terapi bilgisini görmez.
  users.push({
    id: seedId(T.user, 200),
    email: `sekreter@${TEST_EMAIL_DOMAIN}`,
    displayName: 'Test Sekreter',
    memberships: [{ workspace: 'clinic', roles: ['secretary'] }],
  });
  for (let i = 0; i < opts.clients; i++) {
    users.push({
      id: seedId(T.user, 1000 + i),
      email: `danisan${i + 1}@${TEST_EMAIL_DOMAIN}`,
      displayName: `${FIRST[i % FIRST.length]} ${LAST[(i * 5) % LAST.length]}`,
      // Son iki danışan tek uzmanın, diğerleri kliniğin danışanı.
      memberships: [{ workspace: i >= opts.clients - 2 ? 'solo' : 'clinic', roles: ['client'] }],
    });
  }
  const memberships = users.flatMap((u) =>
    u.memberships.flatMap((m) =>
      m.roles.map((role) => ({ workspace_id: WORKSPACES[m.workspace].id, user_id: u.id, role })),
    ),
  );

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
          kind === 1 || kind === 2
            ? {
                // Depoda gerçek dosya olmadığı için örnek veride medya yerine not.
                type: 'text',
                props: {
                  md: `Örnek ekran: buraya panelden bir ${kind === 1 ? 'video' : 'ses kaydı'} eklenecek.`,
                },
              }
            : {
                type: 'exercise',
                props: {
                  // Aşağıdaki "Duygu günlüğü" egzersiz formu (kütüphane).
                  instrumentVersionId: seedId(T.instrumentVersion, 3),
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

  // ---- Fiyatlar (YER TUTUCU) klinikte; gelir paylaşımı (karar: 50/50) yalnız platform hizmetinde ----
  const validFrom = '2026-01-01T00:00:00Z';
  const [short, classic] = TRACKS;
  const priceLists = [
    { id: seedId(T.price, 1), item_code: 'intake', track_id: null, amount_kurus: 0 },
    { id: seedId(T.price, 2), item_code: 'program', track_id: short?.id, amount_kurus: 100_00 },
    { id: seedId(T.price, 3), item_code: 'program', track_id: classic?.id, amount_kurus: 200_00 },
    { id: seedId(T.price, 4), item_code: 'extra_week', track_id: short?.id, amount_kurus: 10_00 },
    { id: seedId(T.price, 5), item_code: 'extra_week', track_id: classic?.id, amount_kurus: 20_00 },
    {
      id: seedId(T.price, 6),
      item_code: 'single_session',
      track_id: classic?.id,
      amount_kurus: 20_00,
    },
  ].map((x) => ({
    ...x,
    workspace_id: WORKSPACES.clinic.id,
    project_id: null,
    currency: 'TRY',
    options: { test: true },
    valid_from: validFrom,
  }));
  const revenueSplits = ['program', 'extra_week', 'single_session'].map((item, i) => ({
    id: seedId(T.split, i + 1),
    workspace_id: WORKSPACES.platform.id,
    item_code: item,
    expert_share_bp: 5000,
    basis: 'net_of_vat_and_fees',
    valid_from: validFrom,
  }));

  // ---- Ölçme araçları: kütüphanede bir örnek ölçek, klinikte kendi ölçeği ----
  // Sorular UYDURMADIR (lisanslı ölçek metni kullanılmaz).
  const libraryDef = InstrumentDefinition.parse({
    items: [
      ...[
        'Bu hafta kendimi gergin hissettim.',
        'Günlük işlerime odaklanmakta zorlandım.',
        'Uykum dinlendiriciydi.',
        'Kendime zaman ayırabildim.',
      ].map((text, i) => ({
        id: `m${i + 1}`,
        text,
        type: 'single_choice' as const,
        reverse: i >= 2,
        options: ['Hiç', 'Birkaç gün', 'Günlerin yarısından çoğu', 'Neredeyse her gün'].map(
          (label, value) => ({ value, label }),
        ),
      })),
      {
        id: 'genel',
        text: 'Bu haftayı 0-10 arasında puanla.',
        type: 'number' as const,
        min: 0,
        max: 10,
        required: false,
      },
      {
        id: 'not',
        text: 'Eklemek istediğin bir şey var mı?',
        type: 'text' as const,
        required: false,
      },
    ],
    scoring: {
      total: { method: 'sum', items: ['m1', 'm2', 'm3', 'm4'] },
      subscales: [
        { code: 'zorlanma', name: 'Zorlanma', method: 'mean', items: ['m1', 'm2'] },
        { code: 'ozbakim', name: 'Öz bakım', method: 'mean', items: ['m3', 'm4'] },
      ],
      bands: [
        { scale: 'total', min: 0, max: 4, label: 'Olağan', level: 0 },
        { scale: 'total', min: 5, max: 8, label: 'Hafif', level: 1 },
        { scale: 'total', min: 9, max: 12, label: 'Belirgin', level: 2 },
      ],
    },
  });
  const clinicDef = InstrumentDefinition.parse({
    items: [
      { id: 'uyku', text: 'Kaç saat uyudun?', type: 'number', min: 0, max: 16 },
      {
        id: 'destek',
        text: 'Bu hafta kimlerden destek aldın?',
        type: 'multi_choice',
        required: false,
        options: [
          { value: 1, label: 'Aile' },
          { value: 1, label: 'Arkadaş' },
          { value: 1, label: 'İş/okul' },
        ],
      },
    ],
  });
  const exerciseDef = InstrumentDefinition.parse({
    instructions: 'Gün içinde fark ettiğin bir duyguyu ve onu neyin tetiklediğini yaz.',
    items: [
      { id: 'durum', text: 'Ne oldu?', type: 'text', multiline: true },
      { id: 'duygu', text: 'Ne hissettin?', type: 'text' },
      {
        id: 'yogunluk',
        text: 'Duygunun yoğunluğu',
        type: 'number',
        min: 0,
        max: 10,
        display: 'slider',
      },
      {
        id: 'nefes',
        text: 'Nefes egzersizini yaptım',
        type: 'single_choice',
        display: 'checkbox',
        required: false,
        options: [
          { value: 0, label: 'Hayır' },
          { value: 1, label: 'Evet' },
        ],
      },
    ],
  });
  const instruments = [
    {
      id: seedId(T.instrument, 1),
      workspace_id: WORKSPACES.platform.id,
      code: 'haftalik_iyi_olus',
      name: 'Haftalık iyi oluş kontrolü (örnek)',
      visibility: 'library',
      license_note: 'Imustro tarafından yazılmış örnek sorular; test amaçlı.',
      purpose: 'assessment',
      exercise_settings: {},
    },
    {
      id: seedId(T.instrument, 2),
      workspace_id: WORKSPACES.clinic.id,
      code: 'uyku_destek',
      name: 'Uyku ve destek (kliniğin kendi formu)',
      visibility: 'private',
      license_note: '',
      purpose: 'assessment',
      exercise_settings: {},
    },
    {
      id: seedId(T.instrument, 3),
      workspace_id: WORKSPACES.platform.id,
      code: 'duygu_gunlugu',
      name: 'Duygu günlüğü (örnek egzersiz)',
      visibility: 'library',
      license_note: 'Imustro tarafından yazılmış örnek egzersiz; test amaçlı.',
      purpose: 'exercise',
      exercise_settings: {
        reminder: { mode: 'daily', time: '20:00', clientCanChange: true },
        shareWithExpert: true,
      },
    },
  ];
  const instrumentVersions = [
    {
      id: seedId(T.instrumentVersion, 1),
      instrument_id: instruments[0]?.id ?? '',
      version: 1,
      definition: libraryDef,
    },
    {
      id: seedId(T.instrumentVersion, 2),
      instrument_id: instruments[1]?.id ?? '',
      version: 1,
      definition: clinicDef,
    },
    {
      id: seedId(T.instrumentVersion, 3),
      instrument_id: instruments[2]?.id ?? '',
      version: 1,
      definition: exerciseDef,
    },
  ];

  // ---- Kayıtlar: kliniğin ilk danışanları aktif programda ----
  const clinicExpert = users.find((u) => u.expert)?.id ?? '';
  const clinicClients = users.filter((u) =>
    u.memberships.some((m) => m.workspace === 'clinic' && m.roles.includes('client')),
  );
  const firstWeek = weeks[0];
  const activeCount = Math.min(4, clinicClients.length);
  const enrollments = clinicClients.slice(0, activeCount).map((c, i) => ({
    id: seedId(T.enrollment, i + 1),
    workspace_id: WORKSPACES.clinic.id,
    client_id: c.id,
    expert_id: clinicExpert,
    program_version_id: versionId,
    track_id: (i === activeCount - 1 ? classic : short)?.id ?? '',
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

  // İlk danışana haftalık tekrarlı ölçek ataması ve 3 haftalık geçmiş (gelişim grafiği için).
  const firstEnrollment = enrollments[0];
  const assignments = firstEnrollment
    ? [
        {
          id: seedId(T.assignment, 1),
          workspace_id: WORKSPACES.clinic.id,
          client_id: firstEnrollment.client_id,
          expert_id: clinicExpert,
          instrument_version_id: instrumentVersions[0]?.id ?? '',
          enrollment_id: firstEnrollment.id,
          schedule: { type: 'recurring', everyDays: 7, times: 12 },
          note: 'Her hafta görüşmeden önce doldur.',
        },
      ]
    : [];
  const sampleAnswers = [
    { m1: 3, m2: 2, m3: 1, m4: 0, genel: 3 },
    { m1: 2, m2: 2, m3: 1, m4: 1, genel: 5 },
    { m1: 1, m2: 1, m3: 2, m4: 2, genel: 7 },
  ];
  const responses = firstEnrollment
    ? sampleAnswers.map((answers, i) => ({
        id: seedId(T.response, i + 1),
        workspace_id: WORKSPACES.clinic.id,
        client_id: firstEnrollment.client_id,
        instrument_version_id: instrumentVersions[0]?.id ?? '',
        instrument_id: instruments[0]?.id ?? '',
        assignment_id: assignments[0]?.id ?? null,
        enrollment_id: firstEnrollment.id,
        answers,
        scores: scoreResponse(libraryDef, answers),
        submitted_at: new Date(Date.parse(validFrom) + i * 7 * 86_400_000).toISOString(),
      }))
    : [];

  const invites = [
    {
      id: seedId(T.invite, 1),
      workspace_id: WORKSPACES.clinic.id,
      code: 'DEMOKLINIK',
      role: 'client',
    },
    {
      id: seedId(T.invite, 2),
      workspace_id: WORKSPACES.solo.id,
      code: 'DEMOUZMAN2',
      role: 'client',
    },
  ];

  // Klinikte örnek görüşme odaları (açık saatler yönetici panelinden değişir).
  const weekdays = [1, 2, 3, 4, 5];
  const rooms = ['Oda 1', 'Oda 2', 'Oyun odası'].map((name, i) => ({
    id: seedId(T.room, i + 1),
    workspace_id: WORKSPACES.clinic.id,
    name,
    note: i === 2 ? 'Çocuk görüşmeleri için' : '',
    hours: weekdays.map((weekday) => ({ weekday, start: '09:00', end: '20:00' })),
    sort: i,
  }));

  return {
    users,
    rooms,
    workspaces: Object.values(WORKSPACES),
    memberships,
    invites,
    expertTitles: EXPERT_TITLES,
    tracks: TRACKS,
    priceItems: PRICE_ITEMS,
    program: {
      id: programId,
      workspace_id: WORKSPACES.platform.id,
      code: 'ornek_program',
      name: 'Örnek 12 haftalık program (test)',
      kind: 'course' as const,
      visibility: 'library' as const,
    },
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
    instruments,
    instrumentVersions,
    assignments,
    responses,
  };
}

export type Seed = ReturnType<typeof buildSeed>;
