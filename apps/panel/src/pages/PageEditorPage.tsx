import { type BlockType, type Reminder, reminderText } from '@imustro/shared';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useAuth } from '../auth/AuthProvider';
import { ConfirmButton } from '../components/ConfirmButton';
import { ContentPicker, type PickedRef } from '../components/ContentPicker';
import { type MediaChoice, MediaDialog } from '../components/MediaDialog';
import { ReminderOverride } from '../components/ReminderOverride';
import {
  loadRefs,
  REMINDER_KIND,
  type RefItem,
  type RefKind,
  refVersionId,
} from '../lib/contentRefs';
import { BLOCK_LABEL, blockProblem, emptyProps, nextPosition } from '../lib/contentTree';
import { embedSrc, kindOf, type MediaKind, mediaConfig, mediaUrl, uploadMedia } from '../lib/media';
import { supabase } from '../lib/supabase';
import { useReminderDefaults } from '../lib/useSetting';

interface PageInfo {
  id: string;
  title: string;
  required: boolean;
  hidden_by_default: boolean;
  week_id: string;
  program_version_id: string;
  program_versions: { status: string; programs: { workspace_id: string; name: string } };
}
interface BlockRow {
  id: string;
  position: number;
  type: string;
  props: Record<string, unknown>;
}
interface TextStyle {
  align?: 'start' | 'center' | 'end';
  font?: 'body' | 'serif' | 'display';
  size?: 's' | 'm' | 'l' | 'xl';
}
type Op = (
  fn: () => PromiseLike<{ error: { message: string } | null }>,
  ok?: string,
) => Promise<void>;

/** Ekleme düğmeleri: büyük, simgeli, herkesin anlayacağı adlarla. */
const TOOLS: { type: BlockType; label: string; icon: string }[] = [
  { type: 'text', label: 'Yazı', icon: 'M4 6h16M4 12h16M4 18h10' },
  { type: 'image', label: 'Resim', icon: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4' },
  { type: 'video', label: 'Video', icon: 'M3 6h13v12H3zM16 10l5-3v10l-5-3' },
  {
    type: 'audio',
    label: 'Ses',
    icon: 'M9 18V6l10-2v12M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM19 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  },
  { type: 'assessment', label: 'Ölçek', icon: 'M4 20V10M10 20V4M16 20v-7M22 20H2' },
  {
    type: 'practice',
    label: 'Egzersiz',
    icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12h8M12 8v8',
  },
  { type: 'exercise', label: 'Form / ödev', icon: 'M9 4h6v3H9zM6 6h12v15H6zM9 12h6M9 16h4' },
];

const MEDIA: readonly string[] = ['image', 'video', 'audio'];
const REFS: readonly string[] = ['assessment', 'exercise', 'practice'];

/**
 * Ekran düzenleyicisi: büyük "ne eklemek istersiniz?" düğmeleri, içerik
 * kutuları (değişiklikler kendiliğinden kaydedilir) ve danışanın telefonunda
 * nasıl görüneceği. Dosya ekranın herhangi bir yerine sürüklenebilir.
 * Yalnız TASLAK sürümde düzenlenir.
 */
export function PageEditorPage() {
  const { id: programId, pageId } = useParams();
  const { current, roles } = useAuth();
  const [page, setPage] = useState<PageInfo | null>(null);
  const [blocks, setBlocks] = useState<BlockRow[]>([]);
  const [refs, setRefs] = useState<RefItem[]>([]);
  const [pickingRef, setPickingRef] = useState<RefKind | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [media, setMedia] = useState<{ enabled: boolean; baseUrl: string | null }>({
    enabled: false,
    baseUrl: null,
  });
  const [picking, setPicking] = useState<MediaKind | null>(null);
  const [uploads, setUploads] = useState<{ name: string; pct: number }[]>([]);
  const [over, setOver] = useState(false);

  useEffect(() => {
    void mediaConfig().then(setMedia);
  }, []);

  const load = useCallback(async () => {
    if (!pageId) return;
    // Sayfanın sürümüne doğrudan yabancı anahtarı yok (haftaya bileşik anahtarla bağlı):
    // sürüm ve program bilgisi ikinci sorguda okunur.
    const [p, b] = await Promise.all([
      supabase
        .from('pages')
        .select('id, title, required, hidden_by_default, week_id, program_version_id')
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
    // Ekrana eklenebilen ölçek, form ve egzersizler (adları ve kendi hatırlatmaları).
    void loadRefs(wsId).then(setRefs);
  }, [wsId]);
  const reminderDefaults = useReminderDefaults(wsId ?? null);

  const editable =
    !!page &&
    page.program_versions.status === 'draft' &&
    page.program_versions.programs.workspace_id === current?.id &&
    roles.some((r) => r !== 'client');

  const op: Op = async (fn, ok) => {
    setMsg(null);
    const { error } = await fn();
    if (error) setMsg({ kind: 'error', text: error.message });
    else if (ok) setMsg({ kind: 'ok', text: ok });
    await load();
  };

  async function addBlock(type: BlockType, props: Record<string, unknown> = emptyProps(type)) {
    if (!page) return;
    await op(() =>
      supabase.from('blocks').insert({
        program_version_id: page.program_version_id,
        page_id: page.id,
        position: nextPosition(blocks),
        type,
        props,
      }),
    );
  }

  function onTool(type: BlockType) {
    if (MEDIA.includes(type)) setPicking(type as MediaKind);
    else if (REFS.includes(type)) setPickingRef(type as RefKind);
    else void addBlock(type);
  }

  async function onPickedRef(p: PickedRef) {
    setPickingRef(null);
    await addBlock(p.kind, p.props);
    if (wsId) setRefs(await loadRefs(wsId));
  }

  async function onPicked(c: MediaChoice) {
    setPicking(null);
    if ('embedUrl' in c) return addBlock('video', { embedUrl: c.embedUrl });
    if (c.kind === 'image')
      return addBlock('image', { assetKey: c.asset.key, alt: c.asset.alt, opacity: 100 });
    const dur = c.asset.duration_sec ? { durationSec: c.asset.duration_sec } : {};
    if (c.kind === 'video') return addBlock('video', { assetKey: c.asset.key, ...dur });
    return addBlock('audio', {
      assetKey: c.asset.key,
      title: c.asset.name.replace(/\.[a-z0-9]+$/i, ''),
      ...dur,
    });
  }

  /** Ekrana sürüklenen dosya: yüklenir ve türüne göre içerik olarak eklenir. */
  async function dropFiles(files: FileList) {
    if (!wsId || !media.enabled) {
      setMsg({ kind: 'error', text: 'Medya depolama henüz bağlanmadı.' });
      return;
    }
    for (const file of Array.from(files)) {
      const kind = kindOf(file);
      if (!kind) {
        setMsg({
          kind: 'error',
          text: `${file.name}: yalnız resim, MP4 video ya da ses eklenebilir.`,
        });
        continue;
      }
      setUploads((u) => [...u, { name: file.name, pct: 0 }]);
      try {
        const { key } = await uploadMedia(wsId, file, (pct) =>
          setUploads((u) => u.map((x) => (x.name === file.name ? { ...x, pct } : x))),
        );
        await onPicked({ kind, asset: { key, alt: '', duration_sec: null, name: file.name } });
      } catch (e) {
        setMsg({ kind: 'error', text: `${file.name}: ${(e as Error).message}` });
      } finally {
        setUploads((u) => u.filter((x) => x.name !== file.name));
      }
    }
  }

  if (!page) return <p className="muted">{msg?.text ?? 'Yükleniyor…'}</p>;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: sürükle-bırak kolaylıktır; aynı iş "Ne eklemek istersiniz?" düğmeleriyle de yapılır
    <section
      className={over && editable ? 'stack wide drop-target over' : 'stack wide drop-target'}
      onDragOver={(e) => {
        if (!editable || !e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setOver(false);
      }}
      onDrop={(e) => {
        if (!editable || !e.dataTransfer.files.length) return;
        e.preventDefault();
        setOver(false);
        void dropFiles(e.dataTransfer.files);
      }}
    >
      <div className="stack tight">
        <Link to={`/kutuphane/${programId}/hafta/${page.week_id}`}>← Haftaya dön</Link>
        {editable ? (
          <input
            key={page.id}
            className="title-input big"
            defaultValue={page.title}
            maxLength={200}
            aria-label="Ekranın başlığı"
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== page.title)
                void op(() => supabase.from('pages').update({ title: v }).eq('id', page.id));
            }}
          />
        ) : (
          <h1>{page.title}</h1>
        )}
      </div>
      {!editable && (
        <p className="note">
          Bu ekran yayındaki sürümde ve değişmez. Düzenlemek için yeni sürüm açın.
        </p>
      )}
      {msg && <p className={msg.kind === 'error' ? 'error' : 'ok'}>{msg.text}</p>}

      <div className="screen-layout">
        {editable && (
          <div className="card stack tool-panel">
            <strong>Ne eklemek istersiniz?</strong>
            <div className="tool-grid">
              {TOOLS.map((t) => (
                <button key={t.type} type="button" className="tool" onClick={() => onTool(t.type)}>
                  <svg
                    width="26"
                    height="26"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d={t.icon} />
                  </svg>
                  {t.label}
                </button>
              ))}
            </div>
            <small className="muted">
              {media.enabled
                ? 'Ya da bir dosyayı bu sayfanın herhangi bir yerine sürükleyip bırakın.'
                : 'Resim ve ses yükleme, medya depolama bağlanınca açılır. Video için YouTube/Vimeo bağlantısı şimdi de eklenebilir.'}
            </small>
            <PageSettings page={page} onSave={op} />
          </div>
        )}

        <div className="stack grow-main">
          {blocks.length === 0 && uploads.length === 0 && (
            <div className="card empty">
              <p className="muted">
                Bu ekran boş. Soldaki düğmelerden birine basarak içerik ekleyin.
              </p>
            </div>
          )}
          {blocks.map((b, i) => (
            <BlockEditor
              key={b.id}
              block={b}
              editable={editable}
              first={i === 0}
              last={i === blocks.length - 1}
              refs={refs}
              reminderDefaults={reminderDefaults}
              programName={page.program_versions.programs.name}
              baseUrl={media.baseUrl}
              op={op}
              onSaved={(id, props) =>
                setBlocks((bs) => bs.map((x) => (x.id === id ? { ...x, props } : x)))
              }
            />
          ))}
          {uploads.map((u) => (
            <div key={u.name} className="card stack tight">
              <strong>{u.name}</strong>
              <div className="bar">
                <div style={{ width: `${u.pct}%` }} />
              </div>
              <small className="muted">Yükleniyor %{u.pct} · bitince kendiliğinden eklenir</small>
            </div>
          ))}
        </div>

        <Preview blocks={blocks} title={page.title} refs={refs} baseUrl={media.baseUrl} />
      </div>

      {pickingRef && wsId && (
        <ContentPicker
          kind={pickingRef}
          workspaceId={wsId}
          programName={page.program_versions.programs.name}
          onClose={() => setPickingRef(null)}
          onPick={(p) => void onPickedRef(p)}
        />
      )}
      {picking && wsId && (
        <MediaDialog
          workspaceId={wsId}
          kind={picking}
          enabled={media.enabled}
          baseUrl={media.baseUrl}
          onPick={(c) => void onPicked(c)}
          onClose={() => setPicking(null)}
        />
      )}
    </section>
  );
}

function PageSettings({ page, onSave }: { page: PageInfo; onSave: Op }) {
  return (
    <details className="advanced">
      <summary>Gelişmiş</summary>
      <div className="stack tight">
        <label className="check">
          <input
            type="checkbox"
            checked={page.required}
            onChange={(e) =>
              void onSave(() =>
                supabase.from('pages').update({ required: e.target.checked }).eq('id', page.id),
              )
            }
          />
          Zorunlu (haftanın tamamlanmasında sayılır)
        </label>
        <label className="check">
          <input
            type="checkbox"
            checked={page.hidden_by_default}
            onChange={(e) =>
              void onSave(() =>
                supabase
                  .from('pages')
                  .update({ hidden_by_default: e.target.checked })
                  .eq('id', page.id),
              )
            }
          />
          Varsayılanda gizli (yalnız bir kural açarsa görünür, ör. ölçek sonucuna göre)
        </label>
      </div>
    </details>
  );
}

const TYPE_TITLE: Record<string, string> = {
  text: 'Yazı',
  image: 'Resim',
  video: 'Video',
  audio: 'Ses',
  assessment: 'Ölçek',
  exercise: 'Egzersiz formu',
};

function BlockEditor({
  block,
  editable,
  first,
  last,
  refs,
  reminderDefaults,
  programName,
  baseUrl,
  op,
  onSaved,
}: {
  block: BlockRow;
  editable: boolean;
  first: boolean;
  last: boolean;
  refs: RefItem[];
  reminderDefaults: Record<'exercise' | 'form' | 'assessment', Reminder>;
  programName: string;
  baseUrl: string | null;
  op: Op;
  onSaved: (id: string, props: Record<string, unknown>) => void;
}) {
  const [props, setProps] = useState<Record<string, unknown>>(block.props);
  const [state, setState] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved');
  const saved = useRef(JSON.stringify(block.props));
  // Her yerel değişiklik sayacı artırır; kayıt bitince yalnız o sırada yeni
  // bir değişiklik yoksa "kaydedildi" denir (yazarken kaybolan harf olmaz).
  const rev = useRef(0);
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;
  useEffect(() => {
    // Sunucudan yeni hali gelince (taşıma vb.) yerel düzenleme yoksa güncelle.
    if (JSON.stringify(block.props) !== saved.current && state === 'saved') {
      saved.current = JSON.stringify(block.props);
      setProps(block.props);
    }
  }, [block.props, state]);
  const problem = useMemo(() => blockProblem(block.type, props), [block.type, props]);
  const set = (k: string, v: unknown) => {
    rev.current += 1;
    setProps((p) => ({ ...p, [k]: v }));
    setState('dirty');
  };

  // Kendiliğinden kaydet: yazmayı bıraktıktan 0,8 sn sonra. Sayfa yeniden
  // yüklenmez; yalnız bu bloğun yeni hali önizlemeye verilir.
  useEffect(() => {
    if (state !== 'dirty') return;
    const t = setTimeout(async () => {
      const at = rev.current;
      setState('saving');
      const { error } = await supabase.from('blocks').update({ props }).eq('id', block.id);
      if (error) return setState('error');
      saved.current = JSON.stringify(props);
      onSavedRef.current(block.id, props);
      setState(rev.current === at ? 'saved' : 'dirty');
    }, 800);
    return () => clearTimeout(t);
  }, [state, props, block.id]);

  const style = (props.style ?? {}) as TextStyle;
  const setStyle = (k: keyof TextStyle, v: string) => set('style', { ...style, [k]: v });
  const overlay = (props.overlay ?? null) as { md: string; style?: TextStyle } | null;

  return (
    <fieldset className="card stack block-card">
      <legend className="row">
        <span className="block-kind">
          {block.position} · {TYPE_TITLE[block.type] ?? BLOCK_LABEL[block.type as BlockType]}
        </span>
        {editable && (
          <span className="row tools">
            <button
              type="button"
              className="link"
              aria-label="Yukarı taşı"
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
              aria-label="Aşağı taşı"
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
          <div className="row wrap tight">
            <button
              type="button"
              className="chip"
              disabled={!editable}
              onClick={() => set('md', `${String(props.md ?? '')}**kalın yazı**`)}
            >
              <strong>K</strong> Kalın
            </button>
            {(['start', 'center', 'end'] as const).map((a) => (
              <button
                key={a}
                type="button"
                className={(style.align ?? 'start') === a ? 'chip on' : 'chip'}
                aria-pressed={(style.align ?? 'start') === a}
                disabled={!editable}
                onClick={() => setStyle('align', a)}
              >
                {a === 'start' ? 'Sola' : a === 'center' ? 'Ortala' : 'Sağa'}
              </button>
            ))}
            {(['s', 'm', 'l', 'xl'] as const).map((z) => (
              <button
                key={z}
                type="button"
                className={(style.size ?? 'm') === z ? 'chip on' : 'chip'}
                aria-pressed={(style.size ?? 'm') === z}
                disabled={!editable}
                onClick={() => setStyle('size', z)}
              >
                {{ s: 'Küçük', m: 'Normal', l: 'Büyük', xl: 'Başlık' }[z]}
              </button>
            ))}
            <button
              type="button"
              className={style.font === 'serif' ? 'chip on' : 'chip'}
              aria-pressed={style.font === 'serif'}
              disabled={!editable}
              onClick={() => setStyle('font', style.font === 'serif' ? 'body' : 'serif')}
            >
              Tırnaklı yazı
            </button>
          </div>
          <textarea
            rows={6}
            aria-label="Yazı"
            placeholder="Yazınızı buraya yazın. Boş satır yeni paragraf başlatır."
            value={String(props.md ?? '')}
            disabled={!editable}
            maxLength={20000}
            onChange={(e) => set('md', e.target.value)}
          />
        </>
      )}

      {block.type === 'image' && (
        <div className="stack tight">
          <ImageView props={props} baseUrl={baseUrl} />
          <label>
            Resmin kısa açıklaması (görme engelliler için sesli okunur)
            <input
              value={String(props.alt ?? '')}
              maxLength={300}
              disabled={!editable}
              placeholder="ör. Deniz kenarında yürüyen bir kişi"
              onChange={(e) => set('alt', e.target.value)}
            />
          </label>
          <label className="check">
            <input
              type="checkbox"
              checked={!!overlay}
              disabled={!editable}
              onChange={(e) =>
                set('overlay', e.target.checked ? { md: '', style: { align: 'start' } } : undefined)
              }
            />
            Resmin üstüne yazı yaz
          </label>
          {overlay && (
            <>
              <input
                value={overlay.md}
                maxLength={2000}
                disabled={!editable}
                placeholder="Resmin üstündeki yazı"
                aria-label="Resmin üstündeki yazı"
                onChange={(e) => set('overlay', { ...overlay, md: e.target.value })}
              />
              <label>
                Resmi koyulaştır (yazı daha kolay okunsun): %{100 - Number(props.opacity ?? 100)}
                <input
                  type="range"
                  min={0}
                  max={70}
                  step={5}
                  disabled={!editable}
                  value={100 - Number(props.opacity ?? 100)}
                  onChange={(e) => set('opacity', 100 - Number(e.target.value))}
                />
              </label>
            </>
          )}
        </div>
      )}

      {block.type === 'video' && (
        <div className="stack tight">
          <VideoView props={props} baseUrl={baseUrl} />
          {!!props.embedUrl && <small className="muted">Bağlantı: {String(props.embedUrl)}</small>}
          <label>
            Kısa açıklama (isteğe bağlı; görme/işitme engelliler için)
            <input
              value={String(props.alt ?? '')}
              maxLength={300}
              disabled={!editable}
              onChange={(e) => set('alt', e.target.value || undefined)}
            />
          </label>
        </div>
      )}

      {block.type === 'audio' && (
        <div className="stack tight">
          <AudioView props={props} baseUrl={baseUrl} />
          <label>
            Başlık (danışan oynatıcının üstünde görür)
            <input
              value={String(props.title ?? '')}
              maxLength={200}
              disabled={!editable}
              onChange={(e) => set('title', e.target.value)}
            />
          </label>
        </div>
      )}

      {REFS.includes(block.type) && (
        <RefEditor
          kind={block.type as RefKind}
          props={props}
          set={set}
          refs={refs}
          typeDefault={reminderDefaults[REMINDER_KIND[block.type as RefKind]]}
          programName={programName}
          editable={editable}
        />
      )}

      {editable && (
        <small className={state === 'error' || problem ? 'error' : 'muted'}>
          {state === 'error'
            ? 'Kaydedilemedi; bağlantınızı kontrol edin.'
            : problem
              ? `Eksik: ${problem}`
              : state === 'saved'
                ? 'Kaydedildi'
                : 'Kaydediliyor…'}
        </small>
      )}
    </fieldset>
  );
}

function ImageView({ props, baseUrl }: { props: Record<string, unknown>; baseUrl: string | null }) {
  const src = mediaUrl(baseUrl, props.assetKey as string | undefined);
  const overlay = props.overlay as { md: string; style?: TextStyle } | undefined;
  const dim = (100 - Number(props.opacity ?? 100)) / 100;
  return (
    <div className="img-wrap">
      {src ? (
        <img src={src} alt={String(props.alt ?? '')} />
      ) : (
        <div className="img-missing">Resim</div>
      )}
      {overlay?.md && (
        <>
          <div className="img-dim" style={{ opacity: dim }} />
          <p className="img-text" style={{ textAlign: ALIGN[overlay.style?.align ?? 'start'] }}>
            {overlay.md}
          </p>
        </>
      )}
    </div>
  );
}

function VideoView({ props, baseUrl }: { props: Record<string, unknown>; baseUrl: string | null }) {
  const embed = typeof props.embedUrl === 'string' ? embedSrc(props.embedUrl) : null;
  if (embed)
    return (
      <iframe
        className="embed"
        src={embed}
        title={String(props.alt ?? 'Video')}
        allow="encrypted-media; picture-in-picture"
        allowFullScreen
      />
    );
  const src = mediaUrl(baseUrl, props.assetKey as string | undefined);
  return src ? (
    // biome-ignore lint/a11y/useMediaCaption: altyazı dosyası desteği sonraki adımda
    <video className="embed" src={src} controls preload="metadata" />
  ) : (
    <div className="img-missing">Video</div>
  );
}

function AudioView({ props, baseUrl }: { props: Record<string, unknown>; baseUrl: string | null }) {
  const src = mediaUrl(baseUrl, props.assetKey as string | undefined);
  return src ? (
    // biome-ignore lint/a11y/useMediaCaption: ses dosyası; metin karşılığı ekranda yazıyla verilebilir
    <audio src={src} controls preload="metadata" className="audio" />
  ) : (
    <div className="img-missing">Ses</div>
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
  refs,
  baseUrl,
}: {
  blocks: BlockRow[];
  title: string;
  refs: RefItem[];
  baseUrl: string | null;
}) {
  return (
    <figure className="phone preview" aria-label="Danışanın telefonunda">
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
                  fontWeight: s.size === 'xl' || s.font === 'display' ? 700 : undefined,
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
          if (b.type === 'image') return <ImageView key={b.id} props={b.props} baseUrl={baseUrl} />;
          if (b.type === 'video') return <VideoView key={b.id} props={b.props} baseUrl={baseUrl} />;
          if (b.type === 'audio')
            return (
              <div key={b.id} className="phone-card">
                {!!b.props.title && <strong>{String(b.props.title)}</strong>}
                <AudioView props={b.props} baseUrl={baseUrl} />
              </div>
            );
          if (REFS.includes(b.type)) {
            const o = refs.find((x) => x.versionId === refVersionId(b.type, b.props));
            const r = b.props.reminder as Reminder | undefined;
            return (
              <div key={b.id} className="phone-card">
                <small className="muted">{BLOCK_LABEL[b.type as BlockType]}</small>
                <strong>{o?.name ?? 'Seçilmedi'}</strong>
                {!!b.props.prompt && <p className="pre-line">{String(b.props.prompt)}</p>}
                <span className="phone-pill">
                  {b.type === 'assessment' ? 'Başla' : b.type === 'practice' ? 'Aç' : 'Doldur'}
                </span>
                {r && <small className="muted">🔔 {reminderText(r)}</small>}
              </div>
            );
          }
          return null;
        })}
        {blocks.length > 0 && <span className="phone-pill wide">Tamamladım</span>}
        {blocks.length === 0 && <p className="muted">Boş ekran</p>}
      </div>
      <figcaption>Önizleme (kaydedilmiş hali)</figcaption>
    </figure>
  );
}

/** Ölçek / form / egzersiz bloğu: seçilen içerik, kısa giriş ve programa özel hatırlatma. */
function RefEditor({
  kind,
  props,
  set,
  refs,
  typeDefault,
  programName,
  editable,
}: {
  kind: RefKind;
  props: Record<string, unknown>;
  set: (k: string, v: unknown) => void;
  refs: RefItem[];
  typeDefault: Reminder;
  programName: string;
  editable: boolean;
}) {
  const ref = refs.find((x) => x.versionId === refVersionId(kind, props));
  return (
    <div className="stack tight">
      <div className="row wrap between">
        <strong>{ref?.name ?? 'İçerik bulunamadı'}</strong>
        {ref && !ref.library && (
          <a href={ref.editHref} target="_blank" rel="noopener">
            Düzenle ↗
          </a>
        )}
      </div>
      {ref?.status === 'draft' && (
        <small className="error">
          Taslak: danışan görebilmesi için önce bu içeriği yayınlayın.
        </small>
      )}
      {kind !== 'assessment' && (
        <label>
          Üstündeki kısa giriş (isteğe bağlı)
          <textarea
            rows={2}
            value={String(props.prompt ?? '')}
            disabled={!editable}
            maxLength={2000}
            onChange={(e) => set('prompt', e.target.value)}
          />
        </label>
      )}
      <details>
        <summary>
          Hatırlatma:{' '}
          {props.reminder
            ? `bu programa özel · ${reminderText(props.reminder as Reminder)}`
            : reminderText(ref?.own ?? typeDefault)}
        </summary>
        <ReminderOverride
          own={ref?.own}
          typeDefault={typeDefault}
          value={props.reminder as Reminder | undefined}
          onChange={(r) => set('reminder', r)}
          programName={programName}
          disabled={!editable}
        />
      </details>
    </div>
  );
}
