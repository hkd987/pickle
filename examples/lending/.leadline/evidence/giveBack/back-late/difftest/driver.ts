// Native driver for the native-run check: the unchanged giveBack from lending's
// .pickle/build/app/src/logic/give-back.ts, run by Node on every case of cases.txt. For the case
// `status days kept` (status 0 out, 1 returned) it prints `[status days kept] => refused` when the
// call refuses as already returned, `=> s fee` when it gives the loan back (s the new status's tag,
// fee the late fee in cents), or `=> FAULT` if the call throws, refuses for another reason, or returns
// a status that is not a tag or a fee that is not a safe integer. The project's root comes from
// LEADLINE_REPO (set by run.sh).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

type Status = 'out' | 'returned';
type GiveBack = (input: {
  loan: { member: number; tool: number; days: number; status: Status; lateFee: number };
  daysKept: number;
}) => { status: unknown; lateFee: unknown } | { refused: unknown };

const root = process.env['LEADLINE_REPO'] ?? process.cwd();
const { giveBack } = (await import(resolve(root, '.pickle/build/app/src/logic/give-back.ts'))) as {
  giveBack: GiveBack;
};
const STATUSES: readonly Status[] = ['out', 'returned'];
const text = readFileSync(process.argv[2] ?? 'cases.txt', 'utf8');
for (const line of text.split('\n').filter((l) => l.length > 0 && !l.startsWith('#'))) {
  const [tag, days, kept] = line.split(' ').map(Number);
  const status = STATUSES[tag ?? -1];
  let res: string;
  try {
    if (days === undefined || kept === undefined || status === undefined) {
      throw new Error(`bad case: ${line}`);
    }
    const out = giveBack({ loan: { member: 1, tool: 1, days, status, lateFee: 0 }, daysKept: kept });
    if ('refused' in out) {
      res = out.refused === 'alreadyReturned' ? 'refused' : 'FAULT';
    } else {
      const s = STATUSES.findIndex((x) => x === out.status);
      res = s >= 0 && typeof out.lateFee === 'number' && Number.isSafeInteger(out.lateFee) ? `${s} ${out.lateFee}` : 'FAULT';
    }
  } catch {
    res = 'FAULT';
  }
  console.log(`[${line}] => ${res}`);
}
