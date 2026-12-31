---
"@pretable/core": patch
---

Reduce allocation during local row indexing by consolidating the private state of temporary trees and hash maps. This cuts the work of creating and freezing indexes for datasets with many groups.
