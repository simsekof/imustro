/**
 * Test verisini düz SQL olarak yazar. Yalnız veritabanı testleri için:
 * scripts/db-test.sh bunu boş bir Postgres'e uygulayarak üretilen verinin
 * şemaya ve kısıtlara uyduğunu doğrular.
 */
import { buildSeed } from './data.js';

const s = buildSeed();
const lit = (v: unknown): string => {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  if (typeof v === 'object') return `'${JSON.stringify(v).replaceAll("'", "''")}'::jsonb`;
  return `'${String(v).replaceAll("'", "''")}'`;
};
const insert = (table: string, rows: object[]): string =>
  rows.length === 0
    ? ''
    : `insert into ${table} (${Object.keys(rows[0] as object).join(', ')}) values\n${rows
        .map((r) => `  (${Object.values(r).map(lit).join(', ')})`)
        .join(',\n')};\n`;

const out: string[] = ['begin;'];
out.push(
  insert(
    'auth.users',
    s.users.map((u) => ({ id: u.id, email: u.email })),
  ),
);
for (const u of s.users)
  out.push(
    `update public.profiles set display_name = ${lit(u.displayName)} where id = ${lit(u.id)};`,
  );
out.push(
  insert(
    'public.user_roles',
    s.users.flatMap((u) =>
      u.roles.filter((r) => r !== 'client').map((role) => ({ user_id: u.id, role })),
    ),
  ),
);
out.push(insert('public.expert_titles', s.expertTitles));
out.push(insert('public.tracks', s.tracks));
out.push(insert('public.price_items', s.priceItems));
out.push(
  insert(
    'public.experts',
    s.users
      .filter((u) => u.expert)
      .map((u) => ({
        user_id: u.id,
        title_code: u.expert?.titleCode,
        bio: u.expert?.bio,
        status: 'approved',
      })),
  ),
);
out.push(insert('public.programs', [s.program]));
out.push(insert('public.program_versions', [s.version]));
for (const [t, rows] of [
  ['modules', s.modules],
  ['weeks', s.weeks],
  ['days', s.days],
  ['pages', s.pages],
  ['blocks', s.blocks],
  ['rules', s.rules],
] as const) {
  out.push(insert(`public.${t}`, rows as object[]));
}
out.push(
  `update public.program_versions set status = 'published' where id = ${lit(s.version.id)};`,
);
out.push(insert('public.price_lists', s.priceLists));
out.push(insert('public.revenue_splits', s.revenueSplits));
out.push(insert('public.enrollments', s.enrollments));
out.push(insert('public.enrollment_weeks', s.enrollmentWeeks));
out.push('commit;');
process.stdout.write(out.filter(Boolean).join('\n'));
