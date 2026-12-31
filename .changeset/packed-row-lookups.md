---
"@pretable/core": patch
---

Reduce memory use in local datasets by packing row ID lookups for source order and parent groups into shared buckets. Row order and group selection behavior stay the same.
