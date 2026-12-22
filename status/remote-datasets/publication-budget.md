# Task 9b — integrated publication processing budget

## December 21 — bounded viewport requests

The [hosted benchmark](https://github.com/cacheplane/pretable/actions/runs/50955629073)
tested the core at `4d6235dc` on two fresh Ubuntu 24.04 runners with Node 24.19.0.
Each runner used `node scripts/probe-remote-publication-series.mjs --check`
with the exit-status wrapper from [#664](https://github.com/cacheplane/pretable/pull/664).
On main, run `REMOTE_PROBE_RUNS=3 node scripts/probe-remote-publication-series.mjs`
and inspect both groups' `observedGate` results. The probe, timing calculations
and both 8 ms limits are unchanged.

All 12 independent processes started and ended at 5,000 resident entries and
5,001 topology nodes. All 11,241 preparation samples met the limit. Each row
pools three processes and reports the largest p95 across admission, commit
turns, expansion and toggle. Full fill includes time waiting for timers.

| Runner                                                                                        | Rows per block | Command p95 | Max preparation | Preparation samples |      Full fill |
| --------------------------------------------------------------------------------------------- | -------------: | ----------: | --------------: | ------------------: | -------------: |
| [EPYC 7763](https://github.com/cacheplane/pretable/actions/runs/50955629073/job/157305491424) |          1,000 |    5.793 ms |        4.649 ms |               1,244 |     678–727 ms |
| EPYC 7763                                                                                     |            100 |    4.323 ms |        3.635 ms |               4,398 | 2,513–2,578 ms |
| [EPYC 9V45](https://github.com/cacheplane/pretable/actions/runs/50955629073/job/157305490945) |          1,000 |    5.284 ms |        4.640 ms |               1,228 |     620–645 ms |
| EPYC 9V45                                                                                     |            100 |    5.726 ms |        5.000 ms |               4,371 | 2,355–2,397 ms |

In the [first](https://github.com/cacheplane/pretable/actions/runs/50930234733)
and [second](https://github.com/cacheplane/pretable/actions/runs/50931631428)
baseline runs, all six 100-row probes exceeded the preparation limit on the
first commit turn. Synchronous viewport setup took 8.61–10.86 ms there and
1.44–2.55 ms with batching. The machines differed across runs. A separate
local comparison alternated baseline and candidate order in four pairs per
fixture. Median full fill changed from 637 to 641 ms for 1,000-row blocks and
from 2,662 to 2,595 ms for 100-row blocks.

## December 20 confirmation

**Both fixtures passed the unchanged 8 ms processing gate** at `d98dfff5`.
The first viewport demand accounted for 8.657 ms of a 9.200 ms post-commit
preparation sample. That turn included the caller's explicit viewport request
after the query resolved. The model now reuses compatible group evidence and
skips identity ranges known to be disjoint. The benchmark and its accounting
remain unchanged.

Run `REMOTE_PROBE_RUNS=3 node scripts/probe-remote-publication-series.mjs`
on a quiet host with Node 24.20.0. Each of six independent processes started
and ended at 5,000 payload entries and 5,001 topology nodes. The command gate
takes the largest pooled p95 across admission, commit turns, expansion and
toggle. The preparation gate includes turns that also commit.

| Rows per block | Command p95 | Max preparation | Preparation samples | End-to-end fill |
| -------------- | ----------: | --------------: | ------------------: | --------------: |
| 1,000          |    4.179 ms |        2.704 ms |               1,190 |      638–641 ms |
| 100            |    4.811 ms |        5.274 ms |               4,309 |  2,623–2,700 ms |

The [confirmation run](./publication-identity-series.json) records raw
measurements. Host conditions were checked independently of the script.
Before the run, CPU samples were 73–85% idle. The one-minute load moved
from 3.85 to about 4.4, with unchanged swap-in and swap-out counters during
timing. The earlier 100-row run had one 16.721 ms preparation sample out
of 4,294. Its cause is unresolved. This pass establishes the pre-React
processing checkpoint. Browser frame timing is a separate release check.

## Remote publication and demand work · December 19

The early-morning quiet-host run on `9d4c3297` failed twice for 100-row
blocks. Commit p95 and maximum preparation were 7.976 and 12.805 ms on
the first series, then 8.253 and 7.620 ms on confirmation. These are
independent failures. The 1,000-row fixture passed both times.

A subscriber trace showed two publications per admitted range in the same
turn. Session admission publishes the new rows and request cleanup publishes
the remaining demand. Both used to rebuild the slots and ranks of every
resident row. At `be42ca7f`, each model keeps one resident projection. Reuse
requires the same generation, session, group map, sparse index and ordered
range identities. A new range list with identical members replaces the old
list. Status, summary provenance, errors and pending reads are resolved for
each publication. The cache shares the current snapshot's resident structures,
keeps no prior snapshot and clears on loss of the view. A geometry change
still builds the candidate under the existing current and candidate allowances.

A separate instrumented copy of the full-residency probe counted calls to
`SparseIndex.rank` during bootstrap and demand. The observer count below
includes loading, admission and cleanup. Neither block size lost a publication.

| Block size | Publications before and after | Rank calls before | Rank calls after |
| ---------: | ----------------------------: | ----------------: | ---------------: |
|      1,000 |                            13 |            30,000 |           15,000 |
|        100 |                           103 |           255,000 |          127,500 |

Review also uncovered a scope change after a refused same-scope query.
At `c06cca0d`, the last authorized result can remain stale on refusal.
When the prior query identity is missing, the next valid query purges the
old view before notifying subscribers. Tests hold the new source or
authorization open and inspect every intermediate publication.

In the next three-run series the 100-row maximum preparation of 8.677 ms
occurred on the first commit turn. The synchronous viewport demand alone
accounted for 8.183 ms after subtracting provider work. At `467903f7` the
model reuses the validator's frozen read request for addressing, dispatch
and acceptance. Reading the cache epoch no longer computes all usage totals.
Instrumentation around the initial 50-block demand recorded 104 cache
snapshots before and four afterward. Cache counting visited 20,214 records
before and 7,064 afterward. Admission and ingress checks remain in force.

### Timing and validation

[Series results](publication-reuse-series.json) cover all 22 daytime processes,
including one-run diagnostics, failures, per-run latency, phase timing and
raw-file checksums. The summary independently recomputes each limit from
the samples. Each process held 5,000 payload entries and 5,001 topology nodes
at both checkpoints, with the default 8 MiB metadata allowance. No probe,
classifier or threshold changed.

| Revision and series | Block size | Commit/command p95 ms | Max preparation ms | Fill latency range ms | Result |
| ------------------- | ---------: | --------------------: | -----------------: | --------------------: | ------ |
| c06cca0d · 10       |      1,000 |                 6.386 |              4.204 |           661.2–701.3 | Pass   |
| c06cca0d · 10       |        100 |                 4.662 |              8.677 |         2629.7–2756.0 | Fail   |
| 467903f7 · 14       |      1,000 |                 5.113 |              3.478 |           672.0–674.0 | Pass   |
| 467903f7 · 14       |        100 |                 3.494 |              7.769 |         2666.5–2710.1 | Pass   |
| 467903f7 · 17       |      1,000 |                19.014 |             14.806 |          722.6–1019.9 | Fail   |
| 467903f7 · 17       |        100 |                29.898 |             76.926 |         4577.6–5914.7 | Fail   |

Each row pools three independent processes. Fill includes scheduling and
provider materialization with zero artificial delay. Series 14 had swap-in
activity. In series 17, one-minute load climbed from 5.15 to 61.48 on ten
logical CPUs and the host sample during the run recorded 0% idle CPU.
These timings cannot establish quiet-host performance. Repeat the series
on a settled machine and check both unrounded limits together.

Validation passed 373 core tests, 163 layout tests, 201 renderer tests and
five classifier tests, plus core type checking and lint, public type checks,
core and React API report checks, and formatting of the changed files.
This headless work does not establish browser cadence for the remote surface.

## Incremental expansion follow-up

At `6ca4dc80`, a single resident expansion or collapse with the same root count
and group map shares the validated descriptors. It shallow-copies the branch map
and replaces only interval lists along the affected path. A hidden branch keeps
its updated extent until its parent reopens. Topology changes and pruning still
use full validation. The current candidate owns the replacement geometry under
the existing topology allowance. There is no chain of prior index versions.
Copying map entries, scanning expansion intent and publishing loaded ranks still
take work proportional to retained data.

A deterministic public-model check used 100 million logical root positions,
the default block size of 100, and 5,000 resident groups with child counts
equal to the group ordinal modulo 13. It toggled ordinals
`4999, 0, 2500, 13, 11, 2, 0, 2500, 12, 13, 4999, 11, 2, 12`.
Across those 14 changes, full descriptor rebuilds fell from 14 to zero
and descriptors revalidated by those rebuilds fell from 70,000 to zero.
Both versions produced the expected 70,000 loaded positions, retained the
original snapshot and made no additional provider reads after the initial 50.
The publication and sparse-index tests cover the update path, hidden descendants,
fallbacks, overflow refusal and exact rank lookup after a sibling with 2⁵² children.

At `7a432774`, viewport demand and status slots share a single aligned sibling
range calculation. The last block ends at `Number.MAX_SAFE_INTEGER` if the
usual exclusive end would exceed it. Other blocks retain their existing bounds,
including on short branches. The former request for the last root ordinal was
rejected before the provider received it. The same request now loads that record.
The model tests cover duplicate demand, failure, explicit retry, preserved
snapshots and two adjacent blocks under an expanded parent at the count limit.

Verification after these changes passed 365 core tests, 163 layout tests,
201 renderer tests and 23 focused React windowing and eviction tests. Core lint,
type checking, API extraction and both public consumer type checks passed.
The timing series remains deferred.

The original diagnostic and `layout-publication-performance.json` are preserved.
`publication-before.json` reproduces 5000 resident group payloads, 5001 topology
nodes and 1808 accepted expansions under the default shared limits. Metadata is
8,388,024 bytes; payload is 3,721,128 bytes. Near-cap expansion p 95 was 26.50 ms,
collapse/expand p 95 27.09 ms. Host load was 5.80 on the 10-core host; this is not
quiet-host certification.

## Reproduction

```
node --import tsx scripts/probe-remote-publication-performance.mjs
REMOTE_BLOCK_SIZE=100 node --import tsx scripts/probe-remote-publication-performance.mjs
```

The original fixture uses supported maximum block size 1000. The second command
uses the actual default size 100, still demanding 5000 resident groups (50 blocks,
within the 64-block demand cap). Neither command changes memory limits. Provider
delay is zero; fixture materialization, total fill latency, synchronous demand
entry and callback durations are reported separately. Async-hook callback durations
locate long processing slices; their percentile includes trivial callbacks and is
**not** a row-model commit gate. Instrumentation adds overhead. Expansion/toggle
samples remain whole public synchronous command timings, with no provider I/O.

## Synchronous checkpoint

Preflight now constructs immutable sparse geometry once and installs that same
geometry on successful commit. Cancellation reachability and snapshot publication
reuse it. Previously each expansion rebuilt identical geometry three times.
Metadata-only changes submit only changed cache records and reuse compatible
accepted group descriptors. Payload changes submit only changed topology records;
pressure still prunes payload and validation evidence in one transaction.
Orphan-ancestor collapse uses the full pruning path. Old snapshots remain readable
after collapse, replacement and disposal because shared maps are replaced, never
cleared in place. Failed cache preparation invalidates its predecessor's authority.

Boundary instrumentation before optimization found 1853 retention preparations
consuming 28.13 s (including 12.21 s in cache preparation), and 5531 sparse-index
constructions consuming 8.89 s. Deterministic tests verify one sparse build per
expansion/collapse, no payload/topology resubmission for metadata-only commands,
and only newly admitted topology submission for a new range.

`publication-sync-1000.json` and `publication-sync-100.json` retain the complete
counter and timing evidence. Earlier post-optimization runs measured expansion
p 95 5.33 ms / toggle p 95 5.39 ms at unchanged 1808 expansions. The default 100
fixture admits 1750 expansions because 50 retained range/request descriptors cost
more than five large blocks, with 5000 payloads and 5001 topology nodes unchanged.
The group-membership set replaces the copied snapshot group-map ownership within
the existing conservative topology descriptor/index charge; immutable geometry is
shared rather than retaining redundant published copies. There is no async staging
reservation yet: current preparations remain synchronous and candidate maps share
accepted immutable values. Cooperative admission must explicitly reserve its new
cross-turn staging lifetime before this task can claim boundedness.

## Historical failure before cooperative preparation

Supported 1000 synchronous demand entry is 38.20 ms, fill callback maximum 52.11 ms.
Default 100 synchronous demand entry is 36.46 ms, fill callback maximum 41.47 ms.
Both exceed 8 ms. These results motivate incremental evidence and cooperative
acceptance/demand preparation. They cannot be waived by expansion improvements.
Quiet-host final timing, real browser cadence, and staged-preparation cancellation
and budget tests remain pending. React integration is not implemented here.

## Checkpoint verification

Node 24.20.0 / pnpm 10.12.1 checkpoint checks:

- Core:309 tests across 14 files; typecheck, lint, build and api:check passed.
- Layout:163 tests across 9 files; renderer:201 tests across 12 files passed.
- Both public consumer TypeScript projects passed; forgotten-export checks 5/5.
- Renderer emitted the existing Vite native-config warning about `__dirname`.
- `git diff --check` passed. No public API changes.

## Cooperative validation checkpoint (incomplete)

The second checkpoint removes per-response reconstruction of node/address/ID maps.
Each retained range now owns a sorted `Uint 32 Array` of sibling offsets; comparisons
read typed identities from the same immutable nodes. Signed zero, numeric/string
IDs and group/leaf namespaces remain distinct. Overlaps use direct sibling offsets;
paired eviction removes the compact index. Accepted-session topology lookup shares
the immutable group map rather than closing over mutable current state.

The added accounting is 8 bytes per retained entry plus 64 bytes per range:4 bytes
for retained offsets,4 bytes for a replacement/sort allowance, and a bounded block
index header. At 5000 rows/five blocks the added charge is 40,320 bytes. Before adding
cooperative scheduling, a diagnostic run kept 5000 payloads/5001 topology nodes at
7,196,936 metadata bytes before expansion. Final near-cap counters will be remeasured
for the composed implementation. Demand planning now advances by block and sibling
span boundaries, including child expansions, rather than enumerating every rank.

A reusable owned-copy reservation of `responseBytes` is acquired **before** any raw
transport reservation. With defaults,32 MiB ingress holds three 8 MiB raw reservations
and one 8 MiB owned-copy reservation. Four physical requests remain the scheduler's
ceiling; available shared ingress may reduce concurrency. A configuration that cannot
hold one raw response plus the stage fails explicitly. The old 1024/1024 fixture was
corrected to 1024/2048 and still verifies ignored-abort ownership through settlement;
new tests verify impossible capacity and default headroom ownership. The stage lease
is released once no physical/acceptance owner needs it; disposal first cancels the
builder, then releases its stage while raw ignored-abort leases remain until settlement.

A four-owner maximum success queue serializes owned copies across generations.
Authorization/error handling bypasses the success queue. Queued cancellation drops
its callback promptly. Range snapshot/validation now uses actual timer-task slices
of at most 1024 property/validation steps. This is a work bound, not final 8 ms timing
certification. Public tests verify that a 1000-row response remains unpublished during
preparation, disposal clears its continuation and all settled ingress, and source
objects changed during suspended property traversal are rejected. Providers must not
mutate delivered success values; caller-owned objects are not frozen or edited.
The synchronous user sizing hook is explicitly non-preemptible and must finish within
the processing budget. Retention candidates now keep their maps in a clearable state
cell: discard immediately revokes geometry authority and releases candidate references.

**Still incomplete:** retention/index/view preparation slices, cooperative summary
validation, acceptance-deadline checks, metadata-near-cap ingress refusal, safe candidate
rebase on bookkeeping changes, and phase-tagged final benchmarks. Cross-turn geometry
workspace accounting must be finalized before those phases are enabled. This checkpoint
does not claim the full Task 9b processing gate. Core 326 tests passed; core build and
API check passed. Core typecheck/lint and focused lifetime tests are rerun at commit.

## Cooperative retention checkpoint (still incomplete)

Success acceptance now carries one shared work budget through snapshot copying,
validation, retention preparation, and sparse geometry, and across consecutive
responses. A real timer task resets the budget; promise continuations do not.
Preparation yields at 1024 primitive steps or the next 64-step check after 2 ms,
leaving headroom for the synchronous atomic commit and publication. This bound
requires final measured slice verification; a single primitive or user estimator
is non-preemptible. Expansion and collapse remain synchronous.

The raw operation's monotonic deadline remains active through preparation, separate
from epoch session expiry. Metadata changes invalidate and close one candidate;
a still-owned response rebases without refetching. No-op identical queries retain
ownership. Tests cover late acceptance across the deadline, source/disposal,
metadata rebasing, consecutive response budgets, and terminal refusal when lease
metadata cannot fit. Throwing ownership guards close their suspended generators;
throwing deadline observers cannot leave empty scheduler jobs.

Built-in sizing now runs during the owned wire copy and charges all retained own
keys, including undefined-valued properties that JSON serialization used to omit.
It rejects over-responseBytes values before finishing the owned copy. The resulting
byte count is reused during admission; custom sizing hooks still execute, including
their reentrancy checks. Structural equality and summary validation also cooperate.
The underlying transport must still bound decoded raw responses before delivery.

Verification:342 core tests, lint, typecheck, build, and API check passed. This is
an implementation checkpoint, not completion: the disjoint current/candidate
metadata allowance audit, final ownership assertions, phase/whole-task timings,
consumer/layout/renderer regressions, and final near-cap evidence remain pending.
The earlier timing JSON is preserved and is not represented as final certification.

## Disjoint staging ownership and accounting

Accounting uses deterministic retained-size estimates, not engine heap measurements.
`W(x)` is `wireBytes(x)`, including every retained own key/undefined value. `C(r)`
is the cache's normal record charge:64 bytes plus UTF-16 record/identity keys,
record-specific metadata, and an address descriptor where present. The same
`cacheRecordMetadata` function computes admission and staging costs.

One incoming success owns a metadata credit before validation creates its ID set.
For a range, the credit is:

```
128 + C(incoming range metadata)
    + sum(C(topology descriptor with metadataBytes = 2 * W(group)))
```

Range metadata is `192 + 264 * entryCount + W(route) + 16 * address.length`.
For a summary, the credit is `128 + C(summary with metadataBytes = 2 * ownedBytes)`.
The credit is itself an external cache record, so its own64-byte cache header and
both fixed key strings are additionally charged. The128 bytes cover its single
owner/release descriptor. Computing the credit walks the owned snapshot; it does
not construct topology or comparison maps. Each incoming group is charged even
on replacement. The credit is exchanged for final records in the same cache
transaction, never released before admission. Refusal preserves old payload and
evidence. A replacement near the metadata ceiling may therefore refuse explicitly;
Retry is required after capacity changes, with no repeated-demand fetch loop.

| Ownership family          | Current retained structures                                                                                                                          | One preparation's structures and lifetime                                                                                                                                                                     | Disjoint source                                                                                                                                                                                                                                                                                  | Peak cardinality                                                                                                                          |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Transport/body            | Raw success values; accepted immutable bodies are charged separately as payload/summary                                                              | One owned deep copy while raw and owned coexist; source descriptors/keys visited during copy                                                                                                                  | Raw ingress leases plus one pre-dispatch owned-copy lease, each capped by responseBytes. Never used for retained index metadata                                                                                                                                                                  | Default three raw bodies plus one owned stage; physical maximum remains four                                                              |
| Range payload views       | Loaded-slot maps, slot wrappers, loaded rank/node array                                                                                              | Validation ID set **or**, later, candidate slot/rank array. Validation finishes before publication builds slots                                                                                               | Existing256 bytes/entry, partitioned128 current and128 candidate. Variable route/address keys use the per-range192+W(route)+16×address allowance                                                                                                                                                 | At most5000 retained entries; one incoming block≤1000 has its full additional credit before indexing                                      |
| Compact range evidence    | Uint32Array sibling offsets and one per-range index header                                                                                           | Replacement offsets; temporary iterable/sort storage occurs after validation and before candidate slot arrays                                                                                                 | Added8 bytes/entry covers current+replacement offsets; temporary iterable/sort storage uses the candidate128-byte slot allowance during that nonoverlapping phase. Added64/range owns the compact index header                                                                                   | 5000 retained offsets plus≤1000 incoming; no historical range indexes                                                                     |
| Cache owner               | Retained record wrappers, cache map and canonical record keys                                                                                        | One cache candidate map, changed-key set, eviction descriptors; a failed successor invalidates its predecessor                                                                                                | C(r)'s64-byte header/key charge; per-kind record metadata owns the referenced descriptor/wrapper storage. No payload slot or ordinal allowance reused here                                                                                                                                       | One current map plus one candidate map; record counts bounded by admitted cache kinds and one credited incoming block                     |
| Topology/current          | ModelGroup descriptors, retention record/group indexes, resident membership, immutable SparseIndex group/branch descriptors, accepted topology array | None of these accepted objects is mutated during preparation                                                                                                                                                  | Current portion of2×W(group); cache-owned record keys remain in C(r), separate from topology-derived keys                                                                                                                                                                                        | 8192 admitted topology nodes globally, including root; fixture5001                                                                        |
| Topology/candidate        | Compatible accepted descriptors are shared                                                                                                           | Retention phase: known/group maps, retained-record map, resident set, records/changed/drop arrays. Geometry phase: retained candidate maps plus sparse group/branch maps, sibling arrays and ancestor scratch | Remaining portion of2×W(group), exclusively one compatible candidate; full incoming C(topology) credit covers new descriptors/keys. Retention scan locals are dropped when its generator returns **before** geometry construction, so these phase maxima are not added as simultaneous histories | Existing topology plus≤1000 credited incoming descriptors before pruning. One active builder and one plan; never two candidate geometries |
| Expansion/global metadata | Expansion set/keys, wanted ranges, request/listener/query/session descriptors                                                                        | One proposed intent and candidate references                                                                                                                                                                  | Existing explicitly charged expansion, viewport, request, listener, query/session records; staging has its own fixed credit record                                                                                                                                                               | Expansion≤2048, demand≤64 blocks, one coalesced pending viewport, bounded scheduler owners                                                |

For the smallest valid one-level descriptor with column `a`, empty-string key,
ordinal/count zero, W(group)=370 bytes: the existing topology envelope is740 bytes,
plus normal cache header/key charges. The fixture descriptor is382–400 bytes
before expansion. These envelopes include serialized field/key padding as well as
fixed reference structures; they are not only the64-byte W header. Shared immutable
body/route objects are not deep-copied into topology maps. Variable identity strings
remain charged through W and C, including escaping and type tags. Candidate storage
uses the maximum of consecutive retention, geometry and view phases, not the sum of
all historical allocations. Engine allocator/GC retention is outside these logical
ownership counters; externally retained old snapshots remain consumer-owned.

Internal ownership assertions verify at most one retention builder/candidate/credit,
and zero after cancellation/source closure. Cancel closes the generator and clears
its plan cell before releasing credit. Guard failures, estimator exceptions,
rebase, validation refusal and disposal all pass through credit release; an obsolete
release cannot remove a successor's reservation. Previously published snapshots keep
their immutable maps. Successful credit exchange adds no permanent metadata charge.

The final preparation phase now yields a real task before atomic commit/publication.
The shared response queue budget carries commit/cleanup time into the next response,
so consecutive sub-budget responses cannot drain indefinitely in one microtask turn.
Loading-intent regressions await the staged publication and retain their original
projection assertions.

## Final verification and remaining timing work

The staged implementation passed356 core tests across17 files (339 remote), core
lint/typecheck, and the prior355-test checkpoint passed build/API checks. Independent
root verification passed layout163/9 files, renderer201/12, public dependency builds,
and both consumer type projects. The original checkout's user diff remains unchanged.
Functional spec review of431c4ffe found no actionable correctness issue; final quality
review and quiet-host timing are still separate gates.

The last localized cache change skips collecting/filtering/sorting all eviction
candidates when the proposed usage already fits. A red-to-green work-bound regression
verifies no sorting on this path; existing pressure/eviction/refusal tests still pass.
This removes both CPU work and a transient candidate array without changing eviction
order under pressure.

Pre-credit sizing does retain one range-address/parent identity and one transient
group descriptor while traversing its cost. It never accumulates incoming descriptors.
The copy traversal's key/original-value arrays are already released before this cost
phase, so its bounded descriptor traversal reuses that owned-stage traversal envelope.
The range is already matched to the charged request route: escaped address/parent
identity scratch is covered by the existing request's4×operation-key-length and
6×serialized-context allowances, measured on canonical/escaped strings rather than
raw key text. New topology record/key ownership is charged by the incoming credit
before allocating comparison or retention indexes. These sequential traversal
allowances are not reused for a second response or retained candidate history.

## Historical repeated diagnostic evidence (not certification)

**Classifier limitation:** this historical series excluded whole commit-bearing turns
from preparation maxima. It remains useful failure evidence, but its observed passes
cannot certify preparation work chained after commits. The corrected classifier and
separate smoke evidence below supersede that classification.

`publication-diagnostic-series.json` contains three independent full-residency runs
for each supported fixture, including raw commit/expansion/toggle samples, per-run
maxima, initial/final public counters, host load and instrumentation details. Each
run asserts5000 resident payloads and5001 topology nodes. The one-shot repeat command
for a quiet-host rerun is:

```sh
REMOTE_PROBE_RUNS=3 node scripts/probe-remote-publication-series.mjs > /tmp/publication-series.json
```

The series prints observed gate results but deliberately does not certify host
quietness. Establish quiet host conditions separately; do not discard failing runs.
The same script can run up to20 independent repetitions. No memory limit, expansion
limit, block fixture or8ms threshold is relaxed.

| Measurement                                               | Supported1000 block fixture | Actual default100 block fixture |
| --------------------------------------------------------- | --------------------------: | ------------------------------: |
| Independent full-residency runs                           |                           3 |                               3 |
| Admission commit samples                                  |                          15 |                             150 |
| Admission commit p95                                      |                     2.902ms |                         4.884ms |
| Complete commit-task p95, including continuations/cleanup |                     4.752ms |                         7.531ms |
| Near-cap expansion p95 (144 samples)                      |                     6.322ms |                         6.878ms |
| Collapse/expand p95 (90 samples)                          |                     6.851ms |                         6.499ms |
| Scheduled preparation task maximum                        |                     2.857ms |                        15.901ms |
| Observed commit-p95 gate (`<=8`)                          |                pass:6.851ms |                    pass:7.531ms |
| Observed scheduled-slice-max gate (`<=8`)                 |                        pass |                        **FAIL** |
| Accepted expansions at metadata boundary                  |                        1750 |                            1687 |
| Final metadata bytes                                      |                   8,388,556 |                       8,388,322 |
| Resident payload bytes                                    |                   3,721,128 |                       3,851,196 |
| Viewport fill wall latency after bootstrap                |                   659–680ms |                     2923–3049ms |

Both fixture groups retain5000 payloads/5001 topology nodes at their final boundary.
The original supported1000 fixture admitted1808 expansions; the compact evidence
charge (8bytes/entry+64/range) accounts for the reduction to1750. The default100
fixture has50 range descriptors instead of five and admits1687. Transient incoming
metadata credit disappears atomically at acceptance and does not change these final
counters. The next expansion is explicitly refused at the unchanged8MiB ceiling.

Provider delay is zero. Provider fixture CPU is measured separately and subtracted
only from the callback or synchronous command containing that exact work. Fill wall
latency includes real task yields and all processing after the viewport request; it
starts after the bootstrap root has been accepted. The commit interval begins at
payload-plan commit and ends in a queued microtask after synchronous validation
evidence/publication. The whole-task metric sums consecutive model callbacks until
the next Timeout/Immediate, including their microtask continuations. Fresh commit
tasks are explicitly tagged and reported separately from preparation tasks. Trivial
callbacks are never pooled into commit p95. Instrumentation overhead is retained.

Default100 preparation maxima were15.901,7.044 and12.831ms across the three runs.
Its synchronous demand processing was16.072,5.229 and4.849ms. The largest default100
commit task was17.305ms; supported1000 toggle maximum was14.652ms. These maxima are
preserved even where the approved commit-p95 gate passes. A commit maximum is not
substituted for the specified p95 rule, and a preparation maximum is not diluted
into a percentile. Host1-minute load ranged roughly7.7–10.6 on10 logical CPUs during
this series. This is not a quiet-host run, and the evidence does not establish whether
the remaining long slices are host pauses or product work. A quiet rerun must meet
both gates; repeated long preparation slices then require profiling their phase.

Functional spec and code-quality reviews through8bac387b found no actionable
correctness issue. **The performance gate remains open, and Task10 must not begin.**
No new integrated browser cadence claim is made by this headless probe. Existing
layout/renderer regressions passed; physical touch/trackpad and integrated browser
cadence remain the previously documented release gates when that integration exists.

## Corrected preparation-segment classifier

An evidence review found that `queue.finally → pump` can start preparation for the
next response in the same real task as a prior commit. Excluding that whole task
could hide a long preparation primitive behind the commit-p95 rule. The probe now
marks commit start with its executing async callback ID and closes the region at
that callback's end, after synchronous evidence/publication. It subtracts only that
measured region (and separately measured fixture CPU) from callback processing.
All other callback work before and after commits accumulates as preparation until
the next real task. No marker-microtask wall interval or whole commit-bearing turn
is subtracted. Full task durations and precise commit samples are both retained.

The corrected series gate uses the maximum of precise commit-region p95, complete
commit-bearing task p95, synchronous expansion and
toggle p95, and maximum preparation accumulation across **all** scheduled turns,
including turns containing commits. The complete commit-task p95 preserves the
prior conservative gate:6ms commit plus6ms preparation in one task still fails,
even though each phase is below8ms. Commit maxima remain diagnostic; this does
not substitute a max-every-callback rule. The probe asserts that all
expected response commits were measured. Five deterministic classifier tests cover
small commit followed by9ms preparation (failure), a12ms isolated commit among100
samples (p95-governed), multiple commits with preparation on both sides, and partial
callback subtraction, and the combined6+6ms task. Root test enumeration includes
this regression suite.

`publication-segment-smoke.json` preserves one independent full-residency run per
fixture after this instrumentation-only correction. It is a classifier smoke check,
not a replacement for the required repeated quiet-host run:

| Fixture | Commit/command p95 gate | Preparation maximum | Observed result                   |
| ------- | ----------------------: | ------------------: | --------------------------------- |
| 1000    |                 8.154ms |             3.560ms | **FAIL**, synchronous command p95 |
| 100     |                 6.839ms |             5.804ms | pass, uncertified                 |

The maximum preparation segments in both smoke runs occurred in turns that also
contained a commit, demonstrating why the former exclusion was invalid. There were
5/50 precise admission commit samples, with p952.140/2.105ms; full task maxima remain
5.001/7.399ms. Host load was about5.8–6.4 on10 logical CPUs. Earlier15.901ms failures
are preserved. Functional product code is unchanged by this correction. **Task9b
remains open pending a valid repeated quiet-host pass for both fixtures.**
