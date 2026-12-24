import { openNodeDatabase } from '../../test/nodeDatabase';
import { MIGRATIONS, migrate } from './database';

it('brings a phone on the first version up to date: fill-ups kept, papers asked for', async () => {
  const db = openNodeDatabase();
  await db.execAsync(MIGRATIONS[0]!);
  await db.execAsync('PRAGMA user_version = 1');
  await db.execAsync(`
    INSERT INTO fuel_logs (id, vehicle_id, date, odometer, quantity, price, total_cost, dirty)
      VALUES ('f', 'v', '2026-12-01', 1, 1, 1, 1, 1);
    INSERT INTO meta VALUES ('cursor', '42'), ('last_synced_at', '2026-12-01');
  `);

  await migrate(db);

  expect(await db.getAllAsync('SELECT id FROM fuel_logs', [])).toHaveLength(1);
  // The feed starts over, or it would never name the papers it has already passed.
  expect(await db.getAllAsync('SELECT key FROM meta', [])).toEqual([{ key: 'last_synced_at' }]);
  expect(await db.getAllAsync('SELECT * FROM papers', [])).toEqual([]);
});

it('asks a phone that already has papers for its reminders', async () => {
  const db = openNodeDatabase();
  await db.execAsync(MIGRATIONS[0]! + MIGRATIONS[1]!);
  await db.execAsync('PRAGMA user_version = 2');
  await db.execAsync(`
    INSERT INTO papers (id, vehicle_id, kind, details, dirty) VALUES ('p', 'v', 'puc', '{}', 1);
    INSERT INTO meta VALUES ('cursor', '42');
  `);

  await migrate(db);

  expect(await db.getAllAsync('SELECT id FROM papers', [])).toHaveLength(1);
  expect(await db.getAllAsync('SELECT * FROM reminders', [])).toEqual([]);
  expect(await db.getAllAsync('SELECT key FROM meta', [])).toEqual([]);
});
