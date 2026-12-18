// Native driver for the native-run check: the unchanged applyCoupon from the pilot's
// .pickle/build/app/src/logic/apply-coupon.ts, run by Node on every case of cases.txt. For the
// case `total status percent` (status 0 open, 1 paid, 2 cancelled) it prints
// `[total status percent] => r`, r being the new total, or `=> FAULT` if the call throws or returns
// something other than a number. The project's root comes from LEADLINE_REPO (set by run.sh).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

type Status = 'open' | 'paid' | 'cancelled';
type ApplyCoupon = (input: { cart: { total: number; status: Status }; percent: number }) => { total: unknown };

const root = process.env['LEADLINE_REPO'] ?? process.cwd();
const { applyCoupon } = (await import(resolve(root, '.pickle/build/app/src/logic/apply-coupon.ts'))) as {
  applyCoupon: ApplyCoupon;
};
const STATUSES: readonly Status[] = ['open', 'paid', 'cancelled'];
const text = readFileSync(process.argv[2] ?? 'cases.txt', 'utf8');
for (const line of text.split('\n').filter((l) => l.length > 0 && !l.startsWith('#'))) {
  const [total, tag, percent] = line.split(' ').map(Number);
  const status = STATUSES[tag ?? -1];
  let res: string;
  try {
    if (total === undefined || percent === undefined || status === undefined) {
      throw new Error(`bad case: ${line}`);
    }
    const out = applyCoupon({ cart: { total, status }, percent }).total;
    res = typeof out === 'number' && Number.isSafeInteger(out) ? String(out) : 'FAULT';
  } catch {
    res = 'FAULT';
  }
  console.log(`[${line}] => ${res}`);
}
