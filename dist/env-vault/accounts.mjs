import fs from 'node:fs';
import path from 'node:path';
import { vaultRoot, nowIso } from './common.mjs';
import { atomicWriteJson, withVaultLock } from './storage.mjs';

const SERVICE_NAME_REGEX = /^[a-z0-9][a-z0-9._-]*$/u;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;
const MAX_SERVICE_NAME_LENGTH = 64;
const REGISTRY_VERSION = 1;

export function accountsPath() {
  return path.join(vaultRoot(), 'accounts.json');
}

function readAccounts() {
  const filePath = accountsPath();
  try {
    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      return { version: REGISTRY_VERSION, updatedAt: nowIso(), accounts: {} };
    }
    const accounts = data.accounts && typeof data.accounts === 'object' && !Array.isArray(data.accounts)
      ? data.accounts
      : {};
    return {
      version: Number.isInteger(data.version) ? data.version : REGISTRY_VERSION,
      updatedAt: data.updatedAt || nowIso(),
      accounts
    };
  } catch (error) {
    if (error.code === 'ENOENT') {
      return { version: REGISTRY_VERSION, updatedAt: nowIso(), accounts: {} };
    }
    throw error;
  }
}

function writeAccounts(accounts) {
  const filePath = accountsPath();
  const directory = path.dirname(filePath);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  if (process.platform !== 'win32') fs.chmodSync(directory, 0o700);
  atomicWriteJson(filePath, accounts);
}

export function validateServiceName(service) {
  const name = String(service || '').trim();
  if (!name) throw new Error('Service name is required');
  if (name.length > MAX_SERVICE_NAME_LENGTH) {
    throw new Error(`Service name must be at most ${MAX_SERVICE_NAME_LENGTH} characters`);
  }
  if (!SERVICE_NAME_REGEX.test(name)) {
    throw new Error(
      'Service name must match ^[a-z0-9][a-z0-9._-]*$ (lowercase alphanumeric, dots, dashes, underscores)'
    );
  }
  return name;
}

export function validateEmail(email) {
  const value = String(email || '').trim();
  if (!value) throw new Error('Email is required');
  if (!EMAIL_REGEX.test(value)) {
    throw new Error('Email must be a valid address (user@domain.tld)');
  }
  return value;
}

export function setServiceAccount(service, email) {
  const validatedService = validateServiceName(service);
  const validatedEmail = validateEmail(email);
  const updatedAt = nowIso();

  return withVaultLock(vaultRoot(), 'account-registry', () => {
    const data = readAccounts();
    data.accounts[validatedService] = { email: validatedEmail, updatedAt };
    data.updatedAt = updatedAt;
    writeAccounts(data);
    return { service: validatedService, email: validatedEmail, updatedAt };
  });
}

export function getServiceAccount(service) {
  const validatedService = validateServiceName(service);
  const data = readAccounts();
  const record = data.accounts[validatedService];
  if (!record) {
    throw new Error(`No service account registered for ${validatedService}`);
  }
  return { service: validatedService, email: record.email, updatedAt: record.updatedAt };
}

export function listServiceAccounts() {
  const data = readAccounts();
  return Object.entries(data.accounts || {})
    .map(([service, record]) => ({
      service,
      email: record.email,
      updatedAt: record.updatedAt
    }))
    .sort((a, b) => a.service.localeCompare(b.service));
}

export function removeServiceAccount(service) {
  const validatedService = validateServiceName(service);
  const updatedAt = nowIso();

  return withVaultLock(vaultRoot(), 'account-registry', () => {
    const data = readAccounts();
    if (!data.accounts[validatedService]) {
      throw new Error(`No service account registered for ${validatedService}`);
    }
    delete data.accounts[validatedService];
    data.updatedAt = updatedAt;
    writeAccounts(data);
    return { service: validatedService };
  });
}
