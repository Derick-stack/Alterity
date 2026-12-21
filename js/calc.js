// Exact math for the tutor. AI models are bad at arithmetic, so:
//   • the AI can write [[calc: 12.5 / 18.02]] and the app fills in the real result, and
//   • "Calculator check" re-does every "numbers = number" line in the student's work.
// A small parser, never eval: numbers, + − × ÷ ^, parentheses, sqrt/ln/log/abs, pi and e.

const FUNCTIONS = { sqrt: Math.sqrt, ln: Math.log, log: Math.log10, abs: Math.abs };

/** Tidies everyday notation: × ÷ −, "6.02 x 10^23", commas in 1,000. */
export function normalize(text) {
  return String(text)
    .replace(/[×·∙]/g, '*').replace(/÷/g, '/').replace(/[−–—]/g, '-').replace(/√\s*\(/g, 'sqrt(').replace(/π/g, 'pi')
    .replace(/(\d)\s*[xX]\s*10\s*\^/g, '$1*10^')
    // "9 x 18" means times when x sits between two numbers.
    .replace(/(\d)\s*[xX]\s*(?=[\d.(])/g, '$1*')
    .replace(/(\d),(\d{3})(?!\d)/g, '$1$2')
    .trim();
}

function tokenize(text) {
  const tokens = [];
  const pattern = /\s*(?:(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+(?:e[+-]?\d+)?)|([a-z]+)|(\*\*|[-+*/^()]))/giy;
  let match;
  let index = 0;
  while (index < text.length) {
    pattern.lastIndex = index;
    match = pattern.exec(text);
    if (!match) return null;
    if (match[1] !== undefined) tokens.push({ type: 'num', value: Number(match[1]) });
    else if (match[2] !== undefined) tokens.push({ type: 'name', value: match[2].toLowerCase() });
    else tokens.push({ type: 'op', value: match[3] === '**' ? '^' : match[3] });
    index = pattern.lastIndex;
    if (/^\s*$/.test(text.slice(index))) break;
  }
  return tokens;
}

/** Evaluates an arithmetic expression. Returns a finite number, or null if it isn't plain arithmetic. */
export function evaluate(expression) {
  const text = normalize(expression);
  if (!text || text.length > 200) return null;
  const tokens = tokenize(text);
  if (!tokens?.length) return null;
  let position = 0;
  const peek = () => tokens[position];
  const take = () => tokens[position++];
  const isOp = value => peek()?.type === 'op' && peek().value === value;

  function primary() {
    const token = take();
    if (!token) throw new Error('end');
    if (token.type === 'num') return token.value;
    if (token.type === 'name') {
      if (token.value === 'pi') return Math.PI;
      if (token.value === 'e') return Math.E;
      const fn = FUNCTIONS[token.value];
      if (!fn || !isOp('(')) throw new Error('name');
      take();
      const value = sum();
      if (!isOp(')')) throw new Error('paren');
      take();
      return fn(value);
    }
    if (token.value === '(') {
      const value = sum();
      if (!isOp(')')) throw new Error('paren');
      take();
      return value;
    }
    if (token.value === '-') return -power();
    if (token.value === '+') return power();
    throw new Error('token');
  }
  function power() {
    const base = primary();
    if (isOp('^')) { take(); return base ** unary(); }
    return base;
  }
  function unary() {
    if (isOp('-')) { take(); return -unary(); }
    if (isOp('+')) { take(); return unary(); }
    return power();
  }
  function product() {
    let value = unary();
    while (isOp('*') || isOp('/') || peek()?.type === 'num' || peek()?.type === 'name' || isOp('(')) {
      // "2(3+4)" and "2pi" multiply.
      if (isOp('*') || isOp('/')) { const op = take().value; const right = unary(); value = op === '*' ? value * right : value / right; }
      else value *= unary();
    }
    return value;
  }
  function sum() {
    let value = product();
    while (isOp('+') || isOp('-')) { const op = take().value; const right = product(); value = op === '+' ? value + right : value - right; }
    return value;
  }
  try {
    const value = sum();
    if (position !== tokens.length) return null;
    return Number.isFinite(value) ? value : null;
  } catch {
    return null;
  }
}

/** A result for people: up to 10 significant digits, trailing zeros dropped, × 10^n when very big or small. */
export function format(value) {
  if (!Number.isFinite(value)) return '';
  if (value === 0) return '0';
  const size = Math.abs(value);
  if (size >= 1e9 || size < 1e-5) {
    const [mantissa, exponent] = value.toExponential(6).split('e');
    return `${String(Number(mantissa))} × 10^${Number(exponent)}`;
  }
  return String(Number(value.toPrecision(10)));
}

/** Replaces each [[calc: expression]] with its result. One that can't be worked out keeps the expression. */
export function resolveCalc(text) {
  return String(text).replace(/\[\[\s*calc\s*:\s*([^\]]{1,200})\]\]/gi, (_, expression) => {
    const value = evaluate(expression);
    return value === null ? expression.trim() : format(value);
  });
}

const ARITHMETIC = /^[\d\s.+\-*/^()×÷·−xX,e√πa-z]+$/i;
const NUMBER = /^\s*(-?\d[\d,]*\.?\d*|-?\.\d+)\s*([a-zA-Z%°/]*\s*)$/;

/**
 * Re-does the arithmetic in a student's work: every "numbers = number" step on a line, like
 * "12.5 / 18.02 = 0.69". Rounded answers count as right (0.69 for 0.6937). Lines with letters
 * (x = 6) or no operator are skipped. Returns [{ line, expression, written, exact, ok }].
 */
export function checkArithmetic(work) {
  const results = [];
  String(work).split('\n').forEach((line, index) => {
    const parts = line.split('=');
    for (let i = 0; i < parts.length - 1; i += 1) {
      const left = parts[i].replace(/^.*?:/, '').trim();
      const written = parts[i + 1].match(NUMBER);
      if (!left || !written || !ARITHMETIC.test(left) || !/\d\s*[-+*/^]\s*[\d(.a-z]|sqrt/i.test(normalize(left))) continue;
      if (/[a-df-z]/i.test(normalize(left).replace(/sqrt|ln|log|abs|pi/gi, ''))) continue;
      const exact = evaluate(left);
      const number = Number(written[1].replace(/,/g, ''));
      if (exact === null || !Number.isFinite(number)) continue;
      const decimals = (written[1].split('.')[1] || '').length;
      const tolerance = Math.max(0.5 * 10 ** -decimals * 1.0001, Math.abs(exact) * 1e-9);
      results.push({ line: index + 1, expression: left, written: written[1].trim(), exact: format(exact), ok: Math.abs(exact - number) <= tolerance });
    }
  });
  return results.slice(0, 20);
}
