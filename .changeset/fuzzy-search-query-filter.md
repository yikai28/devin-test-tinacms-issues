---
'@tinacms/search': patch
---

`FuzzySearchWrapper.query` accepts a `filter` option: extra AND-clause terms such as `_collection:post` that are appended after fuzzy expansion and never fuzzy-expanded. Without `filter` the query is unchanged.
