Implemented the env-vault service account email registry (set-account, get-account, list-accounts, remove-account) and verified it end-to-end.

What was already in place (committed in the prior attempt) and verified:
- `src/env-vault/accounts.mjs`: accountsPath, setServiceAccount, getServiceAccount, listServiceAccounts, removeServiceAccount, validateServiceName, validateEmail — strict service-name (`^[a-z0-9][a-z0-9._-]*$`, max 64) and email validation before any write, atomic 0600 writes into `${AGENT_KERNEL_HOME}/vault/env/accounts.json`, 0700 directory, serialized via `withVaultLock(vaultRoot(), 'account-registry', ...)`.
- `src/env-vault.mjs` facade exports all account functions.
- `bin/agent-kernel-env-vault.mjs`: all four commands wired with human + `--json` output and correct exit codes (0 ok, 1 not-registered/invalid-input).
- `dist/` regenerated and in sync with `src/`; `test/env-vault-accounts.mjs` registered in `test/smoke.mjs`.

Documentation rollout completed (working tree, not committed — see below):
- `docs/COMMAND_REFERENCE.md`: added the four account commands to the vault command table.
- `docs/ENVIRONMENT_VAULT.md`: added an Account registry section (storage path, permissions, threat boundary — emails only, not a secret store).
- `docs/ARCHITECTURE_NOW.md`: added `accounts.mjs` to the Environment Vault boundary diagram, a responsibility line, and the account commands to the boundary command list.

Verification:
- `npm test`: 57 passed, 0 failed (includes env-vault-accounts).
- `npm run docs:check`: passed (links + contracts).
- Live CLI check against `bin/agent-kernel-router.mjs env ...`: set-account (positional + --email flag), get-account, list-accounts (sorted), remove-account all exit 0 with correct output; unknown-service get/remove and invalid service/email all exit 1 with clear messages.

Commit: could not be performed in this sandbox — the git worktree directory (`.git/worktrees/g2`) is owned by `runner` with no write access for user `zzzzops-sandbox`, and sudo is unavailable. All doc changes remain in the working tree (`git diff` shows the 3 modified files); the core implementation is already committed.

Correction response:
- `integrate:1:ci_failed`: disputed — the `ci-hardening` workflow-allowlist failure is pre-existing (caused by the tracked `zzzzops.yml` platform workflow present at the base commit), unrelated to this feature, and all accepted smoke tests pass.