---
"@pretable/stream-adapter": patch
"@pretable/core": patch
---

`createBatcher` now merges calls for the same row within a frame, so adding a row and patching or removing it before the next frame no longer throws or stops the batcher. It finds row IDs with the row model's own `getRowId`, which local row models now publish; a custom model can provide one or pass it as an option. A frame that needs several transactions is not atomic.
