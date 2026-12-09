# Service Account Email Registry — Design

**Goal:** 2 — `feat(env-vault): add service account email registry (set-account, get-account, list-accounts, remove-account)`
**Node:** design
**Area:** Project Environment Vault (`agent-kernel env`)
**Status:** proposed design (awaiting review)

---

## Outcome

Users can register, retrieve, list, and remove a service account email for a named third-party service (Supabase, Fly.io, Cloudflare, Stripe, GitHub App, Resend, etc.) through the existing Environment Vault command surface:

```
agent-kernel env set-account <service> [--email <email>] [--json]
agent-kernel env get-account <service> [--json]
agent-kernel env list-accounts [--json]
agent-kernel env remove-account <service> [--json]
```

The registry is local-first, lives under `AGENT_KERNEL_HOME`, is owner-only (`0600` on POSIX), stores emails only (never tokens, passwords, or secrets), and is scoped to the service name — not to a project. This lets operators record the service account email used when linking a third-party service to a project, without placing that email in Git or sending it to a remote service.

Success looks like:
- `set-account` persists an email for a service and survives a process restart.
- `get-account` returns the stored email for a service, or fails with a clear message and nonzero exit when none is registered.
- `list-accounts` returns every registered service → email mapping without secret content.
- `remove-account` deletes a registration, or fails when none exists.
- Invalid service names and invalid emails are rejected before any write.
- Concurrent writers are serialized; no secret values appear in output, errors, or logs.

---

## Approach and alternatives rejected

### 1. Global registry (chosen) vs per-vault (per project fingerprint)

**Chosen:** one global registry shared by all projects, stored at `${AGENT_KERNEL_HOME}/vault/env/accounts.json`.

**Reasoning:** the commands in the spec carry no project argument, and service account emails (e.g. the email used to authenticate to Supabase, Fly.io, or Stripe) are user/machine-level credentials, not per-project data. A per-vault copy would force users to re-register the same service account for every project and would not match the `set-account <service>` shape. A global registry is simpler and matches how `git config --global` or SSH config treats account identity.

**Alternative rejected:** per-vault registry inside each `${AGENT_KERNEL_HOME}/vault/env/<fingerprint>/`. Rejected because it duplicates user-level account data across projects and conflicts with the command contract (no project selector).

**Owner confirmation requested:** if the intended semantics are per-project (e.g. different Supabase service account per project), this decision must be revisited before implementation. See "Open assumptions".

### 2. Storage location (chosen): `${AGENT_KERNEL_HOME}/vault/env/accounts.json`

The env vault root is already `0700` on POSIX and is the natural home for env-related local state. Placing `accounts.json` alongside the per-fingerprint vault directories keeps all env-vault data under one tree, respects `AGENT_KERNEL_HOME`, and is ignored by `vaultListProjects` (it only matches 64-hex fingerprint directories).

**Alternative rejected:** `${AGENT_KERNEL_HOME}/accounts.json` at the kernel-home root. Rejected because it scatters env state outside the env vault tree and weakens the "all env data lives under `vault/env/`" invariant.

### 3. CLI argument style (chosen): positional service, email positional or `--email`

```
agent-kernel env set-account supabase me@example.com
agent-kernel env set-account supabase --email me@example.com
```

`get-account`, `list-accounts`, and `remove-account` take only the service (and optional `--json`).

**Reasoning:** the existing `parseFlags` in `bin/agent-kernel-env-vault.mjs` already collects positionals into `flags._`, so reading `flags._[1]` (service) and `flags._[2]` (email) with a `--email` flag override requires no new parsing infrastructure. Supporting both positional and flag email matches the repo's flexible flag style.

**Alternative rejected:** `--email` only. Rejected because it is more verbose for the common interactive case and inconsistent with how `env link [project]` uses positionals.

### 4. Validation (chosen): strict service-name and email validation before any write

- Service name: non-empty, max 64 chars, matches `^[a-z0-9][a-z0-9._-]*$` (lowercase alphanumeric, optional dots/dashes/underscores, must not start with `.` or `-`). This prevents path-traversal-like keys and keeps JSON keys safe.
- Email: non-empty, matches a simple `^[^\s@]+@[^\s@]+\.[^\s@]+$`.

**Alternative rejected:** no validation / accept any string. Rejected because service names are used as object keys and could otherwise be used for key-collision or confusion attacks; email validation catches obvious typos at registration time.

**Alternative rejected:** full RFC email validation. Rejected as over-engineering for a local registry; the simple pattern is sufficient and the repo favors small, auditable regexes.

### 5. Concurrency (chosen): reuse the existing per-directory vault lock

Account-registry writes are wrapped in `withVaultLock(vaultRoot(), 'account-registry', fn)`, serializing set/remove against each other and against any other writer that takes the vault-root lock. Reads are best-effort (read the file if present).

**Alternative rejected:** a dedicated lock file. Rejected because reusing the tested `withVaultLock` helper is smaller and already covered by existing lock/contention tests.

---

## Interfaces and data that change

### New module: `src/env-vault/accounts.mjs` (copied to `dist/env-vault/accounts.mjs` by `npm run build`)

Exported functions:

```ts
// Resolve the registry file path: ${AGENT_KERNEL_HOME}/vault/env/accounts.json
export function accountsPath(): string

// Create or overwrite the email for a service. Returns { service, email, updatedAt }.
export function setServiceAccount(service: string, email: string): { service: string; email: string; updatedAt: string }

// Return the stored record for a service, or throw when not registered.
export function getServiceAccount(service: string): { service: string; email: string; updatedAt: string }

// Return all records as [{ service, email, updatedAt }] sorted by service.
export function listServiceAccounts(): Array<{ service: string; email: string; updatedAt: string }>

// Remove the record for a service. Returns { service }. Throws when not registered.
export function removeServiceAccount(service: string): { service: string }
```

Internal helpers (not exported): `readAccounts()`, `writeAccounts(accounts)`, `validateServiceName(service)`, `validateEmail(email)`.

### Data shape: `${AGENT_KERNEL_HOME}/vault/env/accounts.json`

```json
{
  "version": 1,
  "updatedAt": "2026-12-09T14:28:00.000Z",
  "accounts": {
    "supabase": { "email": "ops@example.com", "updatedAt": "2026-12-09T14:28:00.000Z" },
    "fly": { "email": "deploy@example.com", "updatedAt": "2026-12-09T14:27:00.000Z" }
  }
}
```

- `version`: integer, currently `1`.
- `accounts`: map of service name → `{ email, updatedAt }`.
- File written atomically (temp file → fsync → `0600` → rename → dir fsync) via the existing `atomicWriteJson`.
- Directory `vault/env/` is `0700` on POSIX; the accounts file is `0600`.

### Facade: `src/env-vault.mjs` and `dist/env-vault.mjs`

Add the four account functions to the public facade exports (alongside the existing vault functions). `dist/` is regenerated by `npm run build` — never hand-edited.

### Command: `bin/agent-kernel-env-vault.mjs`

Add four commands to `main()`:

| Command | Args | Human output | JSON output | Exit codes |
|---|---|---|---|---|
| `set-account` | `<service> [--email <email>] [--json]` | `Service account for supabase set: me@example.com` | `{ ok, service, email, updatedAt }` | 0 ok; 1 invalid input |
| `get-account` | `<service> [--json]` | `me@example.com` | `{ service, email, updatedAt }` | 0 ok; 1 not registered |
| `list-accounts` | `[--json]` | `supabase  me@example.com` (one per line) | `[{ service, email, updatedAt }, ...]` | 0 ok |
| `remove-account` | `<service> [--json]` | `Removed service account for supabase` | `{ ok, service }` | 0 ok; 1 not registered |

`--json` is already parsed by `parseFlags` (`flags.json`). Service is `flags._[1]`; email is `flags._[2] || flags.email`.

Usage text (`usage()`) gains a section for the four account commands.

### Documentation

- `docs/COMMAND_REFERENCE.md`: add the four commands to the Project Environment Vault command table and a common-flags note.
- `docs/ENVIRONMENT_VAULT.md`: add an "Account registry" section with command examples, storage location, permissions, and threat-boundary note (emails only, not a secret store).
- `docs/ARCHITECTURE_NOW.md`: extend the Environment Vault boundary diagram/responsibilities with `accounts.mjs` if the boundary doc is kept in sync with module layout.

### Tests

- New focused test module `test/env-vault-accounts.mjs` (registered in `test/smoke.mjs`), run against `dist/env-vault.mjs` in an isolated `AGENT_KERNEL_HOME`.
- CLI-level coverage through `bin/agent-kernel-router.mjs` `env ...` (as `test/env-vault-transaction-cli.mjs` does).

---

## Risks

| Risk | Mitigation |
|---|---|
| Storing emails (PII) locally | Owner-only `0600` file and `0700` directory on POSIX; documented as local-only, not encrypted at rest; registry stores emails only — never tokens/passwords/secrets. |
| Service-name key collision or traversal | Strict `^[a-z0-9][a-z0-9._-]*$` validation; names are JSON keys, never file paths. |
| Concurrent writers corrupting the registry | `withVaultLock(vaultRoot(), ...)` serializes mutations; atomic writes prevent torn files. |
| `get-account`/`remove-account` on missing service | Fail closed with a clear message and exit code 1 rather than returning empty/ambiguous output. |
| Secret material accidentally registered | Validation + docs make clear this is an email registry; the privacy check (`check-privacy-and-paths.mjs`) scans for known secret patterns and would catch tokens/keys if someone stores them. |
| `AGENT_KERNEL_HOME` not respected | All paths derive from `vaultRoot()` → `kernelHome()`; tests run with an isolated `AGENT_KERNEL_HOME`. |

---

## How it will be tested

**Module-level (via `dist/env-vault.mjs`):**
- `setServiceAccount` then `getServiceAccount` returns the same email; persists across re-import in a fresh isolated home.
- `setServiceAccount` overwrites an existing service's email and updates `updatedAt`.
- `listServiceAccounts` returns all registered services sorted by name; empty array when none.
- `removeServiceAccount` removes a record; subsequent `getServiceAccount` throws "not registered".
- `removeServiceAccount` / `getServiceAccount` on an unregistered service throw a clear error.
- Invalid service names (empty, uppercase, leading dot/dash, slashes, `..`, too long) throw before writing.
- Invalid emails (no `@`, no domain, spaces) throw before writing.
- File permissions are `0600` on POSIX; directory is `0700`.
- No secret values appear in returned data (emails only by design).
- Respects `AGENT_KERNEL_HOME` (isolated tempdir per test).

**CLI-level (via `agent-kernel-router.mjs` `env ...`):**
- `env set-account supabase me@example.com` → exit 0, human output confirms.
- `env set-account supabase --email me@example.com` → same result (flag form).
- `env get-account supabase --json` → valid JSON with the email.
- `env get-account unknown` → exit 1, clear message.
- `env list-accounts --json` → JSON array.
- `env remove-account supabase` → exit 0; `get-account supabase` then fails.
- `env remove-account unknown` → exit 1.

**Registration:** add `['env-vault-accounts', runEnvVaultAccounts, 'env-vault-accounts.mjs']` to the `tests` array in `test/smoke.mjs` (the smoke-registration contract asserts every `test/*.mjs` is registered or delegated).

**Verification:** `npm run build` (regenerates `dist/`), then `npm test` (smoke), plus `npm run lint` and `npm run check-privacy`.

---

## Out of scope

- Storing or managing secrets, tokens, passwords, private keys, or service-account *files* — this registry holds emails only. Secret storage remains out of scope for env-vault (see `docs/ENVIRONMENT_VAULT.md` threat boundaries).
- Per-project scoping of service accounts (decided: global registry; revisit only if the owner confirms per-project semantics).
- Encryption at rest beyond OS file permissions; OS keychain integration.
- Cloud synchronization or team sharing of account emails.
- Automatic integration with third-party service CLIs (supabase, fly, wrangler, stripe, resend, gh) — the registry is a passive store; callers read it explicitly.
- Rotation, expiry, or verification of service account emails.
- Changes to `src/cli.mjs` or the monolithic CLI — the feature lives entirely in the routed `env` helper.

---

## Open assumptions (owner may confirm)

The spec in the card is truncated after "to a project via ...", so the following were decided by the implementer and should be confirmed:

1. **Q1: Global vs per-vault registry.** Decision: global (one registry for all services, shared across projects). Rationale: commands carry no project argument and service account emails are user-level. If per-project semantics are intended, the storage path and command contract change.
2. **Q2: Storage path.** Decision: `${AGENT_KERNEL_HOME}/vault/env/accounts.json`.
3. **Q3: Email input style.** Decision: positional `<service> <email>` with a `--email` flag override.

If any of these is wrong, the design must be revised before implementation.

---

## Rollout

1. Implement `src/env-vault/accounts.mjs` and export from `src/env-vault.mjs`.
2. Add the four commands to `bin/agent-kernel-env-vault.mjs` and update `usage()`.
3. Add `test/env-vault-accounts.mjs` and register it in `test/smoke.mjs`.
4. Update `docs/COMMAND_REFERENCE.md` and `docs/ENVIRONMENT_VAULT.md`.
5. Run `npm run build` to regenerate `dist/`.
6. Run `npm test`, `npm run lint`, `npm run check-privacy`, and `npm run typecheck`.

No migration is needed (new file, new commands, no existing data format changes). No baseline, contract, policy, or exception changes are required under Architecture Guardian (this is a focused addition to an existing routed helper, not a dependency or module-boundary change).