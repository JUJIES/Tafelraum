import { ComputeEngine } from '@cortex-js/compute-engine';
import type { CalculatorState } from './runtime.ts';

const engine = new ComputeEngine();
const functions: Record<string, string> = {
  sin: 'sin',
  cos: 'cos',
  tan: 'tan',
  'sin⁻¹': 'arcsin',
  'cos⁻¹': 'arccos',
  'tan⁻¹': 'arctan',
  ln: 'ln',
  log: 'log',
};
const groups: Record<string, string> = {
  '√': '\\sqrt{',
  '∛': '\\sqrt[3]{',
  '^': '^{',
  '10ˣ': '10^{',
  eˣ: '\\exponentialE^{',
  '×10ˣ': '\\times 10^{',
  '(': '(',
};
const symbols: Record<string, string> = {
  '²': '^{2}',
  '³': '^{3}',
  '1/x': '^{-1}',
  '×': '\\times ',
  '÷': '/',
  'a/b': '/',
  '−': '-',
  ',': '.',
  π: '\\pi ',
  e: '\\exponentialE ',
  '%': '\\%',
  '(−)': '-',
};

// Only the teacher builds expressions, exclusively from keys and its own Ans.
export function evaluate({ tokens, deg }: CalculatorState, previous: number) {
  if (/\d{16}/.test(tokens.join(''))) throw Error();
  const stack: string[] = [];
  let source = '';
  for (const token of tokens) {
    if (functions[token]) {
      source += '\\' + functions[token] + '(';
      stack.push(')');
    } else if (groups[token]) {
      source += groups[token];
      stack.push(token === '(' ? ')' : '}');
    } else if (token === ')') {
      if (!stack.length) throw Error();
      source += stack.pop();
    } else if (token === 'Ans') source += '(' + String(previous).replace(/e([+-]?\d+)/, '\\times10^{$1}') + ')';
    else source += symbols[token] ?? token;
  }
  if (/[.]\d*[.]|[.+/-]$/.test(source) || stack.length > 12) throw Error();
  engine.angularUnit = deg ? 'deg' : 'rad';
  const expr = engine.parse(source + stack.reverse().join(''));
  if (!expr.isValid) throw Error();
  const value = expr.N(),
    answer = value.re;
  if (!Number.isFinite(answer) || value.im !== 0)
    throw new RangeError(Number.isFinite(value.im) && value.im ? 'real' : 'domain');
  const result = String(+answer.toPrecision(12)).replace('.', ',').replace('e+', 'e').replaceAll('-', '−');
  let fraction = '';
  if (Math.abs(answer) < 1e10 && !Number.isInteger(answer)) {
    const r = expr.evaluate().json;
    if (Array.isArray(r) && r[0] === 'Rational') fraction = r[1] + ' / ' + r[2];
  }
  return { answer, result, fraction, asFraction: !!fraction && tokens.includes('a/b') };
}
