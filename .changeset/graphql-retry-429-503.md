---
'tinacms': minor
---

Retry GraphQL requests that get a 429 or 503 response, in both the site client and the editor client. Each request makes up to 3 attempts with exponential back-off and honours `Retry-After`. Mutations are retried on 429 only.
