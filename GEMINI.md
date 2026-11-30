# Madhav Dairy ERP — Database & Supabase Safety Rules

## Mandatory Database Verification Rule

- **Always match `.env` before running SQL:** Before executing ANY SQL query, migration, or database modification via a Supabase MCP server, ALWAYS call `get_project_url` first and verify that it **exactly matches** `VITE_SUPABASE_URL` in [`.env`](./.env).
- **Stop immediately on mismatch:** If the active Supabase MCP server URL does **not** match `VITE_SUPABASE_URL` in `.env`, **DO NOT execute any SQL or migration**. Report the mismatch to the user immediately and stop.
- **No cross-project contamination:** This workspace is strictly for **Madhav Dairy ERP**. Never run migrations or schema changes from other projects against this database.
- **Destructive operations:** Always require explicit user confirmation before executing destructive database operations (`DELETE`, `DROP`, `TRUNCATE`, or data resets).
- **MCP scoping:** When configuring multiple Supabase accounts in `~/.gemini/config/mcp_config.json`, pin this workspace's Supabase server with `?project_ref=<PROJECT_REF>` matching `.env` (for example, `supabase-madhav-dairy`).
