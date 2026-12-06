#!/usr/bin/env node
// Seeds a named local user with the sample ledger, for development and the screenshot script.
//
//   pnpm -F @mt/api seed:sample [--email demo@example.com] [--name demo] [--password <password>] [--url http://localhost:5173]
//
// The app must be running (`pnpm -F @mt/web dev`) with ENABLE_DEV_SEED=true in apps/api/.dev.vars, and the origin of
// --url must be in TRUSTED_ORIGINS. --id-salt makes the row ids repeat (one ledger per salt in a database). --name is the display name (default: the part of the email before the @). --today YYYY-MM-DD fixes the day the history counts back from (default: the real
// day), so a run can be repeated exactly. The user is signed up, or signed in when the email is already taken. The API
// answers 404 on a deployed host, so this never writes to a remote database.

import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    email: { type: 'string', default: 'demo@example.com' },
    name: { type: 'string' },
    password: { type: 'string', default: 'correct horse battery' },
    url: { type: 'string', default: 'http://localhost:5173' },
    today: { type: 'string' },
    'id-salt': { type: 'string' },
  },
  allowPositionals: false,
});

const origin = new URL(values.url).origin;
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname)) {
  console.error(`Refusing to seed ${origin}: the sample data is for a local app only.`);
  process.exit(1);
}

async function call(path, body, cookie) {
  const response = await fetch(`${origin}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin, ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
  });
  return { response, text: await response.text() };
}

const cookieOf = (response) =>
  response.headers
    .getSetCookie()
    .map((entry) => entry.split(';')[0])
    .join('; ');

let session = await call('/api/auth/sign-up/email', {
  email: values.email,
  password: values.password,
  name: values.name ?? values.email.split('@')[0],
});
if (!session.response.ok) {
  session = await call('/api/auth/sign-in/email', { email: values.email, password: values.password });
}
if (!session.response.ok) {
  console.error(`Could not sign ${values.email} up or in (${session.response.status}): ${session.text}`);
  process.exit(1);
}

const started = performance.now();
const seeded = await call(
  '/api/dev/sample-data',
  { ...(values.today && { today: values.today }), ...(values['id-salt'] && { idSalt: values['id-salt'] }) },
  cookieOf(session.response),
);
const seconds = ((performance.now() - started) / 1000).toFixed(1);
if (seeded.response.status === 404) {
  console.error('The API answered 404: set ENABLE_DEV_SEED=true in apps/api/.dev.vars and restart it.');
  process.exit(1);
}
if (seeded.response.status === 409) {
  console.error(`${values.email} already has accounts or transactions; use another --email or a fresh local database.`);
  process.exit(1);
}
if (!seeded.response.ok) {
  console.error(`Seeding failed (${seeded.response.status}): ${seeded.text}`);
  process.exit(1);
}
console.log(`Seeded ${values.email} in ${seconds} s. Sign in at ${origin}/login with the password you passed.`);
