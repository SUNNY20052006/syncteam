# Workspace instructions

- Keep all project files, dependencies, caches, tools, databases, browser test profiles, and temporary outputs inside `D:\SyncTeam`. Do not install globally or use other locations on C: or D: for project storage.
- Initialize PowerShell commands with `. .\scripts\env.ps1`; use the portable Node/npm runtime under `.tools`.
- The source PRD is `SyncTeam-PRD.md`. Preserve it. Prioritize functional P0 work and real backend behavior over placeholder UI.
- The app uses npm workspaces, React 18/Konva, Express, native ws, Yjs V2, MongoDB, and optional Redis. Shared protocol/model logic lives in `packages/shared`.
- Do not acknowledge updates before durable MongoDB journal writes. Do not prune update logs by sequence cutoff without a fenced transactional compaction design.
- Keep local undo separate from remote origins. Preserve Y.Text character-level editing and local IndexedDB recovery.
- Run the relevant tests, typecheck, lint, and builds. Run local-network tests with the necessary executor permissions rather than mistaking sandbox EACCES for an application failure.
- Docker is not installed and has not been used. Do not run it until its own daemon/image/cache storage complies with the workspace restriction.
- Report current limitations honestly; never copy the PRD's target metrics into results without measurement. Update `docs/implementation.md` and `docs/verification.md` when behavior or validation changes.
