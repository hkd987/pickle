// The checks every Claude Code skill in this repository must pass, whoever it is for: vinegar's
// skills for pickle's users (tools/check-vinegar.ts) and the skills for working on pickle itself
// (tools/check-skills.ts).
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

/** The listing truncates a skill's description beyond this many characters; the docs advise a body under 500 lines. */
export const DESCRIPTION_LIMIT = 1536;
export const BODY_LIMIT = 500;

/** The frontmatter fields of a SKILL.md, as written, and how many lines its body has. */
export function frontmatter(source: string): { readonly fields: ReadonlyMap<string, string>; readonly bodyLines: number } | undefined {
  const lines = source.split('\n');
  const end = lines.indexOf('---', 1);
  if (lines[0] !== '---' || end < 0) return undefined;
  const fields = new Map(lines.slice(1, end).flatMap((line) => {
    const at = line.indexOf(':');
    return at > 0 ? [[line.slice(0, at).trim(), line.slice(at + 1).trim()] as const] : [];
  }));
  return { fields, bodyLines: lines.length - end - 1 };
}

/**
 * Checks each folder of `skillsDir`: it has a SKILL.md whose name is the folder's, with a description
 * the listing shows whole and a body under the limit. Gives the SKILL.md paths it found.
 */
export async function checkSkillFolders(skillsDir: string, fail: (where: string, message: string) => void): Promise<string[]> {
  const dirs = (await readdir(skillsDir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name).sort();
  if (dirs.length === 0) fail(skillsDir, 'has no skills');
  const found: string[] = [];
  for (const dir of dirs) {
    const path = join(skillsDir, dir, 'SKILL.md');
    if (!existsSync(path)) {
      fail(path, 'is missing');
      continue;
    }
    found.push(path);
    const front = frontmatter(await readFile(path, 'utf8'));
    if (front === undefined) {
      fail(path, 'must open with frontmatter between --- lines');
      continue;
    }
    if (front.fields.get('name') !== dir) fail(path, `name must be "${dir}", its folder's name`);
    const description = `${front.fields.get('description') ?? ''}${front.fields.get('when_to_use') ?? ''}`;
    if (description.trim() === '') fail(path, 'needs a description');
    if (description.length > DESCRIPTION_LIMIT) fail(path, `description is ${String(description.length)} characters; the listing shows ${String(DESCRIPTION_LIMIT)}`);
    if (front.bodyLines > BODY_LIMIT) fail(path, `body is ${String(front.bodyLines)} lines; keep it under ${String(BODY_LIMIT)}`);
  }
  return found;
}
