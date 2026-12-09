---
'@tinacms/schema-tools': minor
'@tinacms/graphql': minor
'tinacms': minor
---

Add `ui.allowedActions.deleteWhenReferenced` to collections. When it is `false`, deleting a document that other documents still reference is refused, and the error says how many documents reference it. This includes references inside rich text. The admin's delete dialog explains why and disables the Delete button. The default (`true`) still clears the references and deletes the document.
