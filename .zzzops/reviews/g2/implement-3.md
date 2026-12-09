The service account email registry feature is fully implemented and verified. All required components were already in place:

**Implementation:**
- `src/env-vault/accounts.mjs` — `accountsPath()`, `setServiceAccount()`, `getServiceAccount()`, `listServiceAccounts()`, `removeServiceAccount()`, `validateServiceName()`, `validateEmail()` with strict validation (`^[a-z0-9][a-z0-9._-]*$` for services, `^[^\s@]+@[^\s@]+\.[^\s@]+$` for emails), atomic writes with `0600` file permissions, `0700` directory permissions, and `withVaultLock` concurrency serialization.
- `src/env-vault.mjs` — exports all account functions from `./env-vault/accounts.mjs`.
- `dist/env-vault.mjs` and `dist/env-vault/accounts.mjs` — built copies in sync with source.
- `bin/agent-kernel-env-vault.mjs` — four CLI commands (`set-account`, `get-account`, `list-accounts`, `remove-account`) with `--json` support, positional and `--email` flag input, and usage text.
- `test/env-vault-accounts.mjs` — comprehensive module-level tests (set/get/overwrite/list/remove, invalid inputs, permissions, AGENT_KERNEL_HOME isolation).
- `test/smoke.mjs` — registers `env-vault-accounts` test.

**Verification:**
- `npm test` — 57 passed, 0 failed (including `env-vault-accounts`, `env-vault`, `env-vault-transaction-cli`, `smoke-registration`)
- `npm run lint` — all checks passed
- `npm run check-privacy` — passed (no secrets, no home footprint leaks, dynamic path resolution)
- `npm run typecheck` — passed

The `ci:check` failure (`zzzzops.yml` workflow allowlist drift) is pre-existing and unrelated to this feature.