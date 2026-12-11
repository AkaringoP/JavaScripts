import {applyD1Migrations} from 'cloudflare:test';
import {env} from 'cloudflare:workers';
import {describe, expect, it} from 'vitest';

describe('migrations', () => {
  it('rebuilds events and auth_events without AUTOINCREMENT, keeping the rows', async () => {
    const db = env.MIGRATION_DB;
    await applyD1Migrations(db, env.TEST_MIGRATIONS.slice(0, 1));
    await db.batch([
      db.prepare(
        "INSERT INTO events (post_id, tag, slot, action, cause, user_id, mark_user_id, mark_created_at, created_at) VALUES (1, 'a', 'community', 'add', 'user', 20, 20, 5, 5), (1, 'a', 'community', 'remove', 'user', 21, 20, 5, 6)",
      ),
      db.prepare(
        "INSERT INTO auth_events (user_id, outcome, ip_hash, created_at) VALUES (20, 'ok', 'h', 7)",
      ),
      db.prepare(
        "INSERT INTO important_tags VALUES (1, 'b', 'uploader', 10, 8)",
      ),
    ]);

    await applyD1Migrations(db, env.TEST_MIGRATIONS);

    const {results: events} = await db
      .prepare('SELECT id, tag, action, user_id FROM events ORDER BY id')
      .all();
    expect(events).toEqual([
      {id: 1, tag: 'a', action: 'add', user_id: 20},
      {id: 2, tag: 'a', action: 'remove', user_id: 21},
    ]);
    const next = await db
      .prepare(
        "INSERT INTO events (post_id, tag, slot, action, cause, user_id, mark_user_id, mark_created_at, created_at) VALUES (1, 'c', 'community', 'add', 'user', 20, 20, 9, 9) RETURNING id",
      )
      .first<{id: number}>();
    expect(next?.id).toBe(3);
    expect(
      await db.prepare('SELECT user_id, outcome FROM auth_events').all(),
    ).toMatchObject({results: [{user_id: 20, outcome: 'ok'}]});
    expect(
      (await db.prepare('SELECT COUNT(*) AS n FROM important_tags').first())?.n,
    ).toBe(1);

    const {results: schema} = await db
      .prepare(
        "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name != 'd1_migrations' ORDER BY name",
      )
      .all<{type: string; name: string; sql: string}>();
    expect(schema.some(s => /AUTOINCREMENT/i.test(s.sql ?? ''))).toBe(false);
    expect(schema.map(s => s.name).sort()).toEqual([
      'auth_events',
      'auth_events_ip',
      'auth_events_net',
      'blocks',
      'events',
      'events_post',
      'events_user',
      'important_tags',
      'request_counts',
      'settings',
    ]);
  });
});
