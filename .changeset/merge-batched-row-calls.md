---
"@pretable/stream-adapter": patch
---

`createBatcher` now merges calls for the same row within a frame, so adding a row and patching or removing it before the next frame no longer throws or stops the batcher. Rows whose key is not `id` can pass `getRowId` as an option.
