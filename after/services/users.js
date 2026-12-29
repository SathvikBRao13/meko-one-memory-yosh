const crypto = require('node:crypto');

const users = [];

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function isValidEmail(value) {
  return isNonEmptyString(value) && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function validateUserPayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, error: 'Invalid request payload' };
  }
  const { name, email } = payload;
  if (!isNonEmptyString(name) || !isValidEmail(email)) {
    return { ok: false, error: 'Invalid request payload' };
  }
  // Strict: only allow known fields
  const allowed = ['name', 'email'];
  const keys = Object.keys(payload);
  if (keys.some((k) => !allowed.includes(k))) {
    return { ok: false, error: 'Invalid request payload' };
  }
  return { ok: true, value: { name: name.trim(), email: email.trim() } };
}

function createUser(payload) {
  const validated = validateUserPayload(payload);
  if (!validated.ok) {
    return { ok: false, code: 'VALIDATION_ERROR', error: validated.error };
  }
  const user = { id: crypto.randomUUID(), ...validated.value };
  users.push(user);
  return { ok: true, data: user };
}

function getUserById(id) {
  if (!isNonEmptyString(id)) {
    return { ok: false, status: 400, code: 'VALIDATION_ERROR', error: 'Invalid user id' };
  }
  const user = users.find((u) => u.id === id.trim());
  if (!user) {
    return { ok: false, status: 404, code: 'NOT_FOUND', error: 'User not found' };
  }
  return { ok: true, data: user };
}

module.exports = { createUser, getUserById, _resetForTest: () => { users.length = 0; } };
