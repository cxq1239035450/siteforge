/** 按原文行号解析产品参数，供浏览器录入预览和服务端建站共同使用。 */
export function parseSpecTable(markdown: string, sourceLabel: string) {
  const rows: Array<{
    key: string;
    label: string;
    value: string;
    unit?: string;
    verifiedSource: string;
  }> = [];
  const skipped: number[] = [];
  markdown.split(/\r?\n/).forEach((line, index) => {
    const text = line.trim();
    if (!text.startsWith("|") || /^[|\s:-]+$/.test(text)) return;
    // 只移除表格的外边界。保留空单元格，否则单位、来源会移到数值列。
    const cells = text.slice(1).replace(/\|$/, "").split("|").map((cell) => cell.trim());
    const [label, value, unit, source] = cells;
    if (/^(?:value|specification value|参数值|实测数值|数值|值)$/i.test(value ?? "")) return;
    const key = label.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_|_$/g, "");
    if (!key || !value || !/[0-9]/.test(value) || cells.length > 4) {
      skipped.push(index + 1);
      return;
    }
    rows.push({
      key,
      label,
      value,
      unit: unit || undefined,
      verifiedSource: source || `${sourceLabel}#L${index + 1}`,
    });
  });
  return { rows, skipped };
}
