import { importToDefinition, type RawImport } from '@imustro/shared';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { DocxError, extractDocxText } from '../lib/docxText';
import { createInstrument } from '../lib/instrumentApi';
import { supabase } from '../lib/supabase';

/** Oluşturucu, içe aktarmanın uyarılarını bu anahtardan okur (sekme kapanınca silinir). */
export const importWarningsKey = (instrumentId: string) =>
  `imustro:import-warnings:${instrumentId}`;

interface Quota {
  limit: number;
  used: number;
}

/**
 * Word'den ölçek içe aktarma. Belge tarayıcıda metne çevrilir, metin sunucu
 * fonksiyonunda yapay zekâyla ölçek yapısına dönüştürülür; sonuç TASLAK olarak
 * oluşturucuda açılır. Hiçbir şey otomatik yayınlanmaz.
 */
export function ImportInstrument({
  workspaceId,
  startOpen = false,
  onClose,
}: {
  workspaceId: string;
  startOpen?: boolean;
  onClose?: () => void;
}) {
  const navigate = useNavigate();
  const [open, setOpenState] = useState(startOpen);
  const setOpen = (v: boolean) => {
    setOpenState(v);
    if (!v) onClose?.();
  };
  const [quota, setQuota] = useState<Quota | null>(null);
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [license, setLicense] = useState('');
  const [consent, setConsent] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    void supabase
      .rpc('ai_import_quota', { p_workspace_id: workspaceId })
      .then(({ data }) => setQuota((data as Quota | null) ?? null));
  }, [open, workspaceId]);

  async function onFile(f: File | undefined) {
    setError(null);
    if (!f) return;
    try {
      const t = await extractDocxText(f);
      if (!t.trim()) return setError('Belgede metin bulunamadı (taranmış görüntü olabilir).');
      setText(t);
      setFileName(f.name);
    } catch (e) {
      setError(e instanceof DocxError ? e.message : 'Dosya okunamadı.');
    }
  }

  async function run() {
    setError(null);
    if (!text.trim()) return setError('Önce bir Word dosyası seçin ya da metni yapıştırın.');
    if (!consent) return setError('Lisans onayını işaretleyin.');
    setBusy(true);
    setStatus('Belge yapay zekâyla inceleniyor. Uzun ölçeklerde bu bir iki dakika sürebilir…');
    try {
      const { data, error: fe } = await supabase.functions.invoke('instrument-import', {
        body: { workspaceId, text },
      });
      if (fe) {
        // Sunucu fonksiyonunun Türkçe hata mesajını göster.
        const body = await (fe as { context?: Response }).context?.json?.().catch(() => null);
        throw new Error((body as { error?: string } | null)?.error ?? fe.message);
      }
      const res = data as { raw?: RawImport; error?: string };
      if (res.error || !res.raw) throw new Error(res.error ?? 'Yanıt alınamadı');

      setStatus('Taslak oluşturuluyor…');
      const result = importToDefinition(res.raw);
      if (result.definition.items.length === 0)
        throw new Error(`Belgede ölçek maddesi bulunamadı. ${result.warnings.join(' ')}`);
      const { id, versionId } = await createInstrument(workspaceId, {
        name: result.name,
        description: result.description,
        license_note: license.trim(),
      });
      const { error: ue } = await supabase
        .from('instrument_versions')
        .update({ definition: result.definition })
        .eq('id', versionId);
      if (ue) throw new Error(ue.message);
      sessionStorage.setItem(importWarningsKey(id), JSON.stringify(result.warnings));
      navigate(`/olcekler/${id}`);
    } catch (e) {
      setError((e as Error).message);
      setStatus(null);
      setBusy(false);
    }
  }

  if (!open)
    return (
      <div>
        <button type="button" className="secondary" onClick={() => setOpen(true)}>
          Word'den içe aktar
        </button>
      </div>
    );

  const left = quota ? Math.max(0, quota.limit - quota.used) : null;
  return (
    <fieldset className="card stack">
      <legend>Word'den içe aktar (yapay zekâ ile taslak)</legend>
      <p className="muted">
        Maddeleri, yanıt seçeneklerini ve puanlama yönergesini içeren Word belgesini seçin. Sistem
        bir taslak hazırlar; siz kontrol edip deneyerek yayınlarsınız. Belgeye yalnız ölçek metni
        koyun: danışan bilgisi içermemeli.
      </p>
      {quota && (
        <p className="muted">
          Bu ayki hak: {left} / {quota.limit}
          {quota.limit === 0 && ' (özellik şu an kapalı)'}
        </p>
      )}
      <label>
        Word dosyası (.docx)
        <input
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          disabled={busy}
          onChange={(e) => void onFile(e.target.files?.[0])}
        />
      </label>
      <label>
        {fileName ? `Çıkarılan metin (${fileName}) — gerekirse düzeltin` : 'Ya da metni yapıştırın'}
        <textarea rows={8} value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />
      </label>
      <small className="muted">{text.length.toLocaleString('tr-TR')} karakter</small>
      <label>
        Kaynak ve lisans notu (ör. yazar, yayın, izin)
        <input
          value={license}
          maxLength={1000}
          disabled={busy}
          onChange={(e) => setLicense(e.target.value)}
        />
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={consent}
          disabled={busy}
          onChange={(e) => setConsent(e.target.checked)}
        />
        Bu ölçeği kullanma ve dijital ortama aktarma hakkımız var (telifsiz, izinli ya da lisanslı).
      </label>
      <div className="row">
        <button
          type="button"
          disabled={busy || left === 0 || !text.trim() || !consent}
          onClick={() => void run()}
        >
          Taslak oluştur
        </button>
        <button type="button" className="link" disabled={busy} onClick={() => setOpen(false)}>
          Vazgeç
        </button>
      </div>
      {status && <p className="muted">{status}</p>}
      {error && <p className="error">{error}</p>}
    </fieldset>
  );
}
