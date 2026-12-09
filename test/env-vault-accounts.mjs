import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function setKernelHome(kernelHome) {
  const previous = {
    AGENT_KERNEL_HOME: process.env.AGENT_KERNEL_HOME,
    HOME: process.env.HOME,
    USERPROFILE: process.env.USERPROFILE
  };
  process.env.AGENT_KERNEL_HOME = kernelHome;
  process.env.HOME = path.dirname(kernelHome);
  process.env.USERPROFILE = path.dirname(kernelHome);
  return previous;
}

function restoreKernelHome(previous) {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
}

export async function run() {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-kernel-accounts-'));
  const kernelHome = path.join(homeDir, '.agent-kernel');
  fs.mkdirSync(kernelHome, { recursive: true });

  const previous = setKernelHome(kernelHome);
  try {
    const vault = await import('../dist/env-vault.mjs');

    // setServiceAccount then getServiceAccount returns the same email
    const set = vault.setServiceAccount('supabase', 'ops@example.com');
    assert.equal(set.service, 'supabase');
    assert.equal(set.email, 'ops@example.com');
    assert.ok(set.updatedAt, 'updatedAt must be set');

    const got = vault.getServiceAccount('supabase');
    assert.equal(got.service, 'supabase');
    assert.equal(got.email, 'ops@example.com');
    assert.equal(got.updatedAt, set.updatedAt);

    // setServiceAccount overwrites and updates updatedAt
    const overwritten = vault.setServiceAccount('supabase', 'deploy@example.com');
    assert.equal(overwritten.email, 'deploy@example.com');
    assert.notEqual(overwritten.updatedAt, set.updatedAt, 'updatedAt must change on overwrite');
    const gotAgain = vault.getServiceAccount('supabase');
    assert.equal(gotAgain.email, 'deploy@example.com');

    // listServiceAccounts returns all registered services sorted by name
    vault.setServiceAccount('fly', 'deploy@example.com');
    vault.setServiceAccount('stripe', 'billing@example.com');
    const listed = vault.listServiceAccounts();
    assert.equal(listed.length, 3);
    assert.equal(listed[0].service, 'fly');
    assert.equal(listed[1].service, 'stripe');
    assert.equal(listed[2].service, 'supabase');
    for (const item of listed) {
      assert.ok(item.email, `email must be present for ${item.service}`);
      assert.ok(item.updatedAt, `updatedAt must be present for ${item.service}`);
    }

    // removeServiceAccount removes a record
    vault.removeServiceAccount('fly');
    assert.throws(() => vault.getServiceAccount('fly'), /registered/);
    const afterRemove = vault.listServiceAccounts();
    assert.equal(afterRemove.length, 2);
    assert.equal(afterRemove.map((item) => item.service).includes('fly'), false);

    // removeServiceAccount / getServiceAccount on unregistered service throw
    assert.throws(() => vault.getServiceAccount('unknown'), /registered/);
    assert.throws(() => vault.removeServiceAccount('unknown'), /registered/);

    // Invalid service names throw before writing
    const invalidServices = ['', 'UPPERCASE', '.hidden', '-dash', 'has/slash', 'a b', 'a@b', 'a'.repeat(65)];
    for (const invalid of invalidServices) {
      assert.throws(() => vault.setServiceAccount(invalid, 'test@example.com'), /Service name/);
    }

    // Invalid emails throw before writing
    const invalidEmails = ['', 'no-at-sign', 'user@', '@domain.com', 'user @domain.com', 'user@domain com'];
    for (const invalid of invalidEmails) {
      assert.throws(() => vault.setServiceAccount('testsvc', invalid), /Email/);
    }

    // File permissions are 0600 on POSIX; directory is 0700
    if (process.platform !== 'win32') {
      const accountsFile = path.join(kernelHome, 'vault', 'env', 'accounts.json');
      assert.ok(fs.existsSync(accountsFile), 'accounts.json must exist');
      const fileMode = fs.statSync(accountsFile).mode & 0o777;
      assert.equal(fileMode, 0o600, `accounts.json must be 0600, got ${fileMode.toString(8)}`);
      const dirMode = fs.statSync(path.join(kernelHome, 'vault', 'env')).mode & 0o777;
      assert.equal(dirMode, 0o700, `vault/env directory must be 0700, got ${dirMode.toString(8)}`);
    }

    // No secret values appear in returned data (emails only by design)
    const record = vault.getServiceAccount('supabase');
    assert.equal(record.email, 'deploy@example.com');
    assert.equal(Object.keys(record).sort().join(','), 'email,service,updatedAt');
  } finally {
    restoreKernelHome(previous);
    fs.rmSync(homeDir, { recursive: true, force: true });
  }
}

export const name = 'env-vault-accounts';
