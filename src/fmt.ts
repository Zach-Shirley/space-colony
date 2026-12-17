// Number formatting for big idle numbers: 950, 9.5K, 12.3M ... then 1.2e45.
const SUF = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];

export function fmt(n: number, dp = 1): string {
  if (!isFinite(n)) return '∞';
  const neg = n < 0; n = Math.abs(n);
  let out: string;
  if (n < 10) out = n.toFixed(n < 1 && n > 0 ? 2 : dp).replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
  else if (n < 1000) out = String(Math.floor(n));
  else {
    const e = Math.floor(Math.log10(n) / 3);
    if (e < SUF.length) {
      const v = n / 1000 ** e;
      out = (v < 100 ? v.toFixed(v < 10 ? 2 : 1) : Math.floor(v).toString()) + SUF[e];
    } else out = n.toExponential(2).replace('e+', 'e');
  }
  return (neg ? '−' : '') + out;
}

export function rate(n: number) {
  if (Math.abs(n) < 0.005) return '±0/s';
  return (n > 0 ? '+' : '') + fmt(n) + '/s';
}

export function dur(sec: number) {
  sec = Math.round(sec);
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h) return `${h}h ${m}m`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
}
