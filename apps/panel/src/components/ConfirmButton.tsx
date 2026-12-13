import { useEffect, useState } from 'react';

/** İki tıklamalı onay: ilk tıklama 4 sn boyunca "Emin misiniz?" sorar. */
export function ConfirmButton({
  label,
  onConfirm,
}: {
  label: string;
  onConfirm: () => Promise<void>;
}) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);
  return armed ? (
    <button
      type="button"
      className="link danger"
      onClick={() => {
        setArmed(false);
        void onConfirm();
      }}
    >
      Emin misiniz? {label}
    </button>
  ) : (
    <button type="button" className="link" onClick={() => setArmed(true)}>
      {label}
    </button>
  );
}
