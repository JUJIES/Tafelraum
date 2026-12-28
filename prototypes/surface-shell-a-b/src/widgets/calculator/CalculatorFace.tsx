import { surfaceClientRect } from '../../canvas/surface-scale';
import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { t } from '../../i18n';
import { calculatorWidth, alternate, rows, validKey, type CalculatorAction, type CalculatorWidget, type Key } from './runtime';
import { clickSound } from './sound';
import './calculator.css';

// Use the original sprite grid at the widget's base size. WebKit applies
// CSS zoom twice to container query units inside an enlarged widget.
const faceWidth = calculatorWidth * 1.2765;
const faceUnit = faceWidth / 100;
const unit = (n: number) => (n * faceWidth) / 1024 + 'px';
function geometry(key: Key, row: number, column: number) {
  const [x, y, w, h, hit] =
    row === 0
      ? [
          [161, 496, 172, 80, 108],
          [371, 495, 141, 81, 108],
          [512, 495, 140, 81, 108],
          [689, 496, 173, 81, 108],
        ][column]
      : [
          [155, 302, 448, 594, 742][column] - (key === '=' ? 5 : 0),
          [614, 724, 831, 944, 1059, 1177, 1298][row - 1],
          key === '=' ? 284 : 132,
          [87, 87, 89, 97, 100, 102, 108][row - 1],
          [108, 107, 108, 113, 116, 118, 121][row - 1],
        ];
  const pad = key === '←' || key === '→' ? 0 : 7;
  const frame = {
    left: unit(x - pad),
    top: unit(y + (h - hit) / 2),
    width: unit(w + 2 * pad),
    height: unit(hit),
    borderRadius: key === '←' ? 'var(--arrow-radius) 0 0 var(--arrow-radius)' : key === '→' ? '0 var(--arrow-radius) var(--arrow-radius) 0' : undefined,
  };
  const cap = { left: unit(pad), top: unit((hit - h) / 2), width: unit(w), height: unit(h) };
  return { frame, cap, backgroundPosition: unit(-x) + ' ' + unit(-y) };
}
const buttons = rows.flatMap((row, i) => row.map((key, j) => ({ key, ...geometry(key, i, j) })));

function formula({ tokens, finished, pos }: CalculatorWidget) {
  const parts: ReactNode[][] = [[]];
  const groups: string[] = [];
  const current = () => parts[parts.length - 1];
  function close() {
    const op = groups.pop();
    if (!op) {
      current().push(')');
      return;
    }
    const content = parts.pop();
    if (op === '√' || op === '∛')
      current().push(
        op,
        <span key={parts.length + ':' + current().length} className="root">
          {content}
        </span>,
      );
    else if (op === '^' || op.endsWith('ˣ'))
      current().push(
        op === '^' ? '' : op.slice(0, -1),
        <sup key={parts.length + ':' + current().length}>{content}</sup>,
      );
    else current().push(content, ')');
  }
  for (let i = 0; i <= tokens.length; i++) {
    if (i === pos && !finished) current().push(<i key="cursor" className="cursor" />);
    const token = tokens[i];
    if (!token) continue;
    if (token === ')') {
      close();
      continue;
    }
    const fn = /^(sin|cos|tan|ln|log)/.test(token);
    if (fn || token === '(' || ['√', '∛', '^'].includes(token) || token.endsWith('ˣ')) {
      if (fn || token === '(') current().push(fn ? token + '(' : '(');
      groups.push(token);
      parts.push([]);
    } else
      current().push(
        (
          { 'a/b': '/', '1/x': '⁻¹', '(−)': '−', '+': ' + ', '×': ' × ', '÷': ' ÷ ', '−': ' − ' } as Record<
            string,
            string
          >
        )[token] ?? token,
      );
  }
  while (groups.length) close();
  return parts[0];
}

function DisplayLine({ name, size, children }: { name: string; size: number; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!,
      child = el.firstElementChild as HTMLElement;
    el.style.fontSize = size * faceUnit + 'px';
    const fitted = Math.min(size, (size * (el.clientWidth - 3)) / Math.max(1, child.offsetWidth));
    el.style.fontSize = Math.max(3.2, fitted) * faceUnit + 'px';
    const cursor = el.querySelector<HTMLElement>('.cursor');
    el.scrollLeft = cursor ? cursor.offsetLeft - el.clientWidth * 0.8 : el.scrollWidth;
  }, [children, size]);
  return (
    <div ref={ref} className={name} aria-live={name === 'readout' ? 'polite' : undefined}>
      <span>{children}</span>
    </div>
  );
}

const shortcuts: Record<string, string> = {
  Enter: '=',
  Escape: 'AC',
  Backspace: 'DEL',
  Delete: 'DEL',
  ArrowLeft: '←',
  ArrowRight: '→',
  '*': '×',
  '/': '÷',
  '-': '−',
  '.': ',',
  s: 'sin',
  c: 'cos',
  t: 'tan',
  r: '√',
  p: 'π',
};

export function CalculatorFace({ widget, onAction }: { widget: CalculatorWidget; onAction?: CalculatorAction }) {
  const timers = useRef(new Map<HTMLElement, number>());
  useLayoutEffect(
    () => () => {
      timers.current.forEach((id) => clearTimeout(id));
    },
    [],
  );
  const press = (b: HTMLElement, x = 0.5, y = 0.5) => {
    clearTimeout(timers.current.get(b));
    b.dataset.start = String(performance.now());
    b.style.setProperty('--x', x * 100 + '%');
    b.style.setProperty('--y', y * 100 + '%');
    b.style.setProperty('--rx', (0.5 - y) * 10 + 'deg');
    b.style.setProperty('--ry', (x - 0.5) * 10 + 'deg');
    b.classList.add('down');
    if (widget.sound) clickSound(false);
  };
  const release = (b: HTMLElement) => {
    if (!b.dataset.start) return;
    const duration = performance.now() - Number(b.dataset.start);
    delete b.dataset.start;
    timers.current.set(
      b,
      window.setTimeout(
        () => {
          b.classList.remove('down');
          if (widget.sound) clickSound(true);
        },
        Math.max(0, 78 - duration),
      ),
    );
  };
  const Speaker = widget.sound ? Volume2 : VolumeX;
  return (
    <div className="calculator-case">
      <div
        className="calculator-face"
        style={{ width: faceWidth, '--unit': faceUnit + 'px' } as CSSProperties}
        role="group"
        aria-label={t('Taschenrechner')}
        onKeyDown={(event) => {
          if (!onAction || event.ctrlKey || event.metaKey || event.altKey || event.key === ' ') return;
          if (event.key === 'Enter' && (event.target as Element).closest('.speaker')) return;
          const key = shortcuts[event.key] ?? event.key;
          if (!validKey(key)) return;
          event.preventDefault();
          if (event.repeat) return;
          const button = event.currentTarget.querySelector<HTMLElement>('[data-key="' + key + '"]');
          if (button) {
            press(button);
            release(button);
            onAction(widget, key);
          }
        }}
      >
        <div className="lcd">
          <div className="indicators">
            <span>{widget.shift ? 'SHIFT' : widget.finished && widget.fraction ? '= S⇄D' : ''}</span>
            <span>{widget.deg ? 'DEG' : 'RAD'}</span>
          </div>
          <DisplayLine name="term" size={6.6}>
            {formula(widget)}
          </DisplayLine>
          <DisplayLine name="readout" size={widget.error ? 5 : 9}>
            {widget.error
              ? t(widget.error)
              : widget.finished
                ? widget.asFraction && widget.fraction
                  ? widget.fraction
                  : widget.result
                : widget.tokens.length
                  ? ''
                  : '0'}
          </DisplayLine>
        </div>
        <button
          type="button"
          className="speaker"
          aria-label={t('Tastenton')}
          aria-pressed={widget.sound}
          disabled={!onAction}
          onClick={() => {
            if (!widget.sound) clickSound(false);
            onAction?.(widget, 'sound');
          }}
        >
          <span className="speaker-key">
            <Speaker aria-hidden="true" />
          </span>
        </button>
        {buttons.map(({ key, frame, cap, backgroundPosition }) => {
          const second = widget.shift && alternate[key];
          return (
            <button
              type="button"
              data-key={key}
              key={key}
              aria-label={second || key}
              style={frame as CSSProperties}
              aria-pressed={key === 'SHIFT' ? widget.shift : undefined}
              disabled={!onAction}
              onPointerDown={(e) => {
                if (e.button !== 0 || !e.isPrimary || !onAction) return;
                const b = e.currentTarget,
                  r = surfaceClientRect(b);
                b.setPointerCapture(e.pointerId);
                press(b, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
              }}
              onPointerCancel={(e) => release(e.currentTarget)}
              onLostPointerCapture={(e) => release(e.currentTarget)}
              onPointerUp={(e) => {
                const b = e.currentTarget;
                if (!b.dataset.start || !b.hasPointerCapture(e.pointerId)) return;
                release(b);
                if (document.elementFromPoint(e.clientX, e.clientY) === b) onAction?.(widget, key);
              }}
              onClick={(e) => {
                if (e.detail === 0) {
                  press(e.currentTarget);
                  release(e.currentTarget);
                  onAction?.(widget, key);
                }
              }}
            >
              <span className="well" style={cap} />
              <span className="cap" style={{ ...cap, backgroundPosition }}>
                {second && <span className="alt">{second}</span>}
                <span className="light" />
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
