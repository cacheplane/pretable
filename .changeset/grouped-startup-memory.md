---
"@pretable/core": patch
---

Reduce startup memory use for local datasets by sharing immutable empty row metadata and avoiding redundant group tree and aggregate allocations.
