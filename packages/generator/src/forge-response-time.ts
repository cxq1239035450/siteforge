/** 询盘回复时限须有明确的业务依据，不能把相同天数的打样、运输等周期当成回复承诺。 */
import type { EnterpriseDossier } from "@siteforge/contracts";

const counts: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10,
};
const amount = "(?:\\d{1,4}|one|two|three|four|five|six|seven|eight|nine|ten|an?|[一二两三四五六七八九十])";
const period = "(" + amount + ")(?:\\s*(?:-|–|to|至|到)\\s*(" + amount + "))?\\s*(?:个|-)?" +
  "\\s*((?:(?:business|working)[ -]?)?(?:days?|hours?|hrs?|h|minutes?|mins?|weeks?)\\b|工作日|天|小时|分钟|周)";
const reply = "(?:\\b(?:responds?|reply|replies|response(?: time)?|get back to you|hear (?:back )?from us|contact you|reach out to you)\\b|回复|答复|回应|响应|回电|与您联系)";
const between = "(?:[\\s:：,，-]|(?:to (?:your )?(?:messages?|inquir(?:y|ies)|requests?|emails?|you)|in|within|under|is|takes?|usually|typically|no more than|时间|时限|预计|将在|在|为|不超过|需要|通常|您|您的询盘)){0,12}";
const forward = new RegExp(reply + between + period, "giu");
const backward = new RegExp("(?:\\b|在|将|于|每|约|^)" + period +
  "(?:[\\s:：-]|内|之内|给您|向您|收到|得到|即可|会|为您|快速|我们将|我们会){0,10}" + reply, "giu");

/** 只比较清晰的正向回复时限，保留范围和单位，工作日不等同于自然日。 */
function responseTimes(text: string) {
  const result = new Map<string, Set<string>>();
  for (const sentence of text.normalize("NFKC").toLowerCase().split(/(?<=[.!?。！？;；])|\n{2,}/)) {
    if (/[?？]|\b(?:not|no guarantee|cannot|can't|never|don't|won't|do not)\b|不(?:保证|承诺|能|会)|无法|不能|未承诺/i.test(sentence)) continue;
    for (const pattern of [forward, backward]) {
      for (const [phrase, min, max, unit] of sentence.matchAll(pattern)) {
        const normalized = unit.replace(/[\s-]/g, "");
        const name = /^(working|business)|工作日/.test(normalized) ? "business-" : "";
        const duration = /hour|hr|^h$|小时/.test(normalized) ? "hour" : /min|分钟/.test(normalized) ? "minute"
          : /week|周/.test(normalized) ? "week" : "day";
        const key = [counts[min] ?? min, max ? counts[max] ?? max : "", name + duration].join("/");
        if (!result.has(key)) result.set(key, new Set());
        result.get(key)!.add(phrase.replace(/\s+/g, " ").trim());
      }
    }
  }
  return result;
}

/** 仅采用档案中带原件锚点的公司介绍、服务优势或业务流程，忽略提示词、路径和产品交期。 */
export function unverifiedResponseTime(text: string, dossier: EnterpriseDossier, onClaim?: (phrase: string) => void): boolean {
  const claims = responseTimes(text);
  if (!claims.size) return false;
  const evidence = [
    ...Object.values(dossier.companyProfile?.summary ?? {}),
    ...[...dossier.highlights ?? [], ...dossier.processSteps ?? []].flatMap(item => [
      ...Object.values(item.title), ...Object.values(item.description),
    ]),
  ];
  for (const paragraph of evidence) {
    for (const fact of responseTimes(paragraph).keys()) claims.delete(fact);
  }
  if (onClaim) for (const phrases of claims.values()) for (const phrase of phrases) onClaim(phrase);
  return claims.size > 0;
}
