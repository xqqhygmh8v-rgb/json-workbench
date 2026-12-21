// Pure JSON helpers for JSON Workbench.
//
// This module deliberately has no dependency on the "scripting" runtime, so the
// exact same file can be exercised from Node (type stripping) during development.
// It is bundled into the script, so keep it free of I/O and of DOM/browser APIs.

export type JsonErrorCode =
  | "BOM"
  | "TOO_DEEP"
  | "UNEXPECTED_END"
  | "UNEXPECTED_CHAR"
  | "UNEXPECTED_TOKEN"
  | "INVALID_LITERAL"
  | "INVALID_STRING"
  | "INVALID_CONTROL_CHAR"
  | "INVALID_ESCAPE"
  | "INVALID_UNICODE"
  | "INVALID_NUMBER"
  | "EXPECTED_COLON"
  | "EXPECTED_COMMA_OR_END"
  | "TRAILING_COMMA"
  | "TRAILING_CONTENT"
  | "UNESCAPE_FAILED"

export type JsonStats = {
  objects: number
  arrays: number
  strings: number
  numbers: number
  booleans: number
  nulls: number
  keys: number
  maxDepth: number
}

export type JsonScanError = {
  code: JsonErrorCode
  /** UTF-16 code unit offset into the scanned text. */
  index: number
  /** 1-based line number. */
  line: number
  /** 1-based column number. */
  column: number
  /** Raw detail (offending character, token or escape) for message templates. */
  detail: string
}

export type JsonScanResult =
  | { ok: true; stats: JsonStats; duplicates: string[] }
  | { ok: false; error: JsonScanError }

export type Excerpt = { text: string; caret: string }

/** Maximum nesting depth accepted by the scanner (protects the call stack). */
export const MAX_DEPTH = 512

class ScanException extends Error {
  code: JsonErrorCode
  index: number
  detail: string

  constructor(code: JsonErrorCode, index: number, detail: string) {
    super(code)
    this.name = "ScanException"
    this.code = code
    this.index = index
    this.detail = detail
  }
}

function isDigit(code: number): boolean {
  return code >= 0x30 && code <= 0x39
}

function controlCode(code: number): string {
  return "U+" + code.toString(16).toUpperCase().padStart(4, "0")
}

/** A single character shown inside an error message. */
function charDetail(text: string, index: number): string {
  const ch = text[index]
  if (ch === undefined) return ""
  const code = text.charCodeAt(index)
  if (code < 0x20 || code === 0x7f) return controlCode(code)
  return ch
}

/** Up to maxLength characters starting at index, with control characters escaped. */
function snippet(text: string, index: number, maxLength: number): string {
  const raw = text.slice(index, index + maxLength + 1)
  let out = ""
  for (let k = 0; k < raw.length && k < maxLength; k++) {
    const code = raw.charCodeAt(k)
    if (code === 10) out += "\\n"
    else if (code === 13) out += "\\r"
    else if (code === 9) out += "\\t"
    else if (code < 0x20 || code === 0x7f) out += controlCode(code)
    else out += raw[k]
  }
  if (raw.length > maxLength) out += "…"
  return out
}

/** 1-based line and column for a UTF-16 offset. Handles \n, \r\n and lone \r. */
export function lineColumnAt(text: string, index: number): { line: number; column: number } {
  const limit = Math.max(0, Math.min(index, text.length))
  let line = 1
  let column = 1
  let i = 0
  while (i < limit) {
    const code = text.charCodeAt(i)
    if (code === 13) {
      if (i + 1 < limit && text.charCodeAt(i + 1) === 10) i++
      line++
      column = 1
    } else if (code === 10) {
      line++
      column = 1
    } else {
      column++
    }
    i++
  }
  return { line, column }
}

function makeError(text: string, code: JsonErrorCode, index: number, detail: string): JsonScanError {
  const position = lineColumnAt(text, index)
  return { code, index, line: position.line, column: position.column, detail }
}

/**
 * Strict JSON syntax scanner (RFC 8259) that reports the first error with an
 * exact offset plus a few statistics gathered during the same pass.
 *
 * Unlike JSON.parse it never throws on bad input and does not depend on the
 * engine's error message format, so line/column details stay identical across
 * JavaScriptCore and Node. Duplicate object keys are accepted (as JSON.parse
 * does) and reported separately.
 */
export function scanJson(text: string): JsonScanResult {
  const length = text.length
  if (length > 0 && text.charCodeAt(0) === 0xfeff) {
    return { ok: false, error: makeError(text, "BOM", 0, "") }
  }

  let i = 0
  const stats: JsonStats = {
    objects: 0,
    arrays: 0,
    strings: 0,
    numbers: 0,
    booleans: 0,
    nulls: 0,
    keys: 0,
    maxDepth: 0,
  }
  const duplicates: string[] = []
  const duplicateSet = new Set<string>()

  function fail(code: JsonErrorCode, index: number, detail: string = ""): never {
    throw new ScanException(code, index, detail)
  }

  function skipWhitespace(): void {
    while (i < length) {
      const c = text.charCodeAt(i)
      if (c === 0x20 || c === 0x09 || c === 0x0a || c === 0x0d) i++
      else break
    }
  }

  /** Parses a string starting at the opening quote and returns its decoded value. */
  function parseString(): string {
    let out = ""
    i++ // opening quote
    while (true) {
      if (i >= length) fail("INVALID_STRING", i, "")
      const c = text.charCodeAt(i)
      if (c === 0x22) {
        i++
        return out
      }
      if (c === 0x5c) {
        i++
        if (i >= length) fail("INVALID_ESCAPE", i, "")
        const esc = text[i]
        if (esc === '"') { out += '"'; i++ }
        else if (esc === "\\") { out += "\\"; i++ }
        else if (esc === "/") { out += "/"; i++ }
        else if (esc === "b") { out += "\b"; i++ }
        else if (esc === "f") { out += "\f"; i++ }
        else if (esc === "n") { out += "\n"; i++ }
        else if (esc === "r") { out += "\r"; i++ }
        else if (esc === "t") { out += "\t"; i++ }
        else if (esc === "u") {
          const hex = text.slice(i + 1, i + 5)
          if (hex.length < 4 || !/^[0-9a-fA-F]{4}$/.test(hex)) {
            fail("INVALID_UNICODE", i, hex.replace(/[^0-9a-fA-F]/g, ""))
          }
          out += String.fromCharCode(parseInt(hex, 16))
          i += 5
        } else {
          fail("INVALID_ESCAPE", i, esc)
        }
        continue
      }
      if (c < 0x20) fail("INVALID_CONTROL_CHAR", i, controlCode(c))
      out += text[i]
      i++
    }
  }

  function parseNumber(): void {
    const start = i
    if (text[i] === "-") i++
    if (i >= length) fail("INVALID_NUMBER", i, text.slice(start, i))
    const first = text.charCodeAt(i)
    if (first === 0x30) {
      i++
      if (i < length && isDigit(text.charCodeAt(i))) fail("INVALID_NUMBER", i, text.slice(start, i + 1))
    } else if (first >= 0x31 && first <= 0x39) {
      i++
      while (i < length && isDigit(text.charCodeAt(i))) i++
    } else {
      fail("INVALID_NUMBER", i, text.slice(start, i + 1))
    }
    if (i < length && text[i] === ".") {
      i++
      if (i >= length || !isDigit(text.charCodeAt(i))) fail("INVALID_NUMBER", i, text.slice(start, i))
      while (i < length && isDigit(text.charCodeAt(i))) i++
    }
    if (i < length && (text[i] === "e" || text[i] === "E")) {
      i++
      if (i < length && (text[i] === "+" || text[i] === "-")) i++
      if (i >= length || !isDigit(text.charCodeAt(i))) fail("INVALID_NUMBER", i, text.slice(start, i))
      while (i < length && isDigit(text.charCodeAt(i))) i++
    }
    stats.numbers++
  }

  function parseLiteral(word: string, isBoolean: boolean): void {
    if (text.startsWith(word, i)) {
      i += word.length
      if (isBoolean) stats.booleans++
      else stats.nulls++
      return
    }
    let matched = 0
    while (matched < word.length && i + matched < length && text[i + matched] === word[matched]) matched++
    // Point at the first mismatching character (or the end of input).
    fail("INVALID_LITERAL", i + matched, snippet(text, i, 12))
  }

  function parseValue(depth: number): void {
    skipWhitespace()
    if (i >= length) fail("UNEXPECTED_END", i, "")
    const ch = text[i]
    if (ch === "{") { parseObject(depth); return }
    if (ch === "[") { parseArray(depth); return }
    if (ch === '"') { parseString(); stats.strings++; return }
    if (ch === "-" || isDigit(text.charCodeAt(i))) { parseNumber(); return }
    if (ch === "t") { parseLiteral("true", true); return }
    if (ch === "f") { parseLiteral("false", true); return }
    if (ch === "n") { parseLiteral("null", false); return }
    if (/[A-Za-z_$]/.test(ch)) fail("INVALID_LITERAL", i, snippet(text, i, 12))
    fail("UNEXPECTED_CHAR", i, charDetail(text, i))
  }

  function parseObject(depth: number): void {
    const current = depth + 1
    if (current > MAX_DEPTH) fail("TOO_DEEP", i, String(MAX_DEPTH))
    if (current > stats.maxDepth) stats.maxDepth = current
    stats.objects++
    i++ // {
    skipWhitespace()
    if (i < length && text[i] === "}") {
      i++
      return
    }
    const seen = new Set<string>()
    while (true) {
      skipWhitespace()
      if (i >= length) fail("UNEXPECTED_END", i, "")
      if (text[i] === "}") fail("TRAILING_COMMA", i, "}")
      if (text[i] !== '"') fail("UNEXPECTED_TOKEN", i, snippet(text, i, 12))
      const key = parseString()
      stats.keys++
      if (seen.has(key)) {
        if (!duplicateSet.has(key)) {
          duplicateSet.add(key)
          duplicates.push(key)
        }
      } else {
        seen.add(key)
      }
      skipWhitespace()
      if (i >= length) fail("UNEXPECTED_END", i, "")
      if (text[i] !== ":") fail("EXPECTED_COLON", i, snippet(text, i, 12))
      i++
      parseValue(current)
      skipWhitespace()
      if (i >= length) fail("UNEXPECTED_END", i, "")
      const c = text[i]
      if (c === ",") {
        i++
        continue
      }
      if (c === "}") {
        i++
        return
      }
      fail("EXPECTED_COMMA_OR_END", i, snippet(text, i, 12))
    }
  }

  function parseArray(depth: number): void {
    const current = depth + 1
    if (current > MAX_DEPTH) fail("TOO_DEEP", i, String(MAX_DEPTH))
    if (current > stats.maxDepth) stats.maxDepth = current
    stats.arrays++
    i++ // [
    skipWhitespace()
    if (i < length && text[i] === "]") {
      i++
      return
    }
    while (true) {
      skipWhitespace()
      if (i >= length) fail("UNEXPECTED_END", i, "")
      if (text[i] === "]") fail("TRAILING_COMMA", i, "]")
      parseValue(current)
      skipWhitespace()
      if (i >= length) fail("UNEXPECTED_END", i, "")
      const c = text[i]
      if (c === ",") {
        i++
        continue
      }
      if (c === "]") {
        i++
        return
      }
      fail("EXPECTED_COMMA_OR_END", i, snippet(text, i, 12))
    }
  }

  try {
    skipWhitespace()
    if (i >= length) fail("UNEXPECTED_END", 0, "")
    parseValue(0)
    skipWhitespace()
    if (i < length) fail("TRAILING_CONTENT", i, snippet(text, i, 12))
    if (stats.maxDepth < 1) stats.maxDepth = 1
    return { ok: true, stats, duplicates }
  } catch (error) {
    if (error instanceof ScanException) {
      return { ok: false, error: makeError(text, error.code, error.index, error.detail) }
    }
    throw error
  }
}

/** UTF-8 byte length of a JS string (surrogate pairs count as 4 bytes). */
export function utf8Length(text: string): number {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      const next = text.charCodeAt(i + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        bytes += 4
        i++
      } else {
        bytes += 3
      }
    } else {
      bytes += 3
    }
  }
  return bytes
}

/**
 * One-line excerpt of the error line plus a caret line that points at the
 * column. Tabs are rendered as single spaces so the caret stays aligned when
 * both lines are shown in one monospaced Text.
 */
export function buildExcerpt(text: string, index: number, width: number = 72): Excerpt {
  const safe = Math.max(0, Math.min(index, text.length))
  let start = safe
  while (start > 0) {
    const c = text.charCodeAt(start - 1)
    if (c === 10 || c === 13) break
    start--
  }
  let end = safe
  while (end < text.length) {
    const c = text.charCodeAt(end)
    if (c === 10 || c === 13) break
    end++
  }
  const line = text.slice(start, end).replace(/\t/g, " ")
  const caretAt = safe - start
  let clipped = line
  let clippedCaret = caretAt
  if (line.length > width) {
    const from = Math.max(0, Math.min(caretAt - Math.floor(width / 2), line.length - width))
    clipped = line.slice(from, from + width)
    clippedCaret = caretAt - from
  }
  return { text: clipped, caret: " ".repeat(Math.max(0, clippedCaret)) + "^" }
}

/** Pretty-print a parsed value. indent is the number of spaces per level. */
export function formatJson(value: unknown, indent: number): string {
  return JSON.stringify(value, null, indent)
}

/** Compact single-line serialization of a parsed value. */
export function minifyJson(value: unknown): string {
  return JSON.stringify(value)
}

function compareKeys(a: string, b: string): number {
  if (a < b) return -1
  if (a > b) return 1
  return 0
}

/**
 * Returns a copy of the value with every object's keys sorted in plain code
 * unit order (A → Z, uppercase first). Arrays keep their order.
 *
 * Objects are created with a null prototype so that a "__proto__" key stays an
 * ordinary own property instead of touching the prototype chain.
 */
export function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(item => sortKeysDeep(item))
  if (value !== null && typeof value === "object") {
    const record = value as Record<string, unknown>
    const sorted = Object.create(null) as Record<string, unknown>
    for (const key of Object.keys(record).sort(compareKeys)) {
      sorted[key] = sortKeysDeep(record[key])
    }
    return sorted
  }
  return value
}

/** Wrap text as a JSON string literal (with surrounding double quotes). */
export function escapeJsonString(text: string): string {
  return JSON.stringify(text)
}

export type UnescapeResult = { ok: true; value: string } | { ok: false }

/**
 * Accepts either a complete JSON string literal (including its quotes) or the
 * escaped body of one (e.g. {\"a\":1}) and returns the decoded text.
 */
export function unescapeJsonString(text: string): UnescapeResult {
  const trimmed = text.trim()
  if (!trimmed) return { ok: false }
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      const parsed: unknown = JSON.parse(trimmed)
      if (typeof parsed === "string") return { ok: true, value: parsed }
    } catch {
      // fall through to the body form
    }
  }
  try {
    const parsed: unknown = JSON.parse('"' + trimmed + '"')
    if (typeof parsed === "string") return { ok: true, value: parsed }
  } catch {
    // not a string literal
  }
  return { ok: false }
}
