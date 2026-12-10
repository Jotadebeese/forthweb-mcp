# AGENTS.md

Verify changes with:
- `npm run typecheck` (`tsc --noEmit`)
- `npm run build` (`tsup`)
- `node --test tests/*.test.mjs`

Invariants:
- Never write to `stdout` (`console.log`) in `src/` — `stdio` transport uses `stdout` exclusively for JSON-RPC. Use `src/lib/logger.ts` (`process.stderr`).
- Keep `package.json` `mcpName` synced with `server.json` `name` and version synced across `package.json` and `server.json`.
