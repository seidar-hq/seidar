## Summary

<!-- Describe the changes in this PR and why they are needed. -->

## Verification

- [ ] Typecheck passes (`tsc --noEmit`)
- [ ] Tests / lint pass for affected workspaces
- [ ] Checked for no secrets (`.env*.local`, `.dev.vars`, `.wrangler/`), no build artifacts, no `"Cropr"` text
- [ ] Postgres (`runSchema`) and D1 (`SQLITE_SCHEMA`) schemas kept in sync (if DB changed)
