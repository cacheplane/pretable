// Independent eager oracle. Each fixture supplies the literal answer as a
// predicate on the raw fields. No production matching, sorting or aggregation.
export function check(actual, expected, label) {
  if (actual !== expected)
    throw Error(`${label}: expected ${expected}, received ${actual}`);
}

function totals(actual, rows, scope) {
  let sum = null;
  for (const row of rows)
    if (row.amount !== null) sum = (sum ?? 0) + row.amount;
  check(actual.id, rows.length || null, scope + " count");
  check(actual.amount, sum, scope + " sum");
}

function regions(rows) {
  const result = new Map();
  for (const row of rows) {
    if (!result.has(row.region)) result.set(row.region, []);
    result.get(row.region).push(row);
  }
  return [...result.keys()].sort().map((value) => [value, result.get(value)]);
}

export async function verify(
  model,
  rows,
  { grouped, matches, collapsed, text },
) {
  const { snapshot, status } = model.getState();
  const expected = rows.filter(matches).sort((a, b) => b.id - a.id);
  check(status.kind, "ready", "status");
  check(snapshot.query.quickFilterText, text, "applied text");
  check(snapshot.matchingRowCount, expected.length, "matching count");
  totals(snapshot.getSummary("all").values, rows, "all");
  totals(snapshot.getSummary("filtered").values, expected, "filtered");
  const groups = regions(expected);
  let index = 0;
  function data(records) {
    for (const record of records) {
      const row = snapshot.rowAt(index++);
      check(row.kind, "data", "row kind");
      check(row.rowId, record.id, "ID at " + (index - 1));
    }
  }
  if (grouped) {
    for (const [value, records] of groups) {
      const group = snapshot.rowAt(index++);
      check(group.kind, "group", "row kind");
      check(group.value, value, "group order");
      check(group.expanded, !collapsed, "expansion");
      check(group.childCount, records.length, "child count");
      totals(group.aggregates, records, value);
      if (!collapsed) data(records);
    }
  } else data(expected);
  check(snapshot.visibleRowCount, index, "visible count");
  check(
    snapshot.visibleDataRowCount,
    collapsed ? 0 : expected.length,
    "visible leaves",
  );
  for (const population of ["filtered", "all"]) {
    const result = await model.distinctValues("region", { population })
      .finished;
    const buckets = population === "filtered" ? groups : regions(rows);
    check(result.rowModelRevision, snapshot.revision, "distinct revision");
    check(result.totalDistinct, buckets.length, "total distinct");
    check(result.values.length, buckets.length, "distinct size");
    for (const [i, [value, records]] of buckets.entries()) {
      check(result.values[i].value, value, "distinct value");
      check(result.values[i].count, records.length, "distinct count");
    }
  }
}

// Three equivalent dense results, each after cancelling distinct requests.
// Allow 1 MiB for JS engine bookkeeping, independent of row count. This
// catches retained row-scale candidates without budgeting per replacement.
export function checkGrowth(samples) {
  check(samples.length, 3, "repeated result samples");
  const growth = Math.max(...samples) - samples[0];
  if (!(growth <= 1024 * 1024))
    throw Error("retained growth above 1 MiB: " + JSON.stringify(samples));
  return growth;
}
