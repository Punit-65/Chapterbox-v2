// CloudPlace against a pretend Supabase that behaves like supabase/web.sql's table and save_store().
import { describe, expect, it } from 'vitest';
import { emptyStore, type Store } from '@/lib/model';
import { CloudPlace } from '@/lib/sync';

function fakeSupabase() {
  const db = { data: {} as unknown, version: 0, exists: false };
  const sb = {
    db,
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => ({ data: db.exists ? { data: JSON.parse(JSON.stringify(db.data)), version: db.version } : null, error: null }),
        }),
      }),
    }),
    rpc: async (_: string, { p_data, p_version }: { p_data: unknown; p_version: number }) => {
      db.exists = true;
      if (p_version !== db.version) return { data: -1, error: null };
      db.data = JSON.parse(JSON.stringify(p_data));
      db.version++;
      return { data: db.version, error: null };
    },
  };
  return sb;
}

describe('saving to your account', () => {
  it('starts empty, saves, and loads the same data on another device', async () => {
    const sb = fakeSupabase();
    const a = new CloudPlace(sb as never, 'u1');
    const s = await a.load();
    expect(s.videos).toEqual([]);
    s.courses.push({ id: 'PL1', title: 'One', order: [] });
    await a.save(s);
    const b = await new CloudPlace(sb as never, 'u1').load();
    expect(b.courses.map((c) => c.id)).toEqual(['PL1']);
  });

  it('when another device saved first, brings its changes in instead of overwriting them', async () => {
    const sb = fakeSupabase();
    const phone = new CloudPlace(sb as never, 'u1'), laptop = new CloudPlace(sb as never, 'u1');
    const p: Store = await phone.load(), l: Store = await laptop.load();
    p.stats['2026-12-06'] = { s: 600, c: 1 };
    p.courses.push({ id: 'PLphone', title: 'From phone', order: [] });
    await phone.save(p);
    l.stats['2026-12-06'] = { s: 300, c: 0 };
    l.courses.push({ id: 'PLlaptop', title: 'From laptop', order: [] });
    expect(await laptop.newer()).toBe(true);
    await laptop.save(l);
    const now = (sb.db.data as Store);
    expect(now.courses.map((c) => c.id).sort()).toEqual(['PLlaptop', 'PLphone']);
    expect(now.stats['2026-12-06'].s).toBe(900);
    expect(sb.db.version).toBe(2);
  });

  it('a brand-new account loads as an empty store', async () => {
    const s = await new CloudPlace(fakeSupabase() as never, 'u1').load();
    expect(s).toEqual({ ...emptyStore() });
  });
});
