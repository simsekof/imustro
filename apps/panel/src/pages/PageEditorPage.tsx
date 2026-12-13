import type { BlockType } from '@imustro/shared';
import { type CSSProperties, useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ConfirmButton } from '../components/ConfirmButton';
import {
  BLOCK_LABEL,
  blockProblem,
  emptyProps,
  MEDIA_TYPES,
  nextPosition,
} from '../lib/contentTree';
import { supabase } from '../lib/supabase';

interface PageInfo {
  id: string;
  title: string;
  required: boolean;
  hidden_by_default: boolean;
  program_version_id: string;
  program_versions: { status: string; programs: { workspace_id: string; name: string } };
}
interface BlockRow {
  id: string;
  position: number;
  type: string;
  props: Record<string, unknown>;
}
interface InstrumentOption {
  versionId: string;
  label: string;
  purpose: 'assessment' | 'exercise';
}
interface TextStyle {
  align?: 'start' | 'center' | 'end';
  font?: 'body' | 'serif' | 'display';
  size?: 's' | 'm' | 'l' | 'xl';
}

const ADDABLE: BlockType[] = ['text', 'assessment', 'exercise'];

/**
 * Sayfa düzenleyicisi: sayfanın blokları (metin, ölçek, egzersiz) ve telefon
 * önizlemesi. Her blok ayrı kaydedilir; sayfa yalnız TASLAK sürümde düzenlenir.
 * Görsel, video ve ses blokları medya depolaması bağlanınca açılacak.
 */
export function PageEditorPage() {
  const { id: programId, pageId } = useParams();
  const { current, roles } = useAuth();
  const [page, setPage] = useState<PageInfo | null>(null);
  const [blocks, setBlocks] = useState<BlockRow[]>([]);
  const [instruments, setInstruments] = useState<InstrumentOption[]>([]);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const load = useCallback(async () => {
    if (!pageId) return;
    // Sayfanın sürümüne doğrudan yabancı anahtarı yok (haftaya bileşik anahtarla bağlı):
    // sürüm ve program bilgisi ikinci sorguda okunur.
    const [p, b] = await Promise.all([
      supabase
        .from('pages')
        .select('id, title, required, hidden_by_default, program_version_id')
        .eq('id', pageId)
        .single(),
      supabase
        .from('blocks')
        .select('id, position, type, props')
        .eq('page_id', pageId)
        .order('position'),
    ]);
    if (p.error) return setMsg({ kind: 'error', text: p.error.message });
    const v = await supabase
      .from('program_versions')
      .select('status, programs!program_versions_program_id_fkey(workspace_id, name)')
      .eq('id', p.data.program_version_id)
      .single();
    if (v.error) return setMsg({ kind: 'error', text: v.error.message });
    setPage({ ...p.data, program_versions: v.data } as unknown as PageInfo);
    setBlocks((b.data ?? []) as BlockRow[]);
  }, [pageId]);

  useEffect(() => {
    void load();
  }, [load]);

  const wsId = current?.id;
  useEffect(() => {
    if (!wsId) return;
    // Seçilebilir ölçekler: kliniğin ve kütüphanenin YAYINDAKİ sürümleri.
    void supabase
      .from('instruments')
      .select(
        'name, purpose, instrument_versions!instrument_versions_instrument_id_fkey(id, version, status)',
      )
      .is('archived_at', null)
      .or(`workspace_id.eq.${wsId},visibility.eq.library`)
      .order('name')
      .then(({ data }) => {
        const out: InstrumentOption[] = [];
        for (const i of (data ?? []) as {
          name: string;
          purpose: 'assessment' | 'exercise';
          instrument_versions: { id: string; version: number; status: string }[];
        }[])
          for (const v of i.instrument_versions)
            if (v.status === 'published')
              out.push({
                versionId: v.id,
                label: `${i.name} (sürüm ${v.version})`,
                purpose: i.purpose,
              });
        setInstruments(out);
      });
  }, [wsId]);

  const editable =
    !!page &&
    page.program_versions.status === 'draft' &&
    page.program_versions.programs.workspace_id === current?.id &&
    roles.some((r) => r !== 'client');

  async function op(fn: () => PromiseLike<{ error: { message: string } | null }>, ok?: string) {
    setMsg(null);
    const { error } = await fn();
    if (error) setMsg({ kind: 'error', text: error.message });
    else if (ok) setMsg({ kind: 'ok', text: ok });
    await load();
  }

  async function addBlock(type: BlockType) {
    if (!page) return;
    await op(() =>
      supabase.from('blocks').insert({
        program_version_id: page.program_version_id,
        page_id: page.id,
        position: nextPosition(blocks),
        type,
        props: emptyProps(type),
      }),
    );
  }

  if (!page) return <p className="muted">{msg?.text ?? 'Yükleniyor…'}</p>;

  return (
    <section className="stack">
      <p>
        <Link to={`/kutuphane/${programId}`}>← {page.program_versions.programs.name}</Link>
      </p>
      <h1>{page.title}</h1>
      {!editable && (
        <p className="muted">
          Bu sayfa yayındaki sürümde; değiştirmek için program ekranında yeni sürüm açın.
        </p>
      )}
      {msg && <p className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</p>}

      <div className="editor-grid">
        <div className="stack">
          {editable && <PageSettings page={page} onSave={op} />}
          {blocks.length === 0 && <p className="muted">Sayfada henüz blok yok.</p>}
          {blocks.map((b, i) => (
            <BlockEditor
              key={b.id}
              block={b}
              editable={editable}
              first={i === 0}
              last={i === blocks.length - 1}
              instruments={instruments}
              op={op}
            />
          ))}
          {editable && (
            <fieldset className="card stack">
              <legend>Blok ekle</legend>
              <div className="row">
                {ADDABLE.map((t) => (
                  <button
                    key={t}
                    type="button"
                    className="secondary"
                    onClick={() => void addBlock(t)}
                  >
                    + {BLOCK_LABEL[t]}
                  </button>
                ))}
              </div>
              <small className="muted">
                {MEDIA_TYPES.map((t) => BLOCK_LABEL[t]).join(', ')} blokları medya depolaması
                bağlanınca eklenecek.
              </small>
            </fieldset>
          )}
        </div>
        <Preview blocks={blocks} title={page.title} instruments={instruments} />
      </div>
    </section>
  );
}

function PageSettings({
  page,
  onSave,
}: {
  page: PageInfo;
  onSave: (
    fn: () => PromiseLike<{ error: { message: string } | null }>,
    ok?: string,
  ) => Promise<void>;
}) {
  const [title, setTitle] = useState(page.title);
  const [required, setRequired] = useState(page.required);
  const [hidden, setHidden] = useState(page.hidden_by_default);
  const dirty =
    title.trim() !== page.title || required !== page.required || hidden !== page.hidden_by_default;
  return (
    <fieldset className="card stack">
      <legend>Sayfa</legend>
      <label>
        Başlık
        <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label className="check">
        <input type="checkbox" checked={required} onChange={(e) => setRequired(e.target.checked)} />
        Zorunlu (hafta tamamlanırken sayılır)
      </label>
      <label className="check">
        <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
        Varsayılanda gizli (yalnız bir kural açarsa görünür, ör. ölçek sonucuna göre)
      </label>
      <div>
        <button
          type="button"
          disabled={!dirty || !title.trim()}
          onClick={() =>
            void onSave(
              () =>
                supabase
                  .from('pages')
                  .update({ title: title.trim(), required, hidden_by_default: hidden })
                  .eq('id', page.id),
              'Sayfa kaydedildi',
            )
          }
        >
          Sayfayı kaydet
        </button>
      </div>
    </fieldset>
  );
}

function BlockEditor({
  block,
  editable,
  first,
  last,
  instruments,
  op,
}: {
  block: BlockRow;
  editable: boolean;
  first: boolean;
  last: boolean;
  instruments: InstrumentOption[];
  op: (fn: () => PromiseLike<{ error: { message: string } | null }>, ok?: string) => Promise<void>;
}) {
  const [props, setProps] = useState<Record<string, unknown>>(block.props);
  useEffect(() => setProps(block.props), [block.props]);
  const dirty = JSON.stringify(props) !== JSON.stringify(block.props);
  const problem = useMemo(() => blockProblem(block.type, props), [block.type, props]);
  const set = (k: string, v: unknown) => setProps((p) => ({ ...p, [k]: v }));
  const style = (props.style ?? {}) as TextStyle;
  const setStyle = (k: keyof TextStyle, v: string) => set('style', { ...style, [k]: v });
  const label = BLOCK_LABEL[block.type as BlockType] ?? block.type;

  return (
    <fieldset className="card stack">
      <legend className="row">
        {block.position}. {label}
        {editable && (
          <span className="row tools">
            <button
              type="button"
              className="link"
              disabled={first}
              onClick={() =>
                void op(() =>
                  supabase.rpc('move_content', { p_kind: 'block', p_id: block.id, p_delta: -1 }),
                )
              }
            >
              ↑
            </button>
            <button
              type="button"
              className="link"
              disabled={last}
              onClick={() =>
                void op(() =>
                  supabase.rpc('move_content', { p_kind: 'block', p_id: block.id, p_delta: 1 }),
                )
              }
            >
              ↓
            </button>
            <ConfirmButton
              label="Sil"
              onConfirm={() => op(() => supabase.from('blocks').delete().eq('id', block.id))}
            />
          </span>
        )}
      </legend>

      {block.type === 'text' && (
        <>
          <label>
            Metin (boş satır yeni paragraf; **kalın** yazılabilir)
            <textarea
              rows={6}
              value={String(props.md ?? '')}
              disabled={!editable}
              maxLength={20000}
              onChange={(e) => set('md', e.target.value)}
            />
          </label>
          <div className="row">
            <label>
              Hizalama
              <select
                value={style.align ?? 'start'}
                disabled={!editable}
                onChange={(e) => setStyle('align', e.target.value)}
              >
                <option value="start">Sola</option>
                <option value="center">Ortaya</option>
                <option value="end">Sağa</option>
              </select>
            </label>
            <label>
              Yazı tipi
              <select
                value={style.font ?? 'body'}
                disabled={!editable}
                onChange={(e) => setStyle('font', e.target.value)}
              >
                <option value="body">Gövde</option>
                <option value="serif">Tırnaklı</option>
                <option value="display">Başlık</option>
              </select>
            </label>
            <label>
              Boyut
              <select
                value={style.size ?? 'm'}
                disabled={!editable}
                onChange={(e) => setStyle('size', e.target.value)}
              >
                <option value="s">Küçük</option>
                <option value="m">Normal</option>
                <option value="l">Büyük</option>
                <option value="xl">Çok büyük</option>
              </select>
            </label>
          </div>
        </>
      )}

      {block.type === 'assessment' && (
        <label>
          Ölçek (yayındaki sürüm; program yayınlandıktan sonra ölçek değişse de bu sayfa aynı kalır)
          <select
            value={String(props.instrumentVersionId ?? '')}
            disabled={!editable}
            onChange={(e) => set('instrumentVersionId', e.target.value)}
          >
            <option value="">Seçin…</option>
            {instruments
              .filter((o) => o.purpose === 'assessment')
              .map((o) => (
                <option key={o.versionId} value={o.versionId}>
                  {o.label}
                </option>
              ))}
          </select>
        </label>
      )}

      {block.type === 'exercise' && (
        <>
          <label>
            Egzersiz / ödev formu (yayındaki sürüm; alanlar ve hatırlatma formun kendisinde)
            <select
              value={String(props.instrumentVersionId ?? '')}
              disabled={!editable}
              onChange={(e) => set('instrumentVersionId', e.target.value)}
            >
              <option value="">Seçin…</option>
              {instruments
                .filter((o) => o.purpose === 'exercise')
                .map((o) => (
                  <option key={o.versionId} value={o.versionId}>
                    {o.label}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Sayfadaki kısa giriş (isteğe bağlı)
            <textarea
              rows={3}
              value={String(props.prompt ?? '')}
              disabled={!editable}
              maxLength={2000}
              onChange={(e) => set('prompt', e.target.value)}
            />
          </label>
        </>
      )}

      {MEDIA_TYPES.includes(block.type as BlockType) && (
        <p className="muted">Bu blok türünün düzenleyicisi medya depolaması bağlanınca gelecek.</p>
      )}

      {editable && (
        <div className="row">
          <button
            type="button"
            disabled={!dirty}
            onClick={() =>
              void op(
                () => supabase.from('blocks').update({ props }).eq('id', block.id),
                'Blok kaydedildi',
              )
            }
          >
            Bloğu kaydet
          </button>
          {dirty && <span className="muted">Kaydedilmemiş değişiklik var</span>}
          {problem && <span className="error">{problem}</span>}
        </div>
      )}
    </fieldset>
  );
}

const SIZE: Record<string, string> = { s: '0.85rem', m: '1rem', l: '1.2rem', xl: '1.5rem' };
const FONT: Record<string, string> = {
  body: 'inherit',
  serif: 'Georgia, serif',
  display: 'inherit',
};
const ALIGN: Record<string, CSSProperties['textAlign']> = {
  start: 'left',
  center: 'center',
  end: 'right',
};

/** Basit biçim: **kalın** dışında metin olduğu gibi (HTML yorumlanmaz). */
function Inline({ text }: { text: string }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  let at = 0;
  return (
    <>
      {parts.map((p) => {
        at += p.length;
        return p.startsWith('**') && p.endsWith('**') && p.length > 4 ? (
          <strong key={at}>{p.slice(2, -2)}</strong>
        ) : (
          <span key={at}>{p}</span>
        );
      })}
    </>
  );
}

function Preview({
  blocks,
  title,
  instruments,
}: {
  blocks: BlockRow[];
  title: string;
  instruments: InstrumentOption[];
}) {
  return (
    <figure className="phone preview" aria-label="Danışan uygulaması önizlemesi">
      <div className="phone-top">
        <strong>{title}</strong>
      </div>
      <div className="phone-body stack">
        {blocks.map((b) => {
          if (b.type === 'text') {
            const s = (b.props.style ?? {}) as TextStyle;
            return (
              <div
                key={b.id}
                style={{
                  textAlign: ALIGN[s.align ?? 'start'],
                  fontFamily: FONT[s.font ?? 'body'],
                  fontSize: SIZE[s.size ?? 'm'],
                  fontWeight: s.font === 'display' ? 700 : undefined,
                }}
              >
                {String(b.props.md ?? '')
                  .split(/\n\s*\n/)
                  .filter((p) => p.trim())
                  .map((para, i) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: paragraflar yalnız sırayla değişir
                    <p key={i} className="pre-line">
                      <Inline text={para} />
                    </p>
                  ))}
              </div>
            );
          }
          if (b.type === 'assessment') {
            const o = instruments.find((x) => x.versionId === b.props.instrumentVersionId);
            return (
              <div key={b.id} className="phone-card">
                <strong>Ölçek</strong>
                <p>{o?.label ?? 'Ölçek seçilmedi'}</p>
                <span className="phone-pill">Başla</span>
              </div>
            );
          }
          if (b.type === 'exercise') {
            const o = instruments.find((x) => x.versionId === b.props.instrumentVersionId);
            return (
              <div key={b.id} className="phone-card">
                <strong>{o?.label.replace(/ \(sürüm \d+\)$/, '') ?? 'Egzersiz'}</strong>
                {!!b.props.prompt && <p className="pre-line">{String(b.props.prompt)}</p>}
                <span className="phone-pill">Doldur</span>
              </div>
            );
          }
          return (
            <div key={b.id} className="phone-card muted">
              {BLOCK_LABEL[b.type as BlockType] ?? b.type}
            </div>
          );
        })}
        {blocks.length === 0 && <p className="muted">Boş sayfa</p>}
      </div>
      <figcaption>Önizleme (kaydedilmiş hali)</figcaption>
    </figure>
  );
}
