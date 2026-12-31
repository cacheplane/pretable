---
"@pretable/core": minor
---

Add `prepareLocalRowModel` for large local datasets. Flat and grouped models can now yield during initialization, report progress by phase and accept cancellation before publishing the first snapshot. Existing synchronous initialization is unchanged.
