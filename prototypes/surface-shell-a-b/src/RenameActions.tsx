import {Check, X} from 'lucide-react';
import {t} from './i18n';

export function RenameActions({disabled, saving, onCancel}: {
  disabled: boolean; saving?: boolean; onCancel(): void;
}) {
  const save = t(saving ? 'Speichern…' : 'Speichern');
  return <>
    <button className="action-button icon-only rename-action" type="submit"
      aria-label={save} title={save} disabled={disabled || saving}>
      <Check size={18} aria-hidden="true"/>
    </button>
    <button className="action-button icon-only rename-action" type="button"
      aria-label={t('Abbrechen')} title={t('Abbrechen')} disabled={saving} onClick={onCancel}>
      <X size={18} aria-hidden="true"/>
    </button>
  </>;
}
