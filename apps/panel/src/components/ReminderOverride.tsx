import { type Reminder, reminderText } from '@imustro/shared';
import { useId } from 'react';
import { ReminderFields } from './ReminderFields';

type Choice = 'keep' | 'custom' | 'off';

/**
 * Programa özel hatırlatma seçimi. `value` bloğun props.reminder'ı:
 * undefined = içeriğin kendi ayarı (o da yoksa genel varsayılan) geçerli.
 * İçeriğin aslı hiçbir zaman değişmez.
 */
export function ReminderOverride({
  own,
  typeDefault,
  value,
  onChange,
  programName,
  disabled = false,
}: {
  own: Reminder | undefined;
  typeDefault: Reminder;
  value: Reminder | undefined;
  onChange: (r: Reminder | undefined) => void;
  programName: string;
  disabled?: boolean;
}) {
  const base = own ?? typeDefault;
  const choice: Choice = !value ? 'keep' : value.mode === 'none' ? 'off' : 'custom';
  const name = useId();
  return (
    <div className="stack tight reminder-override">
      <p className="note">
        {own ? 'Bu içeriğin kendi hatırlatması: ' : 'Kendi hatırlatması yok; genel varsayılan: '}
        <strong>{reminderText(base)}</strong>
      </p>
      <label className="check">
        <input
          type="radio"
          name={name}
          checked={choice === 'keep'}
          disabled={disabled}
          onChange={() => onChange(undefined)}
        />
        Böyle kalsın
      </label>
      <label className="check">
        <input
          type="radio"
          name={name}
          checked={choice === 'custom'}
          disabled={disabled}
          onChange={() =>
            onChange(base.mode === 'none' ? { mode: 'daily', time: '20:00' } : { ...base })
          }
        />
        <strong>Bu programda farklı olsun</strong>
      </label>
      {choice === 'custom' && value && (
        <div className="indent stack tight">
          <ReminderFields value={value} onChange={onChange} disabled={disabled} />
          <small className="muted">
            Yalnız “{programName}” programında geçerli. İçeriğin kendi ayarı değişmez.
          </small>
        </div>
      )}
      <label className="check">
        <input
          type="radio"
          name={name}
          checked={choice === 'off'}
          disabled={disabled}
          onChange={() => onChange({ mode: 'none' })}
        />
        Bu programda hatırlatma olmasın
      </label>
    </div>
  );
}
