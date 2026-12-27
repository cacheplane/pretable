import type { PretableLocale } from "../locale";

/** Offsets into the original UTF-16 display text. The end is exclusive. */
export interface FindSpan {
  readonly start: number;
  readonly end: number;
}

export interface FindMatcher {
  matches(text: string): boolean;
  spans(text: string): FindSpan[];
}

// ES2018 does not declare the optional grapheme API.
interface GraphemeSegmenter {
  segment(text: string): Iterable<{ index: number; segment: string }>;
}

const ascii = /^[\u0000-\u007f]*$/;

export function createFindMatcher(
  query: string,
  locale?: PretableLocale,
): FindMatcher {
  const locales = typeof locale === "object" ? [...locale] : locale;
  const resolved = new Intl.NumberFormat(locales).resolvedOptions().locale;
  const simpleAscii = "I".toLocaleLowerCase(resolved) === "i";

  function fold(text: string) {
    if (simpleAscii && ascii.test(text)) return text.toLowerCase();
    return text.normalize("NFC").toLocaleLowerCase(resolved);
  }

  const needle = fold(query);
  let segmenter: GraphemeSegmenter | undefined;

  return {
    matches(text) {
      return needle.length > 0 && fold(text).indexOf(needle) >= 0;
    },

    spans(text) {
      if (!needle.length) return [];
      const folded = fold(text);
      let at = folded.indexOf(needle);
      if (at < 0) return [];

      const spans: FindSpan[] = [];
      // CRLF is the only multi-unit ASCII grapheme.
      if (ascii.test(text) && !text.includes("\r\n")) {
        while (at >= 0) {
          const end = at + needle.length;
          spans.push({ start: at, end });
          at = folded.indexOf(needle, end);
        }
        return spans;
      }

      // On older hosts, mark the complete value to preserve all clusters.
      const { Segmenter } = Intl as typeof Intl & {
        Segmenter?: new (
          locale: string,
          options: { granularity: "grapheme" },
        ) => GraphemeSegmenter;
      };
      if (typeof Segmenter !== "function")
        return [{ start: 0, end: text.length }];
      segmenter ??= new Segmenter(resolved, { granularity: "grapheme" });

      // Match the whole string for context-dependent case (e.g. final sigma).
      // Only use per-cluster lengths to map back through NFC and case expansion.
      let foldedEnd = 0;
      let start = -1;
      for (const { index, segment } of segmenter.segment(text)) {
        foldedEnd += fold(segment).length;
        while (at < foldedEnd) {
          if (start < 0) start = index;
          if (at + needle.length > foldedEnd) break;
          const last = spans[spans.length - 1];
          const end = index + segment.length;
          if (last && last.end > start)
            spans[spans.length - 1] = { start: last.start, end };
          else spans.push({ start, end });
          at = folded.indexOf(needle, at + needle.length);
          if (at < 0) return spans;
          start = -1;
        }
      }
      return spans;
    },
  };
}
