import {useId, useState, type MouseEvent, type ReactNode} from 'react';
import {CircleHelp} from 'lucide-react';
import {t} from './i18n';

export function AgentRightRow({label, help, checked, disabled, onChange, children}: {
  label: string; help: string; checked: boolean; disabled?: boolean;
  onChange(event: MouseEvent<HTMLButtonElement>): void; children?: ReactNode;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return <div className="agent-right-row">
    <div className="agent-right-name">{label}{children && <div id={id + '-detail'}>{children}</div>}</div>
    <button type="button" className="action-button icon-only agent-right-help" title={help}
      aria-label={t('Info zu {0}', label)} aria-expanded={open} aria-controls={id}
      onClick={() => setOpen(!open)}><CircleHelp size={16} aria-hidden="true"/></button>
    <button type="button" className="agent-right-switch" role="switch" aria-label={label}
      aria-describedby={(children ? id + '-detail ' : '') + id} aria-checked={checked}
      aria-disabled={disabled || undefined} onClick={event => { if (!disabled) onChange(event); }}>
      <span aria-hidden="true"/>
    </button>
    <p id={id} hidden={!open}>{help}</p>
  </div>;
}
