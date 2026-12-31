import { describe, expect, it } from 'vitest';
import { hasSqlite } from './testDb.js';
import { openShop } from './testShop.js';
import { createEngine } from './engine.js';
import { emptyShop, sameAsServer } from './testReplay.js';
import server from './server-stations.json';

describe.skipIf(!hasSqlite)('OFFA16c kitchen stations and calling a token', () => {
  it("gives the server's answer to every step, wrong entries too", async () => {
    sameAsServer(await emptyShop('2026-12-29T06:00:00Z'), server.steps);
  });

  it('a shop that already sells gets the station columns', async () => {
    const shop = await openShop();
    shop.db.run('DROP TABLE station');
    shop.db.run('ALTER TABLE item DROP COLUMN station_id');
    ['station_id', 'station'].forEach((c) => shop.db.run(`ALTER TABLE order_item DROP COLUMN ${c}`));
    const again = createEngine(shop.db, { clock: () => shop.clock.now });
    expect(again.handle({ url: '/api/stations' }).body).toEqual([]);
    expect(again.handle({ method: 'POST', url: '/api/orders', body: { orderType: 'Takeaway', items: [{ menuItemId: shop.chai.id, quantity: 1 }] } }).status).toBe(200);
  });
});
