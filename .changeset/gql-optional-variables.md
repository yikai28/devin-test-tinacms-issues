---
'@tinacms/datalayer': patch
---

`TinaNodeBackend`'s `/gql` route now accepts requests without `variables` (defaulting to `{}`), responds with `500` and a GraphQL-style `errors` body when the database request fails instead of leaving the connection open, and sets `Content-Type: application/json` on its responses.
