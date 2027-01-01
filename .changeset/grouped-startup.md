---
"@pretable/core": patch
---

Reduce allocations during local row model startup by sharing immutable group paths and using a temporary bitset to check dense numeric row IDs during cooperative preparation.
