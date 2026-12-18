/** Lanczos approximation (g = 7, n = 9), accurate to about 15 significant digits for x > 0. */
const lanczos = [
  0.99999999999980993, 676.5203681218851, -1259.1392167224028, 771.32342877765313,
  -176.61502916214059, 12.507343278686905, -0.13857109526572012, 9.9843695780195716e-6,
  1.5056327351493116e-7,
];
function logGamma(x: number): number {
  if (x < 0.5) return Math.log(Math.PI / Math.sin(Math.PI * x)) - logGamma(1 - x);
  const z = x - 1;
  let sum = lanczos[0]!;
  for (let i = 1; i < lanczos.length; i++) sum += lanczos[i]! / (z + i);
  const t = z + 7.5;
  return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(t) - t + Math.log(sum);
}

/** Continued fraction of the incomplete beta function, by the modified Lentz method. */
function betaFraction(x: number, a: number, b: number): number {
  const tiny = 1e-300;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  d = 1 / (Math.abs(d) < tiny ? tiny : d);
  let result = d;
  for (let m = 1; m <= 300; m++) {
    for (const numerator of [
      (m * (b - m) * x) / ((a + 2 * m - 1) * (a + 2 * m)),
      (-(a + m) * (a + b + m) * x) / ((a + 2 * m) * (a + 2 * m + 1)),
    ]) {
      d = 1 + numerator * d;
      d = 1 / (Math.abs(d) < tiny ? tiny : d);
      c = 1 + numerator / c;
      if (Math.abs(c) < tiny) c = tiny;
      result *= d * c;
    }
    if (Math.abs(d * c - 1) < 1e-15) break;
  }
  return result;
}

/** Regularized incomplete beta function I_x(a, b). */
function incompleteBeta(x: number, a: number, b: number): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const front = Math.exp(
    logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x),
  );
  // The fraction converges quickly on this side of the mean; use the symmetry on the other.
  return x < (a + 1) / (a + b + 2)
    ? (front * betaFraction(x, a, b)) / a
    : 1 - (front * betaFraction(1 - x, b, a)) / b;
}

/** Probability that Student's t with `df` degrees of freedom exceeds `t` (t ≥ 0). */
function upperTail(t: number, df: number): number {
  return 0.5 * incompleteBeta(df / (df + t * t), df / 2, 0.5);
}

/** The t such that P(T > t) = `tail`, by bisection: `df` need not be a whole number. */
function studentQuantile(tail: number, df: number): number {
  let low = 0;
  let high = 1;
  while (upperTail(high, df) > tail) high *= 2;
  for (let i = 0; i < 200 && high - low > 1e-12 * high; i++) {
    const middle = (low + high) / 2;
    if (upperTail(middle, df) > tail) low = middle;
    else high = middle;
  }
  return (low + high) / 2;
}

/**
 * Mean of the deviations from the first value, plus that value: a constant sample, such as
 * thirty nights at 80.1%, then averages exactly to itself, which a plain sum does not.
 */
export function stableMean(values: number[]): number | null {
  if (!values.length) return null;
  const origin = values[0]!;
  return origin + values.reduce((sum, value) => sum + (value - origin), 0) / values.length;
}

function meanAndVariance(values: number[]) {
  const mean = stableMean(values)!;
  const variance =
    values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  return { mean, variance };
}

export interface Interval {
  low: number;
  high: number;
}

/**
 * Welch's confidence interval of mean(`group`) − mean(`others`), which does not assume equal
 * variances. Null when either side has fewer than two values, since its spread is then unknown.
 */
export function welchInterval(group: number[], others: number[], level = 0.95): Interval | null {
  if (group.length < 2 || others.length < 2) return null;
  const a = meanAndVariance(group);
  const b = meanAndVariance(others);
  const da = a.variance / group.length;
  const db = b.variance / others.length;
  const delta = a.mean - b.mean;
  const error = Math.sqrt(da + db);
  // Without any spread on either side, the difference is exact.
  if (error === 0) return { low: delta, high: delta };
  const df = (da + db) ** 2 / (da ** 2 / (group.length - 1) + db ** 2 / (others.length - 1));
  const margin = studentQuantile((1 - level) / 2, df) * error;
  return { low: delta - margin, high: delta + margin };
}

/** An effect is clear only when its interval leaves out zero. */
export function effectDirection(interval: Interval | null): 'higher' | 'lower' | 'unclear' {
  if (!interval) return 'unclear';
  return interval.low > 0 ? 'higher' : interval.high < 0 ? 'lower' : 'unclear';
}
