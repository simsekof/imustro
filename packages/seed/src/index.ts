/**
 * Test verisi yükleyici.
 *
 * Kullanım (yerel veya test Supabase projesi):
 *   IMUSTRO_ENV=test SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... SEED_PASSWORD=... pnpm --filter @imustro/seed seed
 *
 * Güvenlik kilitleri:
 *  1. IMUSTRO_ENV "local" veya "test" olmalı.
 *  2. Veritabanında test alan adı dışında tek bir kullanıcı bile varsa durur:
 *     gerçek kişilerin olduğu bir ortama asla test verisi yazılmaz.
 * Tekrar çalıştırılabilir: sabit kimliklerle upsert yapar.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { buildSeed, TEST_EMAIL_DOMAIN } from './data.js';

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`${name} ortam değişkeni gerekli`);
  return v;
}

async function assertTestOnlyDatabase(db: SupabaseClient): Promise<void> {
  for (let page = 1; ; page++) {
    const { data, error } = await db.auth.admin.listUsers({ page, perPage: 1000 });
    if (error) throw error;
    const real = data.users.find((u) => !u.email?.endsWith(`@${TEST_EMAIL_DOMAIN}`));
    if (real)
      throw new Error('Bu veritabanında test dışı kullanıcı var; test verisi yazılmayacak.');
    if (data.users.length < 1000) return;
  }
}

async function upsert(
  db: SupabaseClient,
  table: string,
  rows: object[],
  onConflict = 'id',
): Promise<void> {
  if (rows.length === 0) return;
  const { error } = await db.from(table).upsert(rows, { onConflict });
  if (error) throw new Error(`${table}: ${error.message}`);
}

async function main(): Promise<void> {
  const stage = env('IMUSTRO_ENV');
  if (stage !== 'local' && stage !== 'test')
    throw new Error('Test verisi yalnız local/test ortamına yazılır');

  const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const password = env('SEED_PASSWORD');
  await assertTestOnlyDatabase(db);

  const s = buildSeed();

  // Kullanıcılar: profil veritabanı tetikleyicisiyle oluşur; roller çalışma alanında.
  for (const u of s.users) {
    const { error } = await db.auth.admin.createUser({
      id: u.id,
      email: u.email,
      password,
      email_confirm: true,
    });
    if (error && !/already|exists|registered/i.test(error.message)) throw error;
  }
  await upsert(
    db,
    'profiles',
    s.users.map((u) => ({ id: u.id, display_name: u.displayName })),
  );
  await upsert(
    db,
    'platform_admins',
    s.users.filter((u) => u.platformAdmin).map((u) => ({ user_id: u.id })),
    'user_id',
  );
  await upsert(
    db,
    'workspaces',
    s.workspaces.map((w) => ({ id: w.id, kind: w.kind, slug: w.slug, name: w.name })),
  );
  await upsert(
    db,
    'workspace_branding',
    s.workspaces.map((w) => ({ workspace_id: w.id, ...w.branding })),
    'workspace_id',
  );
  await upsert(db, 'workspace_members', s.memberships, 'workspace_id,user_id,role');
  await upsert(db, 'workspace_invites', s.invites);
  // Odalar yalnız eksikse eklenir (yöneticinin düzenlemesi korunur).
  {
    const { error } = await db
      .from('rooms')
      .upsert(s.rooms, { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw new Error(`rooms: ${error.message}`);
  }

  await upsert(db, 'expert_titles', s.expertTitles, 'code');
  await upsert(db, 'tracks', s.tracks);
  await upsert(db, 'price_items', s.priceItems, 'code');
  await upsert(
    db,
    'experts',
    s.users
      .filter((u) => u.expert)
      .map((u) => ({
        user_id: u.id,
        title_code: u.expert?.titleCode,
        bio: u.expert?.bio,
        status: 'verified',
        verified_at: new Date().toISOString(),
      })),
    'user_id',
  );

  // İçerik: sürüm zaten yayındaysa dokunulmaz (yayınlanmış içerik değişmez).
  const { data: existing, error: vErr } = await db
    .from('program_versions')
    .select('status')
    .eq('id', s.version.id)
    .maybeSingle();
  if (vErr) throw vErr;
  if (!existing || existing.status === 'draft') {
    await upsert(db, 'programs', [s.program]);
    await upsert(db, 'program_versions', [s.version]);
    await upsert(db, 'modules', s.modules);
    await upsert(db, 'weeks', s.weeks);
    await upsert(db, 'days', s.days);
    await upsert(db, 'pages', s.pages);
    await upsert(db, 'blocks', s.blocks);
    await upsert(db, 'rules', s.rules);
    const { error } = await db
      .from('program_versions')
      .update({ status: 'published' })
      .eq('id', s.version.id);
    if (error) throw error;
  }

  // Yürürlüğe girmiş / yayınlanmış / yalnız eklenen kayıtlar değişmez: yalnız eksikse eklenir.
  for (const [table, rows] of [
    ['price_lists', s.priceLists],
    ['revenue_splits', s.revenueSplits],
    ['instruments', s.instruments],
    ['instrument_versions', s.instrumentVersions],
  ] as const) {
    const { error } = await db
      .from(table)
      .upsert(rows as object[], { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw new Error(`${table}: ${error.message}`);
  }
  const { error: ivErr } = await db
    .from('instrument_versions')
    .update({ status: 'published' })
    .in(
      'id',
      s.instrumentVersions.map((v) => v.id),
    )
    .eq('status', 'draft');
  if (ivErr) throw ivErr;

  await upsert(db, 'enrollments', s.enrollments);
  for (const [table, rows] of [
    ['enrollment_weeks', s.enrollmentWeeks],
    ['assignments', s.assignments],
    ['assessment_responses', s.responses],
  ] as const) {
    const { error } = await db
      .from(table)
      .upsert(rows as object[], { onConflict: 'id', ignoreDuplicates: true });
    if (error) throw new Error(`${table}: ${error.message}`);
  }

  console.log(
    `Test verisi hazır: ${s.workspaces.length} çalışma alanı, ${s.users.length} kullanıcı, ${s.weeks.length} hafta, ${s.pages.length} sayfa, ${s.instruments.length} ölçek, ${s.responses.length} ölçüm, ${s.enrollments.length} aktif kayıt.`,
  );
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
