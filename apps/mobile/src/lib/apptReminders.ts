/**
 * Görüşme hatırlatmaları: danışan ve uzman rolü için birlikte, telefonda yerel.
 * Kimin için kurulacağını ModeProvider bildirir (setReminderOwner); randevu
 * verilince/ertelenince/iptal edilince ve uygulama açılınca refreshApptReminders
 * çağrılır. Sunucu maliyeti yok: iki küçük sorgu, yalnız plan değişince kurulum.
 */
import { apptReminderPlan } from './apptLogic';
import { loadSettingsFor, resetReminderThrottle } from './clientData';
import { clearAllReminders, syncApptReminders } from './notifications';
import { getPrefs, setPrefs } from './prefs';
import { serverReminders } from './push';
import { supabase } from './supabase';

let owner: string | null = null; // null = henüz bilinmiyor (oturum yükleniyor)
let lastPlan = '';
let running: Promise<void> | null = null;

/**
 * Oturumdaki kişi ('' = çıkış yapıldı). Bu telefonda hatırlatmaları en son başka
 * biri için kurulmuşsa (ya da çıkış yapıldıysa) eskilerin hepsi silinir.
 */
export async function setReminderOwner(me: string): Promise<void> {
  if (me === owner) return;
  owner = me;
  lastPlan = '';
  resetReminderThrottle();
  const prefs = await getPrefs();
  if ((prefs.reminderOwner ?? '') === me) return;
  await clearAllReminders();
  await setPrefs({ reminderOwner: me });
}

export function refreshApptReminders(): Promise<void> {
  // Aynı anda gelen çağrılar tek kuruluma iner.
  running ??= run().finally(() => {
    running = null;
  });
  return running;
}

async function run(): Promise<void> {
  const me = owner;
  if (!me) return;
  try {
    // Bildirim adresi kayıtlıysa hatırlatmayı sunucu gönderir: yereldekiler silinir (çift olmasın).
    if (await serverReminders(me)) {
      if (lastPlan !== '[]') await syncApptReminders([]);
      lastPlan = '[]';
      return;
    }
    const { data, error } = await supabase
      .from('appointments')
      .select('id, workspace_id, expert_id, starts_at, status')
      .or(`client_id.eq.${me},expert_id.eq.${me}`)
      .eq('status', 'scheduled')
      .gte('starts_at', new Date().toISOString())
      .order('starts_at')
      .limit(40);
    if (error) return;
    const list = (data ?? []) as {
      id: string;
      workspace_id: string;
      expert_id: string;
      starts_at: string;
      status: 'scheduled';
    }[];
    // Hatırlatma zamanları randevunun uzmanının ayarından (yoksa kliniğin); klinik başına tek sorgu.
    const readers = new Map<string, Awaited<ReturnType<typeof loadSettingsFor>>>();
    for (const ws of new Set(list.map((a) => a.workspace_id)))
      readers.set(ws, await loadSettingsFor(ws));
    const offsets = new Map<string, readonly number[]>();
    for (const a of list)
      offsets.set(
        a.id,
        readers.get(a.workspace_id)?.(a.expert_id)('sessions.reminder_offsets_minutes') ?? [],
      );
    if (owner !== me) return; // bu arada kişi değiştiyse kurma
    const plan = apptReminderPlan(list, (a) => offsets.get(a.id) ?? [], new Date());
    const key = JSON.stringify(plan);
    if (key === lastPlan) return;
    lastPlan = key;
    await syncApptReminders(plan);
  } catch {
    // Kurulamazsa bir sonraki açılışta yeniden denenir.
  }
}
