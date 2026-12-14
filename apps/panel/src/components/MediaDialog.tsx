import { useCallback, useEffect, useState } from 'react';
import {
  ACCEPT,
  deleteMedia,
  embedSrc,
  fmtBytes,
  MEDIA_COLUMNS,
  type MediaAsset,
  type MediaKind,
  mediaUrl,
  uploadMedia,
} from '../lib/media';
import { supabase } from '../lib/supabase';
import { ConfirmButton } from './ConfirmButton';

const KIND_LABEL: Record<MediaKind, string> = { image: 'Resim', video: 'Video', audio: 'Ses' };

export type MediaChoice =
  | { kind: MediaKind; asset: Pick<MediaAsset, 'key' | 'alt' | 'duration_sec' | 'name'> }
  | { kind: 'video'; embedUrl: string };

/**
 * Resim / video / ses seçme penceresi: bilgisayardan yükle (sürükle-bırak),
 * medya kütüphanesinden seç (aynı dosya iki kez yüklenmez) ya da video için
 * YouTube/Vimeo bağlantısı yapıştır.
 */
export function MediaDialog({
  workspaceId,
  kind,
  enabled,
  baseUrl,
  onPick,
  onClose,
}: {
  workspaceId: string;
  kind: MediaKind;
  enabled: boolean;
  baseUrl: string | null;
  onPick: (c: MediaChoice) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<'upload' | 'library' | 'link'>(
    kind === 'video' && !enabled ? 'link' : 'upload',
  );
  const [assets, setAssets] = useState<MediaAsset[] | null>(null);
  const [usage, setUsage] = useState<{ used_bytes: number; quota_mb: number } | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [over, setOver] = useState(false);

  const load = useCallback(async () => {
    const [a, u] = await Promise.all([
      supabase
        .from('media_assets')
        .select(MEDIA_COLUMNS)
        .eq('workspace_id', workspaceId)
        .eq('kind', kind)
        .eq('status', 'ready')
        .order('created_at', { ascending: false })
        .limit(200),
      supabase.rpc('media_usage', { p_workspace_id: workspaceId }),
    ]);
    setAssets((a.data ?? []) as MediaAsset[]);
    setUsage(u.data as { used_bytes: number; quota_mb: number } | null);
  }, [workspaceId, kind]);

  useEffect(() => {
    void load();
  }, [load]);

  async function upload(file: File | undefined) {
    if (!file) return;
    setError(null);
    setProgress(0);
    try {
      const { key } = await uploadMedia(workspaceId, file, setProgress);
      setProgress(null);
      onPick({ kind, asset: { key, alt: '', duration_sec: null, name: file.name } });
    } catch (e) {
      setProgress(null);
      setError((e as Error).message);
    }
  }

  const embed = link.trim() ? embedSrc(link.trim()) : null;

  return (
    <div className="dialog-backdrop">
      <dialog open className="dialog stack media-dialog" aria-label={`${KIND_LABEL[kind]} ekle`}>
        <div className="row between">
          <h2>{KIND_LABEL[kind]} ekle</h2>
          <button type="button" className="link" onClick={onClose}>
            Kapat
          </button>
        </div>
        <div className="tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'upload'}
            className={tab === 'upload' ? 'tab on' : 'tab'}
            onClick={() => setTab('upload')}
          >
            Bilgisayardan yükle
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'library'}
            className={tab === 'library' ? 'tab on' : 'tab'}
            onClick={() => setTab('library')}
          >
            Medya kütüphanem
          </button>
          {kind === 'video' && (
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'link'}
              className={tab === 'link' ? 'tab on' : 'tab'}
              onClick={() => setTab('link')}
            >
              YouTube / Vimeo bağlantısı
            </button>
          )}
        </div>

        {error && <p className="error">{error}</p>}

        {tab === 'upload' &&
          (enabled ? (
            <label
              className={over ? 'drop-zone over' : 'drop-zone'}
              onDragOver={(e) => {
                e.preventDefault();
                setOver(true);
              }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setOver(false);
                void upload(e.dataTransfer.files[0]);
              }}
            >
              <input
                type="file"
                accept={ACCEPT[kind]}
                className="sr-only"
                onChange={(e) => void upload(e.target.files?.[0])}
              />
              {progress === null ? (
                <>
                  <strong>Dosyayı buraya sürükleyin ya da tıklayıp seçin</strong>
                  <small className="muted">
                    {kind === 'image' &&
                      'JPG, PNG ya da WebP. Yüklenmeden önce otomatik küçültülür.'}
                    {kind === 'video' &&
                      'MP4. Uzun videolar için YouTube/Vimeo bağlantısı daha hızlıdır.'}
                    {kind === 'audio' && 'MP3 ya da M4A.'}
                  </small>
                </>
              ) : (
                <div className="stack tight upload-progress">
                  <strong>Yükleniyor %{progress}</strong>
                  <div className="bar">
                    <div style={{ width: `${progress}%` }} />
                  </div>
                  <small className="muted">
                    Bu pencere kapanmasın; bitince kendiliğinden eklenir.
                  </small>
                </div>
              )}
            </label>
          ) : (
            <p className="note">
              Medya depolama henüz bağlanmadı (kurulum sürüyor).
              {kind === 'video' && ' Şimdilik YouTube/Vimeo bağlantısı ekleyebilirsiniz.'}
            </p>
          ))}

        {tab === 'library' && (
          <div className="stack">
            {usage && (
              <small className="muted">
                Kullanılan alan: {fmtBytes(Number(usage.used_bytes))} / {usage.quota_mb} MB
              </small>
            )}
            {assets === null ? (
              <p className="muted">Yükleniyor…</p>
            ) : assets.length === 0 ? (
              <p className="muted">
                Henüz yüklenmiş {KIND_LABEL[kind].toLocaleLowerCase('tr')} yok.
              </p>
            ) : (
              <div className="media-grid">
                {assets.map((a) => (
                  <div key={a.id} className="media-item">
                    <button
                      type="button"
                      className="media-pick"
                      onClick={() => onPick({ kind, asset: a })}
                    >
                      {a.kind === 'image' && baseUrl ? (
                        <img src={mediaUrl(baseUrl, a.key) ?? ''} alt={a.alt} loading="lazy" />
                      ) : (
                        <span className="media-icon">{KIND_LABEL[a.kind]}</span>
                      )}
                      <small>{a.name || a.key.split('/').pop()}</small>
                      <small className="muted">{fmtBytes(a.bytes)}</small>
                    </button>
                    <ConfirmButton
                      label="Sil"
                      onConfirm={async () => {
                        try {
                          await deleteMedia(a.id);
                          await load();
                        } catch (e) {
                          setError((e as Error).message);
                        }
                      }}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {tab === 'link' && (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              if (embed) onPick({ kind: 'video', embedUrl: link.trim() });
            }}
          >
            <label>
              Video bağlantısı
              <input
                value={link}
                placeholder="https://www.youtube.com/watch?v=… ya da https://vimeo.com/…"
                onChange={(e) => setLink(e.target.value)}
              />
            </label>
            {link.trim() && !embed && (
              <small className="error">Yalnız YouTube ya da Vimeo bağlantısı eklenebilir.</small>
            )}
            {embed && (
              <iframe
                className="embed"
                src={embed}
                title="Video önizlemesi"
                allow="encrypted-media; picture-in-picture"
                allowFullScreen
              />
            )}
            <small className="muted">
              İpucu: Videoyu YouTube'da “liste dışı” ya da Vimeo'da “gizli” yayınlarsanız yalnız
              bağlantıyı bilenler görür. Depolama maliyeti yoktur.
            </small>
            <div>
              <button type="submit" disabled={!embed}>
                Videoyu ekle
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
