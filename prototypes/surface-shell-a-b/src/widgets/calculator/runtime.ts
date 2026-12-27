export const calculatorWidth = 388,
  calculatorHeight = 692;
export const rows = [
  ['SHIFT', '←', '→', 'MODE'],
  ['sin', 'cos', 'tan', 'log', 'ln'],
  ['a/b', '√', '²', '^', 'π'],
  ['(', ')', '%', 'DEL', 'AC'],
  ['7', '8', '9', '×', '÷'],
  ['4', '5', '6', '+', '−'],
  ['1', '2', '3', '(−)', 'Ans'],
  ['0', ',', '×10ˣ', '='],
] as const;
export type Key = (typeof rows)[number][number] | 'sound';
export const alternate: Partial<Record<Key, string>> = {
  sin: 'sin⁻¹',
  cos: 'cos⁻¹',
  tan: 'tan⁻¹',
  log: '10ˣ',
  ln: 'eˣ',
  'a/b': 'S⇄D',
  '√': '∛',
  '²': '³',
  '^': '1/x',
  π: 'e',
};
const keys = new Set<string>([...rows.flat(), 'sound']);
export function validKey(value: unknown): value is Key {
  return typeof value === 'string' && keys.has(value);
}
type Carrier = { id: string; type: string; isDeleted?: boolean; customData?: Record<string, unknown> | null };
export function isCalculatorWidget(element: Carrier) {
  return (
    !element.isDeleted && element.type === 'rectangle' && element.customData?.surfaceKind === 'calculator-widget'
  );
}
export type CalculatorState = {
  id: string;
  revision: number;
  roomSequence: number;
  tokens: string[];
  pos: number;
  deg: boolean;
  shift: boolean;
  sound: boolean;
  finished: boolean;
  result: string;
  fraction: string;
  asFraction: boolean;
  error: string;
};
export type CalculatorWidget = CalculatorState & {
  x: number;
  y: number;
  width: number;
  height: number;
  angle: number;
  version: number;
};
export type CalculatorAction = (widget: CalculatorWidget, key: Key) => void;

function initial(id: string, revision: number): CalculatorState {
  return {
    id,
    revision,
    roomSequence: 0,
    tokens: [],
    pos: 0,
    deg: true,
    shift: false,
    sound: true,
    finished: false,
    result: '',
    fraction: '',
    asFraction: false,
    error: '',
  };
}

function edit(state: CalculatorState, key: Key) {
  const token = (state.shift && alternate[key]) || key;
  if (key === 'sound') {
    state.sound = !state.sound;
    return;
  }
  if (key === 'SHIFT') {
    state.shift = !state.shift;
    return;
  }
  state.shift = false;
  state.error = '';
  if (key === 'MODE') {
    state.deg = !state.deg;
    return;
  }
  if (token === 'S⇄D' || key === '=') {
    if (state.finished && state.fraction) state.asFraction = !state.asFraction;
    return;
  }
  if (key === 'AC') {
    state.tokens = [];
    state.pos = 0;
  } else if (key === '←' || key === '→')
    state.pos = Math.max(0, Math.min(state.tokens.length, state.pos + (key === '←' ? -1 : 1)));
  else if (key === 'DEL') {
    if (state.pos) state.tokens.splice(--state.pos, 1);
  } else {
    if (state.finished) {
      state.tokens = ['+', '−', '×', '÷', '²', '³', '^', '%', 'a/b', '1/x', '×10ˣ'].includes(token) ? ['Ans'] : [];
      state.pos = state.tokens.length;
    }
    if (state.tokens.length >= 90) {
      state.error = 'Term zu lang';
      return;
    }
    state.tokens.splice(state.pos++, 0, token);
  }
  state.finished = false;
  state.result = state.fraction = '';
  state.asFraction = false;
}

// Revision identifies a carrier lifetime. Independent Room sequence numbers let
// rapid taps arrive before the first echo, while excluding replayed commands.
export class CalculatorRuntime {
  private entries = new Map<string, { state: CalculatorState; answer: number; queue: Promise<void> }>();
  private listeners = new Set<() => void>();
  private snapshot: readonly CalculatorState[] = [];
  private revision = 0;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.snapshot;
  get(id: string) {
    return this.entries.get(id)?.state;
  }
  private publish() {
    this.snapshot = Array.from(this.entries.values(), (entry) => entry.state);
    this.listeners.forEach((listener) => listener());
  }
  reconcile(elements: readonly Carrier[]) {
    const ids = new Set(elements.filter(isCalculatorWidget).map((e) => e.id));
    let changed = false;
    for (const id of ids)
      if (!this.entries.has(id)) {
        this.entries.set(id, { state: initial(id, ++this.revision), answer: 0, queue: Promise.resolve() });
        changed = true;
      }
    for (const id of this.entries.keys())
      if (!ids.has(id)) {
        this.entries.delete(id);
        changed = true;
      }
    if (changed) this.publish();
  }
  apply(id: string, key: Key, revision: number, sequence?: number) {
    const entry = this.entries.get(id);
    if (!entry || entry.state.revision !== revision || !validKey(key)) return;
    entry.queue = entry.queue.then(async () => {
      if (this.entries.get(id) !== entry || (sequence !== undefined && sequence <= entry.state.roomSequence))
        return;
      const state = { ...entry.state, tokens: [...entry.state.tokens] };
      if (sequence !== undefined) state.roomSequence = sequence;
      if (key === '=' && !state.finished && state.tokens.length) {
        state.shift = false;
        try {
          const { evaluate } = await import('./evaluate.ts');
          if (this.entries.get(id) !== entry) return;
          const { answer, ...display } = evaluate(state, entry.answer);
          entry.answer = answer;
          Object.assign(state, display, { finished: true, error: '' });
        } catch (error) {
          state.error =
            error instanceof RangeError && error.message === 'real'
              ? 'Nicht reell'
              : error instanceof RangeError && error.message === 'domain'
                ? 'Nicht definiert'
                : 'Eingabe prüfen';
        }
      } else edit(state, key);
      entry.state = state;
      this.publish();
    });
    return entry.queue;
  }
}
