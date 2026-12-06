---
'@tinacms/mdx': patch
---

Fix MDX shortcode parsing so that several block shortcodes of the same template in one document parse as separate nodes instead of merging into the first one. Closing tags without a space before `/` (e.g. `{{</alert>}}`) are now recognised, and `match.start`, `match.end` and `match.name` are matched literally.
