import {
  Button,
  List,
  Navigation,
  NavigationStack,
  Script,
  Section,
  Text,
  TextField,
  VStack,
  useMemo,
  useState,
} from "scripting"
import {
  buildExcerpt,
  escapeJsonString,
  formatJson,
  minifyJson,
  scanJson,
  sortKeysDeep,
  unescapeJsonString,
  utf8Length,
} from "./jsonTools"
import type { JsonErrorCode } from "./jsonTools"

const zh = {
  title: "JSON 工作台",
  close: "关闭",
  inputSection: "输入",
  inputLabel: "JSON 文本",
  inputPlaceholder: "在这里粘贴或输入 JSON…",
  actPaste: "从剪贴板粘贴",
  actClear: "清空输入与结果",
  statusSection: "校验",
  emptyHint: "输入或粘贴 JSON 后会自动校验并统计。",
  validTitle: "JSON 有效",
  statsValues: "对象 {objects} · 数组 {arrays} · 字符串 {strings} · 数字 {numbers} · 布尔 {booleans} · null {nulls}",
  statsShape: "键 {keys} 个 · 最大深度 {depth} 层",
  statsSize: "{chars} 字符 · {bytes} 字节",
  duplicateWarn: "发现重复键：{keys}（同层后者覆盖前者）",
  invalidTitle: "无法解析",
  errorHead: "第 {line} 行，第 {column} 列：{message}",
  actionsSection: "整理",
  actFormat2: "格式化（2 空格缩进）",
  actFormat4: "格式化（4 空格缩进）",
  actMinify: "压缩为单行",
  actSort: "键名排序（A → Z）并格式化",
  actEscape: "转义为 JSON 字符串字面量",
  actUnescape: "反转义为普通文本",
  outputSection: "输出",
  outputHint: "点击上方任一整理操作，结果会显示在这里。",
  resultSize: "{chars} 字符 · {bytes} 字节 · {lines} 行",
  previewNote: "内容较长，仅预览前 20000 个字符；复制结果仍是完整内容。",
  actCopy: "复制结果",
  actUseAsInput: "把结果放回输入框",
  toastGenerated: "已生成结果",
  toastCopied: "已复制到剪贴板",
  toastCopyFailed: "复制失败",
  toastPasted: "已粘贴到输入框",
  toastClipboardEmpty: "剪贴板里没有文本",
  toastEmptyInput: "请先输入或粘贴 JSON",
  toastInvalid: "JSON 无法解析，请先修正错误",
  toastUnescapeFailed: "反转义失败：请检查字符串字面量",
  toastReplaced: "已把结果放回输入框",
  toastCleared: "已清空",
}

type TextKey = keyof typeof zh

const en: Record<TextKey, string> = {
  title: "JSON Workbench",
  close: "Close",
  inputSection: "Input",
  inputLabel: "JSON Text",
  inputPlaceholder: "Paste or type JSON here…",
  actPaste: "Paste from Clipboard",
  actClear: "Clear Input and Output",
  statusSection: "Check",
  emptyHint: "Type or paste JSON to validate and summarize it.",
  validTitle: "Valid JSON",
  statsValues: "objects {objects} · arrays {arrays} · strings {strings} · numbers {numbers} · booleans {booleans} · null {nulls}",
  statsShape: "keys {keys} · max depth {depth}",
  statsSize: "{chars} characters · {bytes} bytes",
  duplicateWarn: "Duplicate keys: {keys} (the last one wins)",
  invalidTitle: "Cannot parse",
  errorHead: "Line {line}, column {column}: {message}",
  actionsSection: "Transform",
  actFormat2: "Format (2-space indent)",
  actFormat4: "Format (4-space indent)",
  actMinify: "Minify to One Line",
  actSort: "Sort Keys (A → Z) and Format",
  actEscape: "Escape as JSON String Literal",
  actUnescape: "Unescape to Plain Text",
  outputSection: "Output",
  outputHint: "Run any transform above and the result shows up here.",
  resultSize: "{chars} characters · {bytes} bytes · {lines} lines",
  previewNote: "Large output: only the first 20,000 characters are previewed; copying still uses the full result.",
  actCopy: "Copy Result",
  actUseAsInput: "Use Result as Input",
  toastGenerated: "Result ready",
  toastCopied: "Copied to clipboard",
  toastCopyFailed: "Copy failed",
  toastPasted: "Pasted into the input",
  toastClipboardEmpty: "No text on the clipboard",
  toastEmptyInput: "Enter or paste JSON first",
  toastInvalid: "Cannot parse the JSON — fix the errors first",
  toastUnescapeFailed: "Unescape failed — check the string literal",
  toastReplaced: "Result moved to the input",
  toastCleared: "Cleared",
}

const zhErrors: Record<JsonErrorCode, string> = {
  BOM: "文本以 BOM（U+FEFF）开头，请先去掉这个不可见字符",
  TOO_DEEP: "嵌套层数超过 {detail} 层上限",
  UNEXPECTED_END: "JSON 内容不完整，意外结束",
  UNEXPECTED_CHAR: "意外的字符 “{detail}”",
  UNEXPECTED_TOKEN: "意外的内容 “{detail}”",
  INVALID_LITERAL: "无法识别的字面量 “{detail}”",
  INVALID_STRING: "字符串没有闭合（缺少结束的双引号）",
  INVALID_CONTROL_CHAR: "字符串中出现未转义的控制字符 {detail}",
  INVALID_ESCAPE: "无效的转义序列 \\{detail}",
  INVALID_UNICODE: "无效的 \\u{detail} 转义（需要 4 位十六进制）",
  INVALID_NUMBER: "无效的数字 “{detail}”",
  EXPECTED_COLON: "键名后面缺少冒号（遇到 “{detail}”）",
  EXPECTED_COMMA_OR_END: "缺少逗号或结束符（遇到 “{detail}”）",
  TRAILING_COMMA: "末尾多了一个逗号",
  TRAILING_CONTENT: "JSON 已经结束，后面还有多余内容 “{detail}”",
  UNESCAPE_FAILED: "不是合法的 JSON 字符串字面量",
}

const enErrors: Record<JsonErrorCode, string> = {
  BOM: "The text starts with a BOM (U+FEFF); remove the invisible character first",
  TOO_DEEP: "Nesting is deeper than the {detail}-level limit",
  UNEXPECTED_END: "Unexpected end of input — the JSON is incomplete",
  UNEXPECTED_CHAR: "Unexpected character “{detail}”",
  UNEXPECTED_TOKEN: "Unexpected token “{detail}”",
  INVALID_LITERAL: "Unknown literal “{detail}”",
  INVALID_STRING: "Unterminated string — the closing double quote is missing",
  INVALID_CONTROL_CHAR: "Unescaped control character {detail} inside a string",
  INVALID_ESCAPE: "Invalid escape sequence \\{detail}",
  INVALID_UNICODE: "Invalid \\u{detail} escape (4 hex digits expected)",
  INVALID_NUMBER: "Invalid number “{detail}”",
  EXPECTED_COLON: "Missing colon after the key (found “{detail}”)",
  EXPECTED_COMMA_OR_END: "Missing comma or closing bracket (found “{detail}”)",
  TRAILING_COMMA: "Trailing comma before the closing bracket",
  TRAILING_CONTENT: "Unexpected content “{detail}” after the end of the JSON value",
  UNESCAPE_FAILED: "Not a valid JSON string literal",
}

function fmt(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => {
    const value = params[key]
    return value === undefined ? "" : String(value)
  })
}

function localizeError(code: JsonErrorCode, detail: string, isZh: boolean): string {
  return fmt(isZh ? zhErrors[code] : enErrors[code], { detail })
}

/** Longer results are only previewed in the list; copy and reuse keep the full text. */
const PREVIEW_LIMIT = 20000

type Analysis =
  | { state: "empty"; source: "" }
  | {
      state: "valid"
      source: string
      stats: { objects: number; arrays: number; strings: number; numbers: number; booleans: number; nulls: number; keys: number; maxDepth: number }
      duplicates: string[]
    }
  | {
      state: "invalid"
      source: string
      error: { code: JsonErrorCode; index: number; line: number; column: number; detail: string }
    }

function analyze(input: string): Analysis {
  const source = input.trim()
  if (!source) return { state: "empty", source: "" }
  const result = scanJson(source)
  if (!result.ok) return { state: "invalid", source, error: result.error }
  return { state: "valid", source, stats: result.stats, duplicates: result.duplicates }
}

export default function App() {
  const dismiss = Navigation.useDismiss()
  const isZh = Device.systemLanguageCode.toLowerCase().startsWith("zh")
  const t = (key: TextKey) => (isZh ? zh[key] : en[key])

  const [input, setInput] = useState("")
  const [output, setOutput] = useState("")
  const [toastMessage, setToastMessage] = useState("")
  const [showToast, setShowToast] = useState(false)

  const analysis = useMemo(() => analyze(input), [input])
  const errorInfo = useMemo(() => {
    if (analysis.state !== "invalid") return null
    return { error: analysis.error, excerpt: buildExcerpt(analysis.source, analysis.error.index) }
  }, [analysis])
  const outputInfo = useMemo(() => {
    if (!output) return { chars: 0, bytes: 0, lines: 0 }
    return { chars: output.length, bytes: utf8Length(output), lines: output.split(/\r\n|\r|\n/).length }
  }, [output])
  const outputPreview = useMemo(
    () => (output.length > PREVIEW_LIMIT ? output.slice(0, PREVIEW_LIMIT) + "…" : output),
    [output],
  )
  const outputTruncated = output.length > PREVIEW_LIMIT

  const notify = (message: string) => {
    setToastMessage(message)
    setShowToast(true)
  }

  const parseCurrent = (): { ok: true; value: unknown } | { ok: false } => {
    const source = input.trim()
    if (!source) {
      notify(t("toastEmptyInput"))
      return { ok: false }
    }
    if (!scanJson(source).ok) {
      notify(t("toastInvalid"))
      return { ok: false }
    }
    try {
      return { ok: true, value: JSON.parse(source) }
    } catch {
      notify(t("toastInvalid"))
      return { ok: false }
    }
  }

  const applyFormat = (indent: number) => {
    const parsed = parseCurrent()
    if (!parsed.ok) return
    setOutput(formatJson(parsed.value, indent))
    notify(t("toastGenerated"))
  }

  const applyMinify = () => {
    const parsed = parseCurrent()
    if (!parsed.ok) return
    setOutput(minifyJson(parsed.value))
    notify(t("toastGenerated"))
  }

  const applySort = () => {
    const parsed = parseCurrent()
    if (!parsed.ok) return
    setOutput(formatJson(sortKeysDeep(parsed.value), 2))
    notify(t("toastGenerated"))
  }

  const applyEscape = () => {
    const source = input.trim()
    if (!source) {
      notify(t("toastEmptyInput"))
      return
    }
    setOutput(escapeJsonString(source))
    notify(t("toastGenerated"))
  }

  const applyUnescape = () => {
    const result = unescapeJsonString(input)
    if (!result.ok) {
      notify(t("toastUnescapeFailed"))
      return
    }
    setOutput(result.value)
    notify(t("toastGenerated"))
  }

  const pasteFromClipboard = async () => {
    try {
      const text = await Pasteboard.getString()
      if (text == null || text.length === 0) {
        notify(t("toastClipboardEmpty"))
        return
      }
      setInput(text)
      notify(t("toastPasted"))
    } catch {
      notify(t("toastClipboardEmpty"))
    }
  }

  const copyOutput = async () => {
    if (!output) return
    try {
      await Pasteboard.setString(output)
      notify(t("toastCopied"))
    } catch {
      notify(t("toastCopyFailed"))
    }
  }

  const useOutputAsInput = () => {
    if (!output) return
    setInput(output)
    notify(t("toastReplaced"))
  }

  const clearAll = () => {
    setInput("")
    setOutput("")
    notify(t("toastCleared"))
  }

  return (
    <NavigationStack>
      <List
        navigationTitle={t("title")}
        navigationBarTitleDisplayMode="large"
        toolbar={{ cancellationAction: <Button title={t("close")} action={dismiss} /> }}
        toast={{
          isPresented: showToast,
          onChanged: setShowToast,
          message: toastMessage,
          duration: 1.8,
          position: "bottom",
        }}
      >
        <Section header={<Text>{t("inputSection")}</Text>}>
          <TextField
            title={t("inputLabel")}
            value={input}
            onChanged={setInput}
            prompt={t("inputPlaceholder")}
            axis="vertical"
            lineLimit={{ min: 6, max: 12 }}
          />
          <Button title={t("actPaste")} action={pasteFromClipboard} />
          <Button title={t("actClear")} action={clearAll} />
        </Section>

        <Section header={<Text>{t("statusSection")}</Text>}>
          {analysis.state === "empty" ? (
            <Text foregroundStyle="secondaryLabel">{t("emptyHint")}</Text>
          ) : analysis.state === "valid" ? (
            <VStack spacing={6} alignment="leading">
              <Text fontWeight="semibold" foregroundStyle="green">
                {t("validTitle")}
              </Text>
              <Text font="footnote" foregroundStyle="secondaryLabel">
                {fmt(t("statsValues"), {
                  objects: analysis.stats.objects,
                  arrays: analysis.stats.arrays,
                  strings: analysis.stats.strings,
                  numbers: analysis.stats.numbers,
                  booleans: analysis.stats.booleans,
                  nulls: analysis.stats.nulls,
                })}
              </Text>
              <Text font="footnote" foregroundStyle="secondaryLabel">
                {fmt(t("statsShape"), { keys: analysis.stats.keys, depth: analysis.stats.maxDepth })}
              </Text>
              <Text font="footnote" foregroundStyle="secondaryLabel">
                {fmt(t("statsSize"), { chars: input.length, bytes: utf8Length(input) })}
              </Text>
              {analysis.duplicates.length > 0 ? (
                <Text font="footnote" foregroundStyle="systemOrange">
                  {fmt(t("duplicateWarn"), { keys: analysis.duplicates.slice(0, 5).join(", ") })}
                </Text>
              ) : null}
            </VStack>
          ) : errorInfo == null ? null : (
            <VStack spacing={6} alignment="leading">
              <Text fontWeight="semibold" foregroundStyle="red">
                {t("invalidTitle")}
              </Text>
              <Text font="footnote">
                {fmt(t("errorHead"), {
                  line: errorInfo.error.line,
                  column: errorInfo.error.column,
                  message: localizeError(errorInfo.error.code, errorInfo.error.detail, isZh),
                })}
              </Text>
              <Text font="footnote" monospaced foregroundStyle="secondaryLabel">
                {errorInfo.excerpt.text + "\n" + errorInfo.excerpt.caret}
              </Text>
            </VStack>
          )}
        </Section>

        <Section header={<Text>{t("actionsSection")}</Text>}>
          <Button title={t("actFormat2")} action={() => applyFormat(2)} />
          <Button title={t("actFormat4")} action={() => applyFormat(4)} />
          <Button title={t("actMinify")} action={applyMinify} />
          <Button title={t("actSort")} action={applySort} />
          <Button title={t("actEscape")} action={applyEscape} />
          <Button title={t("actUnescape")} action={applyUnescape} />
        </Section>

        <Section header={<Text>{t("outputSection")}</Text>}>
          {output ? (
            <>
              <Text font="footnote" monospaced>
                {outputPreview}
              </Text>
              <Text font="caption" foregroundStyle="secondaryLabel">
                {fmt(t("resultSize"), { chars: outputInfo.chars, bytes: outputInfo.bytes, lines: outputInfo.lines })}
              </Text>
              {outputTruncated ? (
                <Text font="caption" foregroundStyle="systemOrange">
                  {t("previewNote")}
                </Text>
              ) : null}
              <Button title={t("actCopy")} action={copyOutput} />
              <Button title={t("actUseAsInput")} action={useOutputAsInput} />
            </>
          ) : (
            <Text foregroundStyle="secondaryLabel">{t("outputHint")}</Text>
          )}
        </Section>
      </List>
    </NavigationStack>
  )
}

async function run() {
  await Navigation.present({ element: <App /> })
  Script.exit()
}

run()
