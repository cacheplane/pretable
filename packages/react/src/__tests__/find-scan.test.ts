import { describe, expect, test, vi } from "vitest";

import { createFindMatcher } from "../find/match";
import { createFindScan, type FindScan, type FindHit } from "../find/scan";

describe("literal Find", () => {
  test.each<[string, string, number[][]]>([
    ["", "Anything", []],
    [
      " ",
      " one  ",
      [
        [0, 1],
        [4, 5],
        [5, 6],
      ],
    ],
    [".*", "x.*y", [[1, 3]]],
    ["ana", "Banana", [[1, 4]]],
    [
      "ana",
      "AnAana",
      [
        [0, 3],
        [3, 6],
      ],
    ],
    ["café", "CAFE\u0301", [[0, 5]]],
    ["cafe", "CAFE\u0301", []],
    ["e\u0301", "é", [[0, 1]]],
    ["0.125", "12.5%", []],
    ["12.5%", "12.5%", [[0, 5]]],
    ["0", "0", [[0, 1]]],
    ["512", "•••• 1234", []],
    ["1234", "•••• 1234", [[5, 9]]],
    ["x", "İx", [[1, 2]]],
    ["\u0307x", "İx", [[0, 2]]],
    ["ς", "ΟΣ", [[1, 2]]],
    ["\n", "a\r\nb", [[1, 3]]],
    ["👩", "x👩‍👩‍👧‍👧y", [[1, 12]]],
    ["🏽", "a👍🏽b", [[1, 5]]],
    ["x", "x".padStart(20001, "y"), [[20000, 20001]]],
  ])(
    "paints %j using original UTF-16 boundaries (case %#)",
    (query, text, bounds) => {
      const matcher = createFindMatcher(query, "en-US");
      expect(matcher.matches(text)).toBe(bounds.length > 0);
      expect(matcher.spans(text)).toEqual(
        bounds.map(([start, end]) => ({ start, end })),
      );
    },
  );

  test("prepares queries without constructing a number formatter", () => {
    const Original = Intl.NumberFormat;
    const formatter = vi
      .spyOn(Intl, "NumberFormat")
      .mockImplementation(function (...args) {
        return new Original(...args);
      });
    try {
      expect(createFindMatcher("q2").matches("Q2")).toBe(true);
      expect(createFindMatcher("i", "en-US").matches("I")).toBe(true);
      expect(formatter).not.toHaveBeenCalled();
    } finally {
      formatter.mockRestore();
    }
  });

  test("uses the resolved locale even for plain ASCII", () => {
    const matcher = createFindMatcher("I", "tr-TR");
    expect(matcher.matches("i")).toBe(false);
    expect(matcher.spans("ıIİi")).toEqual([
      { start: 0, end: 1 },
      { start: 1, end: 2 },
    ]);
    expect(createFindMatcher("i", "tr").matches("I")).toBe(false);
  });

  test("keeps clusters intact on hosts without Intl.Segmenter", () => {
    vi.stubGlobal("Intl", { NumberFormat: Intl.NumberFormat });
    try {
      const value = "x👩‍👩‍👧‍👧y";
      expect(createFindMatcher("👩").spans(value)).toEqual([
        { start: 0, end: value.length },
      ]);
      expect(createFindMatcher("a").spans("cat")).toEqual([
        { start: 1, end: 2 },
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("only segments for painting a match that needs grapheme boundaries", () => {
    const spy = vi.spyOn(Intl.Segmenter.prototype, "segment");
    try {
      const matcher = createFindMatcher("a");
      expect(matcher.matches("éa")).toBe(true);
      matcher.spans("a");
      matcher.spans("é");
      expect(spy).not.toHaveBeenCalled();
      expect(matcher.spans("éa")).toEqual([{ start: 1, end: 2 }]);
      expect(spy).toHaveBeenCalledTimes(1);
    } finally {
      spy.mockRestore();
    }
  });
});

function finish(job: Pick<FindScan, "step">, limit = 16) {
  for (let i = 0; i < 10000; i++) {
    const result = job.step(limit);
    if (result && result.kind !== "first") return result;
  }
  throw new Error("Find did not settle");
}

describe("Find by visible rank and ordered column", () => {
  const orders = [
    ["0001", "Q1", "$100"],
    ["0002", "Q2", "$20"],
    ["0003", "Q2", "$20"],
    ["0004", "Q2", "$20"],
    ["0005", "Q2", null],
  ];
  const read = (rank: number, column: number) => orders[rank][column];
  const matcher = createFindMatcher("$20");

  test("pauses at the first match, then prefers a surviving coordinate", () => {
    const reader = vi.fn(read);
    const scan = createFindScan({
      rows: 5,
      width: 3,
      read: reader,
      matcher,
      preferred: { rank: 2, column: 2 },
    });
    expect(reader).not.toHaveBeenCalled();
    expect(scan.step(5)).toBeNull();
    expect(scan.step(10)).toEqual({
      kind: "first",
      hit: { rank: 1, column: 2, ordinal: 1 },
    });
    expect(reader).toHaveBeenCalledTimes(6);
    expect(finish(scan)).toEqual({
      kind: "ready",
      total: 3,
      current: { rank: 2, column: 2, ordinal: 2 },
    });
    expect(reader).toHaveBeenCalledTimes(15);
  });

  test.each([
    ["0005", 5, 1],
    ["q2", 5, 4],
    ["q2", 1, 0],
    ["$160", 5, 0],
  ] as const)("finds %s within %i visible ranks", (query, rows, total) => {
    const scan = createFindScan({
      rows,
      width: 3,
      read,
      matcher: createFindMatcher(query),
      preferred: { rank: 0, column: 2 },
    });
    expect(finish(scan)).toMatchObject({
      kind: "ready",
      total,
      current: total ? { ordinal: 1 } : null,
    });
  });

  test("matches the eager reference for permuted data ranks, columns, every ordinal and span", () => {
    let seed = 43;
    function random(size: number) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed % size;
    }
    function permutation(size: number) {
      const order = Array.from({ length: size }, (_, i) => i);
      for (let i = size - 1; i > 0; i--) {
        const j = random(i + 1);
        [order[i], order[j]] = [order[j], order[i]];
      }
      return order;
    }
    const samples = [
      "Banana",
      "anaANA",
      "CAFE\u0301",
      "x👩‍👩‍👧‍👧y",
      "02.01.2026",
      "12,5 %",
      "•• 34",
      null,
      "",
      "İx",
    ];
    for (const query of ["ana", "é", "👩", "01.", " %", "34", "x", "none"]) {
      const rows = permutation(29);
      const columns = permutation(7);
      const data = rows.map(() =>
        columns.map(() => samples[random(samples.length)]),
      );
      const matcher = createFindMatcher(query, "en");
      const expected: FindHit[] = [];
      rows.forEach((row, rank) =>
        columns.forEach((field, column) => {
          const text = data[row][field] ?? "";
          const spans = referenceSpans(text, query);
          expect(matcher.spans(text)).toEqual(spans);
          if (spans.length)
            expected.push({ rank, column, ordinal: expected.length + 1 });
        }),
      );
      const scan = createFindScan({
        rows: rows.length,
        width: columns.length,
        read: (rank, column) => data[rows[rank]][columns[column]],
        matcher,
      });
      expect(finish(scan, 1 + random(13))).toEqual({
        kind: "ready",
        total: expected.length,
        current: expected[0] ?? null,
      });
      for (const hit of expected.reverse()) {
        expect(finish(scan.locate(hit.ordinal), 1)).toEqual({
          kind: "ready",
          total: expected.length,
          current: hit,
        });
      }
    }
  });

  test("rescans at most one bounded block even for dense results", () => {
    const rows = 100_001;
    const block = Math.ceil(rows / 4096);
    let reads = 0;
    const scan = createFindScan({
      rows,
      width: 1,
      read: () => {
        reads++;
        return "$20 $20";
      },
      matcher,
    });
    expect(finish(scan, 1024)).toMatchObject({ kind: "ready", total: rows });
    for (const ordinal of [rows, block, block + 1, 1, 50_000]) {
      reads = 0;
      expect(finish(scan.locate(ordinal), 1)).toMatchObject({
        current: { rank: ordinal - 1, column: 0, ordinal },
      });
      expect(reads).toBeLessThanOrEqual(block);
    }
  });

  test("locates a rare hit across equal cumulative counts and a partial final block", () => {
    const reader = vi.fn((rank: number) =>
      rank === 5 || rank === 8192 ? "$20" : null,
    );
    const scan = createFindScan({
      rows: 8193,
      width: 1,
      read: reader,
      matcher,
    });
    expect(finish(scan)).toMatchObject({ total: 2 });
    const lookup = scan.locate(1);
    expect(lookup.step(2)).toBeNull();
    expect(lookup.step(1)).toMatchObject({ current: { rank: 5 } });
    expect(finish(scan.locate(2))).toMatchObject({ current: { rank: 8192 } });
  });

  test.each([
    [-1, 1],
    [1, 1.5],
    [NaN, 1],
    [0, Infinity],
    [Number.MAX_SAFE_INTEGER, 2],
  ])("rejects unsafe dimensions %i × %i before any reads", (rows, width) => {
    const reader = vi.fn(read);
    expect(
      finish(createFindScan({ rows, width, read: reader, matcher })),
    ).toEqual({ kind: "unavailable" });
    expect(reader).not.toHaveBeenCalled();
  });

  test("ignores absent dimensions and out-of-bounds ordinals without reading", () => {
    const reader = vi.fn(read);
    for (const [rows, width] of [
      [0, 3],
      [5, 0],
    ]) {
      const scan = createFindScan({ rows, width, read: reader, matcher });
      expect(finish(scan)).toEqual({ kind: "ready", total: 0, current: null });
      expect(finish(scan.locate(1))).toEqual({ kind: "unavailable" });
    }
    expect(reader).not.toHaveBeenCalled();
  });

  test("rejects malformed dimensions before performing arithmetic", () => {
    const reader = vi.fn(read);
    const scan = createFindScan({
      rows: Symbol() as unknown as number,
      width: 1,
      read: reader,
      matcher,
    });
    expect(finish(scan)).toEqual({ kind: "unavailable" });
    expect(reader).not.toHaveBeenCalled();
  });

  test("cancels during a read and suppresses the candidate", () => {
    const reader = vi.fn(() => {
      scan.cancel();
      return "$20";
    });
    const scan = createFindScan({ rows: 5, width: 1, read: reader, matcher });
    expect(scan.step(5)).toEqual({ kind: "cancelled" });
    expect(scan.step(5)).toEqual({ kind: "cancelled" });
    expect(reader).toHaveBeenCalledTimes(1);
  });

  test("cancels a lookup independently and retires pending lookups with the scan", () => {
    const reader = vi.fn(() => "$20");
    const scan = createFindScan({
      rows: 8193,
      width: 1,
      read: reader,
      matcher,
    });
    finish(scan);
    const lookup = scan.locate(3);
    expect(lookup.step(1)).toBeNull();
    lookup.cancel();
    expect(lookup.step(2)).toEqual({ kind: "cancelled" });
    const next = scan.locate(3);
    scan.cancel();
    expect(next.step(2)).toEqual({ kind: "cancelled" });
    expect(reader).toHaveBeenCalledTimes(8194);
  });

  test.each([
    () => {
      throw new Error("private");
    },
    () => 42,
    () => undefined,
    () => ({}),
  ])("fails closed after an earlier hit (case %#)", (bad) => {
    const reader = vi.fn((rank: number) =>
      rank === 0 ? "$20" : (bad() as string),
    );
    const scan = createFindScan({ rows: 5, width: 1, read: reader, matcher });
    expect(scan.step(5)).toMatchObject({ kind: "first" });
    expect(scan.step(5)).toEqual({ kind: "unavailable" });
    expect(scan.step(5)).toEqual({ kind: "unavailable" });
    expect(finish(scan.locate(1))).toEqual({ kind: "unavailable" });
    expect(reader).toHaveBeenCalledTimes(2);
  });

  test("discards the index when a lookup reader fails or a counted hit disappears", () => {
    for (const failedRead of [
      () => null,
      () => {
        throw new Error("private");
      },
    ]) {
      const reader = vi.fn((): string | null => "$20");
      const scan = createFindScan({ rows: 3, width: 1, read: reader, matcher });
      finish(scan);
      reader.mockImplementation(failedRead);
      expect(finish(scan.locate(2))).toEqual({ kind: "unavailable" });
      expect(scan.step(5)).toEqual({ kind: "unavailable" });
      expect(reader).toHaveBeenCalledTimes(4);
    }
  });
});

// The eager oracle labels every folded code unit with its original grapheme.
// Sample queries are already lowercase NFC and use no context-sensitive case.
function referenceSpans(text: string, query: string) {
  const units = Array.from(new Intl.Segmenter("en").segment(text)).flatMap(
    ({ segment, index }) =>
      Array.from(
        { length: segment.normalize("NFC").toLocaleLowerCase("en").length },
        () => ({ start: index, end: index + segment.length }),
      ),
  );
  const folded = text.normalize("NFC").toLocaleLowerCase("en");
  const spans: { start: number; end: number }[] = [];
  for (let i = 0; i < folded.length;) {
    if (!folded.startsWith(query, i)) {
      i++;
      continue;
    }
    const start = units[i].start;
    i += query.length;
    const end = units[i - 1].end;
    const last = spans[spans.length - 1];
    if (last && last.end > start) last.end = end;
    else spans.push({ start, end });
  }
  return spans;
}
