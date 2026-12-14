import { DAY_LABEL, type Reminder, reminderText } from '@imustro/shared';

const MODES: { mode: Reminder['mode']; label: string }[] = [
  { mode: 'daily', label: 'Her gün' },
  { mode: 'weekdays', label: 'Belirli günler' },
  { mode: 'after_session', label: 'Seanstan sonra' },
  { mode: 'none', label: 'Hatırlatma yok' },
];

/** Bir hatırlatmayı düzenleme alanları: sıklık, günler, saat. */
export function ReminderFields({
  value,
  onChange,
  disabled = false,
}: {
  value: Reminder;
  onChange: (r: Reminder) => void;
  disabled?: boolean;
}) {
  const time = 'time' in value ? value.time : '20:00';
  const keep =
    value.clientCanChange === undefined ? {} : { clientCanChange: value.clientCanChange };
  const toMode = (mode: Reminder['mode']): Reminder => {
    switch (mode) {
      case 'none':
        return { mode, ...keep };
      case 'daily':
        return { mode, time, ...keep };
      case 'weekdays':
        return { mode, time, days: value.mode === 'weekdays' ? value.days : [1, 3, 5], ...keep };
      case 'after_session':
        return {
          mode,
          time,
          afterDays: value.mode === 'after_session' ? value.afterDays : 2,
          ...keep,
        };
    }
  };
  return (
    <div className="stack tight">
      <fieldset className="row wrap tight plain" aria-label="Ne sıklıkla">
        {MODES.map((m) => (
          <button
            key={m.mode}
            type="button"
            className={value.mode === m.mode ? 'chip on' : 'chip'}
            aria-pressed={value.mode === m.mode}
            disabled={disabled}
            onClick={() => onChange(toMode(m.mode))}
          >
            {m.label}
          </button>
        ))}
      </fieldset>
      {value.mode === 'weekdays' && (
        <fieldset className="row wrap tight plain" aria-label="Günler">
          {DAY_LABEL.map((d, i) => {
            const on = value.days.includes(i + 1);
            return (
              <button
                key={d}
                type="button"
                className={on ? 'chip on' : 'chip'}
                aria-pressed={on}
                disabled={disabled || (on && value.days.length === 1)}
                onClick={() =>
                  onChange({
                    ...value,
                    days: on
                      ? value.days.filter((x) => x !== i + 1)
                      : [...value.days, i + 1].sort((a, b) => a - b),
                  })
                }
              >
                {d}
              </button>
            );
          })}
        </fieldset>
      )}
      {value.mode !== 'none' && (
        <div className="row wrap tight">
          {value.mode === 'after_session' && (
            <label className="row tight">
              <input
                type="number"
                className="num"
                min={0}
                max={14}
                value={value.afterDays}
                disabled={disabled}
                onChange={(e) =>
                  onChange({
                    ...value,
                    afterDays: Math.max(0, Math.min(14, Number(e.target.value) || 0)),
                  })
                }
              />
              gün sonra
            </label>
          )}
          <label className="row tight">
            Saat
            <input
              type="time"
              value={time}
              disabled={disabled}
              onChange={(e) => e.target.value && onChange({ ...value, time: e.target.value })}
            />
          </label>
        </div>
      )}
      <small className="muted">{reminderText(value)}</small>
    </div>
  );
}
