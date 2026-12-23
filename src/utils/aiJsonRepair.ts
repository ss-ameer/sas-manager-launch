/**
 * Resilient JSON parser & truncation repair utility for Gemini structured outputs.
 *
 * Handles:
 *  1. Valid JSON (fast path, repaired = false)
 *  2. Markdown code fences (```json ... ```) and leading/trailing commentary
 *  3. Unescaped literal newlines/tabs/control chars inside JSON string literals
 *  4. Trailing commas before `}` or `]`
 *  5. Truncated JSON responses (e.g. `Unterminated string in JSON` / `Unexpected end of JSON input`
 *     when output hits max_output_tokens), cleanly closing open strings/arrays/objects or
 *     trimming an incomplete trailing key/value so extracted line items are preserved.
 */

export interface ParsedGeminiJsonResult<T = Record<string, any>> {
  data: T;
  repaired: boolean;
}

/**
 * Escapes raw control characters (newlines, carriage returns, tabs, etc.) that appear
 * inside double-quoted JSON string literals without modifying already-escaped sequences.
 */
function escapeControlCharsInsideStrings(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        out += ch;
        inString = false;
        continue;
      }
      const code = ch.charCodeAt(0);
      if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\r') {
        out += '\\r';
      } else if (ch === '\t') {
        out += '\\t';
      } else if (code < 0x20) {
        out += ' ';
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') {
        inString = true;
      }
      out += ch;
    }
  }

  return out;
}

/**
 * Strips trailing commas before `}` or `]` outside of string literals.
 */
function stripTrailingCommasOutsideStrings(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      out += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }

    if (ch === ',') {
      // Look ahead past whitespace for closing `}` or `]`
      let j = i + 1;
      while (j < input.length && /\s/.test(input[j])) j++;
      if (j < input.length && (input[j] === '}' || input[j] === ']')) {
        continue;
      }
    }

    out += ch;
  }

  return out;
}

/**
 * Scans a candidate JSON prefix, closes any unclosed string literal, strips dangling
 * incomplete key/colon/value tails, and balances remaining open `{` / `[` delimiters.
 */
function closeTruncatedJsonFragment(fragment: string): string {
  let text = fragment.trimEnd();
  if (!text) return text;

  const stack: Array<'{' | '['> = [];
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch);
    } else if (ch === '}' && stack[stack.length - 1] === '{') {
      stack.pop();
    } else if (ch === ']' && stack[stack.length - 1] === '[') {
      stack.pop();
    }
  }

  if (inString) {
    // Drop a dangling escape backslash at EOF so we don't escape the closing quote
    if (escaped) {
      text = text.slice(0, -1);
    }
    text += '"';
  }

  text = text.trimEnd();

  // Remove dangling comma, colon, or incomplete property key at the end of an object/array
  for (let pass = 0; pass < 4; pass++) {
    const before = text;
    // Strip trailing comma
    text = text.replace(/,\s*$/, '');
    // Strip trailing `"key":` with no value
    text = text.replace(/,?\s*"(?:\\.|[^"\\])*"\s*:\s*$/, '');
    // Strip trailing incomplete primitive value after colon (e.g. `"qty": 12.` or `"flag": tru` or `"price": -`)
    text = text.replace(
      /,?\s*"(?:\\.|[^"\\])*"\s*:\s*(?:-|t|tr|tru|f|fa|fal|fals|n|nu|nul|\d+\.|\d+[eE][+-]?)$/,
      ''
    );
    // If inside an object (top of stack is `{`), strip a dangling bare key `"partial_key"` with no colon
    if (stack[stack.length - 1] === '{') {
      text = text.replace(/([{,]\s*)"(?:\\.|[^"\\])*"\s*$/, '$1');
      text = text.replace(/,\s*$/, '');
    }
    if (text === before) break;
  }

  // Recompute remaining unclosed brackets/braces after trimming
  const remaining: Array<'{' | '['> = [];
  let inStr2 = false;
  let esc2 = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr2) {
      if (esc2) esc2 = false;
      else if (ch === '\\') esc2 = true;
      else if (ch === '"') inStr2 = false;
      continue;
    }
    if (ch === '"') inStr2 = true;
    else if (ch === '{' || ch === '[') remaining.push(ch);
    else if (ch === '}' && remaining[remaining.length - 1] === '{') remaining.pop();
    else if (ch === ']' && remaining[remaining.length - 1] === '[') remaining.pop();
  }

  let closed = stripTrailingCommasOutsideStrings(text);
  for (let i = remaining.length - 1; i >= 0; i--) {
    closed += remaining[i] === '{' ? '}' : ']';
  }
  return stripTrailingCommasOutsideStrings(closed);
}

/**
 * Extracts the JSON body starting from the first `{` or `[` after stripping markdown fences.
 */
function stripFencesAndExtractBody(rawText: string): string {
  const trimmed = rawText.trim();
  const unfenced = trimmed
    .replace(/^```(?:json)?\s*\n?/i, '')
    .replace(/\n?\s*```\s*$/i, '')
    .trim();

  const firstObj = unfenced.indexOf('{');
  const firstArr = unfenced.indexOf('[');
  let start = -1;
  if (firstObj !== -1 && firstArr !== -1) {
    start = Math.min(firstObj, firstArr);
  } else {
    start = Math.max(firstObj, firstArr);
  }

  if (start === -1) {
    return unfenced;
  }

  return unfenced.slice(start);
}

export function parseAndRepairGeminiJson<T = Record<string, any>>(
  rawText: string
): ParsedGeminiJsonResult<T> {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) {
    throw new SyntaxError('Empty JSON response from Gemini');
  }

  // Fast path: already valid JSON
  try {
    const parsed = JSON.parse(trimmed);
    if (parsed !== null && typeof parsed === 'object') {
      return { data: parsed as T, repaired: false };
    }
  } catch {
    // Fall through to cleanup & repair stages
  }

  const extracted = stripFencesAndExtractBody(trimmed);

  // Stage 1: Clean fences + escape unescaped control characters + strip trailing commas
  const sanitized = stripTrailingCommasOutsideStrings(
    escapeControlCharsInsideStrings(extracted)
  );
  try {
    const parsed = JSON.parse(sanitized);
    if (parsed !== null && typeof parsed === 'object') {
      return { data: parsed as T, repaired: true };
    }
  } catch {
    // Fall through to truncation repair
  }

  // Stage 2: Close truncated strings/objects/arrays directly
  const directRepaired = closeTruncatedJsonFragment(sanitized);
  try {
    const parsed = JSON.parse(directRepaired);
    if (parsed !== null && typeof parsed === 'object') {
      return { data: parsed as T, repaired: true };
    }
  } catch {
    // Fall through to progressive backtracking
  }

  // Stage 3: Backtrack to earlier safe structural boundaries (`,` / `}` / `]`) outside strings
  const candidateCutPoints: number[] = [];
  let inString = false;
  let escaped = false;
  for (let i = 0; i < sanitized.length; i++) {
    const ch = sanitized[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
    } else if (ch === ',' || ch === '}' || ch === ']') {
      candidateCutPoints.push(ch === ',' ? i : i + 1);
    }
  }

  const maxBacktracks = 40;
  for (
    let idx = candidateCutPoints.length - 1, tries = 0;
    idx >= 0 && tries < maxBacktracks;
    idx--, tries++
  ) {
    const cut = candidateCutPoints[idx];
    if (cut < 2) break;
    const candidate = closeTruncatedJsonFragment(sanitized.slice(0, cut));
    try {
      const parsed = JSON.parse(candidate);
      if (parsed !== null && typeof parsed === 'object') {
        return { data: parsed as T, repaired: true };
      }
    } catch {
      // Keep backtracking
    }
  }

  // Final throw with original SyntaxError detail
  JSON.parse(sanitized);
  throw new SyntaxError('Unable to parse Gemini JSON response');
}
