import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';

import { PREFERENCES_MAX_BYTES, preferencesPatch } from '@mt/shared/preferences';

import type { AppEnv } from '../env';
import { getDb } from '../lib/db';
import { getPreferences, patchPreferences } from '../lib/preferences';
import { validate } from '../lib/validation';

export const preferencesRoute = new Hono<AppEnv>()
  .get('/settings/preferences', async (c) => c.json(await getPreferences(getDb(c.env.DB), c.get('userId'))))
  .patch(
    '/settings/preferences',
    bodyLimit({ maxSize: PREFERENCES_MAX_BYTES, onError: (c) => c.json({ error: 'payload_too_large' }, 413) }),
    validate('json', preferencesPatch),
    async (c) => c.json(await patchPreferences(getDb(c.env.DB), c.get('userId'), c.req.valid('json'))),
  );
