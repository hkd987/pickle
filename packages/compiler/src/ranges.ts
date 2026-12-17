import type { Problem, RuleTree, Shape, SpecRule } from '@pickle/core';
import { callablesNamed, describeAssumption, treeAsChecked } from '@pickle/core';

/**
 * Rules whose assumptions, as checked, leave no input: on some field the least value they allow is
 * above the greatest. A service would refuse every request, and no property check could draw an
 * input, so the build stops and names the rules, instead of sending the logic a failure it cannot
 * fix. For an operation, the assumptions are those of every rule about it; for a function, the rule's own.
 */
export function emptyRanges(shape: Shape, rules: readonly SpecRule[], trees: ReadonlyMap<string, RuleTree>): Problem[] {
  const all = [...trees.values()];
  const found = new Map<string, Problem>();
  for (const rule of rules) {
    const tree = trees.get(rule.id);
    const [callable] = tree === undefined ? [] : callablesNamed(shape, tree.operation);
    if (tree === undefined || callable === undefined) {
      continue;
    }
    const checked = treeAsChecked(tree, all, shape);
    for (const on of new Set(checked.assumes.map((a) => a.on))) {
      const limits = checked.assumes.filter((a) => a.on === on);
      const mins = limits.flatMap((a) => (a.min === undefined ? [] : [a.min]));
      const maxes = limits.flatMap((a) => (a.max === undefined ? [] : [a.max]));
      const min = Math.max(...mins);
      const max = Math.min(...maxes);
      const key = callable.kind === 'operation' ? `${callable.name} ${on}` : `${rule.id} ${on}`;
      if (mins.length === 0 || maxes.length === 0 || min <= max || found.has(key)) {
        continue;
      }
      const ids = callable.kind === 'operation' ? rules.filter((r) => trees.get(r.id)?.operation === callable.name && trees.get(r.id)?.assumes.some((a) => a.on === on)).map((r) => r.id) : [rule.id];
      const effect = callable.kind === 'operation' ? `so ${callable.name} would refuse every request` : 'so no check of the rule can draw an input';
      found.set(key, {
        severity: 'error',
        code: 'assumptions-leave-no-input',
        message: `${ids.length === 1 ? 'Rule' : 'Rules'} ${ids.join(', ')} ${ids.length === 1 ? 'assumes' : 'assume'} ${describeAssumption({ on, min, max }, shape, callable)}, which no input can be, ${effect}. Read back each rule's assumptions, and fix its Assumes: lines.`,
        location: rule.location,
      });
    }
  }
  return [...found.values()];
}
