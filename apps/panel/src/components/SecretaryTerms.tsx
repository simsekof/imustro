import { useState } from 'react';
import { supabase } from '../lib/supabase';
import { Icon } from './ui';

/**
 * Sekreterin ilk girişi: gizlilik taahhüdü (KVKK). Onaylanmadan sunucu hiçbir
 * randevu ya da danışan bilgisi vermez; onay tarihiyle saklanır.
 */
export function SecretaryTerms({
  workspaceId,
  onAccepted,
}: {
  workspaceId: string;
  onAccepted: () => void;
}) {
  const [ok, setOk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function accept() {
    setBusy(true);
    const { error: e } = await supabase.rpc('accept_secretary_terms', {
      p_workspace_id: workspaceId,
    });
    setBusy(false);
    if (e) return setError(e.message);
    onAccepted();
  }
  return (
    <section className="stack" style={{ maxWidth: 640 }}>
      <h1>Hoş geldiniz</h1>
      <div className="card stack">
        <div className="row">
          <Icon name="lock" />
          <strong>Gizlilik taahhüdü</strong>
        </div>
        <p style={{ margin: 0 }}>
          Sekreter olarak danışanların adını, iletişim bilgisini ve randevu saatlerini göreceksiniz.
          Bu bilgiler sağlık verisi sayılır (KVKK).
        </p>
        <ul style={{ margin: 0 }}>
          <li>Bilgileri yalnız randevu işleri için kullanırım.</li>
          <li>Kimseyle paylaşmam, ekran görüntüsü ya da dışarıya kopya almam.</li>
          <li>Görev bitince bu hesabı kullanmayı bırakırım.</li>
        </ul>
        <p className="muted" style={{ margin: 0 }}>
          Notlar, form yanıtları, ölçekler, Duygu Kartları ve mesajlar size hiç gösterilmez.
        </p>
        <label className="check">
          <input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} />
          Okudum, gizlilik kurallarına uyacağımı kabul ediyorum.
        </label>
        {error && <p className="error">{error}</p>}
        <button type="button" disabled={!ok || busy} onClick={() => void accept()}>
          Onayla ve başla
        </button>
      </div>
    </section>
  );
}
