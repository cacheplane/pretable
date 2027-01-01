---
"@pretable/core": patch
---

Reduce allocations during grouped row model startup by using a bounded cache to share immutable group paths across rows.
