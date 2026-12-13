import {
  exerciseImportToDefinition,
  importToDefinition,
  type RawExerciseImport,
  type RawImport,
} from '@imustro/shared';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { DocxError, extractDocxText } from '../lib/docxText';
import { DEFAULT_REMINDER } from '../lib/exerciseForm';
import { createInstrument } from '../lib/instrumentApi';
import { extractPdfText, PdfError } from '../lib/pdfText';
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
  defaultKind = 'instrument',
}: {
  workspaceId: string;
  startOpen?: boolean;
  onClose?: () => void;
  defaultKind?: 'instrument' | 'exercise';
}) {
  const [kind, setKind] = useState<'instrument' | 'exercise'>(defaultKind);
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
    const isPdf = f.type === 'application/pdf' || /\.pdf$/i.test(f.name);
    try {
      setStatus(isPdf ? 'PDF okunuyor…' : null);
      const t = isPdf ? await extractPdfText(f) : await extractDocxText(f);
      setStatus(null);
      if (!t.trim())
        return setError(
          isPdf
            ? 'Bu PDF taranmış (görüntü) görünüyor, içinde seçilebilir yazı yok. Word hâlini ya da metni yapıştırarak deneyin.'
            : 'Belgede metin bulunamadı (taranmış görüntü olabilir).',
        );
      setText(t);
      setFileName(f.name);
    } catch (e) {
      setStatus(null);
      setError(e instanceof DocxError || e instanceof PdfError ? e.message : 'Dosya okunamadı.');
    }
  }

  async function run() {
    setError(null);
    if (!text.trim())
      return setError('Önce bir Word ya da PDF dosyası seçin veya metni yapıştırın.');
    if (!consent) return setError('Lisans onayını işaretleyin.');
    setBusy(true);
    setStatus('Belge yapay zekâyla inceleniyor. Uzun ölçeklerde bu bir iki dakika sürebilir…');
    try {
      const { data, error: fe } = await supabase.functions.invoke('instrument-import', {
        body: { workspaceId, text, kind },
      });
      if (fe) {
        // Sunucu fonksiyonunun Türkçe hata mesajını göster.
        const body = await (fe as { context?: Response }).context?.json?.().catch(() => null);
        throw new Error((body as { error?: string } | null)?.error ?? fe.message);
      }
      const res = data as { raw?: unknown; error?: string };
      if (res.error || !res.raw) throw new Error(res.error ?? 'Yanıt alınamadı');

      setStatus('Taslak oluşturuluyor…');
      const isForm = kind === 'exercise';
      const result = isForm
        ? exerciseImportToDefinition(res.raw as RawExerciseImport)
        : importToDefinition(res.raw as RawImport);
      if (result.definition.items.length === 0)
        throw new Error(
          `Belgede ${isForm ? 'form alanı' : 'ölçek maddesi'} bulunamadı. ${result.warnings.join(' ')}`,
        );
      const { id, versionId } = await createInstrument(workspaceId, {
        name: result.name,
        description: result.description,
        license_note: license.trim(),
        ...(isForm
          ? {
              purpose: 'exercise' as const,
              exercise_settings: { reminder: DEFAULT_REMINDER, shareWithExpert: true },
            }
          : {}),
      });
      const { error: ue } = await supabase
        .from('instrument_versions')
        .update({ definition: result.definition })
        .eq('id', versionId);
      if (ue) throw new Error(ue.message);
      sessionStorage.setItem(importWarningsKey(id), JSON.stringify(result.warnings));
      navigate(isForm ? `/kutuphane/form/${id}` : `/olcekler/${id}`);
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
          Word / PDF'ten içe aktar
        </button>
      </div>
    );

  const left = quota ? Math.max(0, quota.limit - quota.used) : null;
  return (
    <fieldset className="card stack">
      <legend>Word ya da PDF'ten içe aktar (yapay zekâ ile taslak)</legend>
      <fieldset className="row wrap tight plain" aria-label="Ne içe aktarılıyor?">
        <button
          type="button"
          aria-pressed={kind === 'instrument'}
          className={kind === 'instrument' ? 'choice on' : 'choice'}
          disabled={busy}
          onClick={() => setKind('instrument')}
        >
          Ölçek
        </button>
        <button
          type="button"
          aria-pressed={kind === 'exercise'}
          className={kind === 'exercise' ? 'choice on' : 'choice'}
          disabled={busy}
          onClick={() => setKind('exercise')}
        >
          Egzersiz / ödev formu
        </button>
      </fieldset>
      <p className="muted">
        {kind === 'instrument'
          ? 'Maddeleri, yanıt seçeneklerini ve puanlama yönergesini içeren belgeyi (Word ya da PDF) seçin.'
          : 'Düşünce kaydı, duygu günlüğü gibi bir ödev formunu (Word ya da PDF) seçin; sütunlar ve kutular doldurulabilir alanlara çevrilir.'}{' '}
        Sistem bir taslak hazırlar; siz kontrol edip yayınlarsınız. Belgede danışan bilgisi
        olmamalı.
      </p>
      {quota && (
        <p className="muted">
          Bu ayki hak: {left} / {quota.limit}
          {quota.limit === 0 && ' (özellik şu an kapalı)'}
        </p>
      )}
      <label>
        Word (.docx) ya da PDF dosyası
        <input
          type="file"
          accept=".docx,.pdf,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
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
        Bu {kind === 'instrument' ? 'ölçeği' : 'formu'} kullanma ve dijital ortama aktarma hakkımız
        var (telifsiz, izinli, lisanslı ya da kendi hazırladığımız).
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
