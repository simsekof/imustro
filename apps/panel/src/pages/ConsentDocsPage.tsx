import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { PageHead } from '../components/ui';
import {
  CONSENT_KINDS,
  CONSENT_LABEL,
  type ConsentDoc,
  type ConsentKind,
  currentDoc,
  loadConsentDocs,
} from '../lib/privacy';
import { supabase } from '../lib/supabase';

const fmt = (iso: string) =>
  new Date(iso).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });

/**
 * Onam metinleri: klinik kendi metnini yazmazsa platformun metni geçerlidir.
 * Kaydetmek yeni sürüm yayımlar; danışanlardan yeniden onay istenir.
 * Platform alanında yazılan metin tüm kliniklerin varsayılanı olur.
 */
export function ConsentDocsPage() {
  const { current } = useAuth();
  const wsId = current?.id ?? null;
  const platform = current?.kind === 'platform';
  const [docs, setDocs] = useState<ConsentDoc[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    if (!wsId) return;
    loadConsentDocs(wsId)
      .then(setDocs)
      .catch((e: Error) => setError(e.message));
  }, [wsId]);
  useEffect(reload, [reload]);

  return (
    <section className="stack">
      <PageHead
        eyebrow="Klinik"
        title={platform ? 'Onam metinleri (platform varsayılanı)' : 'Onam metinleri'}
      />
      <p className="muted">
        Danışan uygulamayı kullanmadan önce bu metinleri okuyup ayrı ayrı onaylar. Kimin hangi
        sürümü ne zaman onayladığı kaydedilir. Metni değiştirdiğinizde yeni sürüm yayımlanır ve
        danışanlardan yeniden onay istenir. Hangi metinlerin isteneceğini Ayarlar &gt; Gizlilik ve
        güvenlik'ten seçebilirsiniz.
      </p>
      {platform && (
        <p className="warn">
          Burada yazdığınız metin, kendi metnini yazmamış bütün kliniklerde geçerli olur.
        </p>
      )}
      {error && <p className="error">{error}</p>}
      {docs &&
        wsId &&
        CONSENT_KINDS.map((k) => (
          <DocCard
            key={k}
            kind={k}
            docs={docs}
            workspaceId={wsId}
            platform={platform}
            onSaved={reload}
          />
        ))}
    </section>
  );
}

function DocCard({
  kind,
  docs,
  workspaceId,
  platform,
  onSaved,
}: {
  kind: ConsentKind;
  docs: ConsentDoc[];
  workspaceId: string;
  platform: boolean;
  onSaved: () => void;
}) {
  const doc = currentDoc(docs, kind, platform ? null : workspaceId);
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [label, setLabel] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const history = docs.filter(
    (d) => d.kind === kind && (platform ? d.workspace_id === null : d.workspace_id === workspaceId),
  );

  function edit() {
    setTitle(doc?.title ?? CONSENT_LABEL[kind]);
    setBody(doc?.body ?? '');
    setLabel(doc?.accept_label ?? '');
    setEditing(true);
    setMsg(null);
  }

  async function publish() {
    setBusy(true);
    const { error } = await supabase.rpc('save_consent_document', {
      p_workspace_id: workspaceId,
      p_kind: kind,
      p_title: title,
      p_body: body,
      p_accept_label: label.trim() || null,
    });
    setBusy(false);
    if (error) return setMsg(error.message);
    setEditing(false);
    setMsg('Yeni sürüm yayımlandı. Danışanlar uygulamayı açınca yeniden onaylayacak.');
    onSaved();
  }

  const source = !doc ? null : doc.workspace_id === null ? 'Platform metni' : 'Kliniğinizin metni';
  return (
    <div className="card stack">
      <div className="card-head">
        <h2>{CONSENT_LABEL[kind]}</h2>
        {doc && (
          <span className="muted">
            {source} · sürüm {doc.version} · {fmt(doc.created_at)}
          </span>
        )}
      </div>
      {doc?.is_sample && (
        <p className="warn">Bu bir örnek metindir. Kullanmadan önce avukatınıza yazdırın.</p>
      )}
      {!editing && doc && (
        <>
          <b>{doc.title}</b>
          <p style={{ whiteSpace: 'pre-wrap', maxHeight: 220, overflow: 'auto', margin: 0 }}>
            {doc.body}
          </p>
        </>
      )}
      {editing && (
        <>
          <label>
            Başlık
            <input value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label>
            Onay düğmesinin yazısı
            <input
              value={label}
              maxLength={60}
              placeholder={kind === 'kvkk' ? 'Okudum, anladım' : 'Okudum, onaylıyorum'}
              onChange={(e) => setLabel(e.target.value)}
            />
          </label>
          <label>
            Metin
            <textarea
              value={body}
              rows={14}
              maxLength={50000}
              onChange={(e) => setBody(e.target.value)}
            />
          </label>
        </>
      )}
      <div className="row">
        {!editing && (
          <button type="button" onClick={edit}>
            {doc && doc.workspace_id === (platform ? null : workspaceId)
              ? 'Düzenle'
              : 'Kendi metnimi yaz'}
          </button>
        )}
        {editing && (
          <>
            <button
              type="button"
              disabled={busy || !title.trim() || !body.trim()}
              onClick={() => void publish()}
            >
              {busy ? 'Yayımlanıyor…' : 'Yeni sürüm olarak yayımla'}
            </button>
            <button type="button" className="secondary" onClick={() => setEditing(false)}>
              Vazgeç
            </button>
          </>
        )}
        {msg && <span className="ok">{msg}</span>}
      </div>
      {history.length > 1 && (
        <details>
          <summary className="muted">Önceki sürümler ({history.length - 1})</summary>
          {history.slice(1).map((d) => (
            <p key={d.id} className="muted" style={{ margin: '4px 0' }}>
              Sürüm {d.version} · {fmt(d.created_at)} · {d.title}
            </p>
          ))}
        </details>
      )}
    </div>
  );
}
