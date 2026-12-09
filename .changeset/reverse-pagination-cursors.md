---
'@tinacms/graphql': minor
'tinacms': patch
---

Fix backward pagination cursors. With `last`, `startCursor` now points at the earliest edge in sort order and `endCursor` at the latest, so paging with `before: startCursor` no longer repeats items. Edges are still returned newest-first. If you page backward with `before: endCursor`, switch to `startCursor`. The admin's descending collection list now pages from the cursor of the last edge it received, so it works with content APIs on either side of this change.
