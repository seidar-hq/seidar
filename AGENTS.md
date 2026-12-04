# Agent Instructions — Seidar

Read `HANDOFF.md` for full architecture, protocol facts, local dev commands, and production layout.

## Non-Negotiable Rules

1. **Always commit completed work and push to `origin/main`.**
   - Message style: `area: summary`.
   - Before committing, check `git status` and make sure no secrets, build artifacts, or temporary screenshots are staged.
   - If a corepack `packageManager` line appears in the root `package.json`, revert it before committing.
2. **NEVER deploy live until the owner explicitly says we are ready.**
   - Do **not** run `wrangler deploy`, `wrangler pages deploy`, or mainnet contract deployments unless explicitly instructed to deploy.
   - Pushing to `origin/main` is expected; live deployment is strictly manual and gated on owner approval.
3. **No "Cropr" text anywhere.** Everything is Seidar.
4. **Never commit secrets.** Ignored files include `.env*.local`, `services/api/.dev.vars`, `services/api/.cache/`, `apps/app/work.md`, and `.wrangler/`.
5. **Do not modify `C:\Users\Admin\Code\real_seidar`.** It is a read-only logic reference.
6. **Live data only** — no mocks and no dead-end buttons.
7. **Cloudflare Workers safety**: Never share a pending promise or module-level busy flag across requests without an expiry; keep Postgres (`runSchema`) and D1 (`SQLITE_SCHEMA`) in `services/api/src/db.ts` in sync.
8. **Give straight answers** when something isn't done or doesn't work; report gaps as prominently as successes.
