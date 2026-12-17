import type { Json } from './json.ts';
import type { Result } from './result.ts';
import { err, ok } from './result.ts';

const FENCE = /```([A-Za-z]*)[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```/gu;

/**
 * The contents of the model's fenced code block in one of `languages`. Exactly one such block must
 * be present, so a reply never silently mixes two candidates.
 */
export function codeBlock(reply: string, languages: readonly string[]): Result<string, string> {
  const blocks = [...reply.matchAll(FENCE)].filter((m) => languages.includes((m[1] ?? '').toLowerCase()));
  const [first] = blocks;
  if (first === undefined) {
    return err(`The reply has no \`\`\`${languages[0] ?? ''} code block.`);
  }
  if (blocks.length > 1) {
    return err(`The reply has ${blocks.length} \`\`\`${languages[0] ?? ''} code blocks; send exactly one.`);
  }
  return ok(first[2] ?? '');
}

/** Parses JSON text into a JSON value, as a result rather than an exception. */
export type JsonParse = (text: string) => Result<Json, string>;

/** The JSON object in the model's ```json block. */
export function jsonBlock(reply: string, parse: JsonParse): Result<Json, string> {
  const block = codeBlock(reply, ['json']);
  if (!block.ok) {
    return block;
  }
  const parsed = parse(block.value);
  return parsed.ok ? parsed : err(`The json block does not parse: ${parsed.error}`);
}

/**
 * The function body from a ```ts block. A reply that repeats the whole function is accepted: the
 * signature line and the closing brace are taken off, so only the body reaches the template.
 */
export function bodyBlock(reply: string, functionName: string): Result<string, string> {
  const block = codeBlock(reply, ['ts', 'typescript']);
  if (!block.ok) {
    return block;
  }
  const text = block.value.trim();
  const header = new RegExp(`^(?:export\\s+)?function\\s+${functionName}\\s*\\([\\s\\S]*?\\)\\s*:\\s*[^{=;]+?\\s*\\{`, 'u');
  const match = header.exec(text);
  if (match === null) {
    return text.length === 0 ? err('The ts block is empty.') : ok(text);
  }
  const rest = text.slice(match[0].length).trimEnd();
  if (!rest.endsWith('}')) {
    return err('The function in the ts block has no closing brace.');
  }
  return ok(rest.slice(0, -1).trim());
}

/** A whole TypeScript module from a ```ts block (step definitions). */
export function moduleBlock(reply: string): Result<string, string> {
  const block = codeBlock(reply, ['ts', 'typescript']);
  if (!block.ok) {
    return block;
  }
  return block.value.trim().length === 0 ? err('The ts block is empty.') : ok(`${block.value.trim()}\n`);
}
