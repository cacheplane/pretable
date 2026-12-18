---
"@pretable/core": minor
---

Pass an `exportAdapter` to `createRemoteModel` to export all matching leaf rows
from the accepted server result, including collapsed and unloaded groups.
Use `model.exportJob` to track, cancel or download a CSV. Refreshing the grid
preserves the job's original version.
