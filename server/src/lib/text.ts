const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  trade: "™",
  reg: "®",
  copy: "©",
  bull: "•",
};

export function decodeEntities(input: string): string {
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const code = entity[1]?.toLowerCase() === "x" ? parseInt(entity.slice(2), 16) : parseInt(entity.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : match;
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

/**
 * Converts Steam's store-page HTML into plain-text paragraphs. The client renders
 * text only, so there is no HTML from a third party to sanitize in the browser.
 */
export function htmlToParagraphs(html: string, maxParagraphs = 40): string[] {
  const withBreaks = html
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<(p|div|h[1-6]|ul|ol)(\s[^>]*)?>/gi, "\n\n")
    .replace(/<\/(p|div|h[1-6]|li|ul|ol)>/gi, "\n\n")
    .replace(/<li[^>]*>/gi, "• ")
    .replace(/<[^>]+>/g, "");

  return decodeEntities(withBreaks)
    .split(/\n\s*\n/)
    .map((block) =>
      block
        .split("\n")
        .map((line) => line.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .join("\n"),
    )
    .filter((block) => block.length > 0)
    .slice(0, maxParagraphs);
}

/** Removes the BBCode Steam reviews are written in ([b], [h1], [url=...], [spoiler] ...), keeping the text. */
export function stripBbcode(input: string): string {
  return input
    .replace(/\[\*\]/g, "• ")
    .replace(/\[hr\]\s*\[\/hr\]|\[hr\]/gi, "")
    .replace(
      /\[\/?(?:b|i|u|s|strike|h[1-6]|spoiler|noparse|list|olist|quote(?:=[^\]]*)?|code|table|tr|td|th|url(?:=[^\]]*)?|img)\]/gi,
      "",
    )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Lowercases and strips punctuation and trademark symbols for fuzzy title comparison. */
export function normalizeTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[™®©]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max - 1).trimEnd()}…`;
}
