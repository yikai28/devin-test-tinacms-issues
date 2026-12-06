---
'create-tina-app': minor
---

Add `-y` / `--yes` flag to `create-tina-app` so non-interactive runs take default values for all unspecified prompts (package manager, project name, template, and theme). When stdin is not a TTY or `CI` is set, prompts also fall back to defaults and log a human-readable line for each defaulted value instead of exiting silently without scaffolding.
