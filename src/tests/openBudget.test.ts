/** @vitest-environment jsdom */
import { expect, it, vi } from 'vitest';
import { OpenStorage, publicFields } from '@/lib/sync/open';
import { dataWithPeriod } from './helpers';
import { reducer } from '@/state/reducer';
import { StorageWriteError } from '@/lib/storage';

function server() {
  let snapshot = { revision: 1, expanded: false, budget: publicFields(dataWithPeriod().data) };
  return vi.fn(async (expected?: number, changes?: ReturnType<typeof publicFields>) => {
    if (changes) {
      if (snapshot.revision !== expected) throw new StorageWriteError('conflict');
      snapshot = { revision: snapshot.revision + 1, expanded: true, budget: changes };
    }
    return structuredClone(snapshot);
  });
}
it('åpner direkte uten å laste inn private data eller lagre ved oppstart', async () => {
  const call = server(),
    a = new OpenStorage(call);
  localStorage.setItem('budsjette.v1', 'private');
  const data = await a.load();
  expect(data.settings.onboarded).toBe(true);
  await a.save(data);
  await a.save({ ...data, settings: { ...data.settings, theme: 'dark' } });
  expect(call).toHaveBeenCalledTimes(1);
  expect(localStorage.getItem('budsjette.theme')).toBe('dark');
  expect((await new OpenStorage(call).load()).settings.theme).toBe('dark');
  expect(localStorage.getItem('budsjette.v1')).toBe('private');
  await expect(a.clear()).rejects.toThrow();
});
it('oppdaterer andre enheter og beholder ulagrede endringer ved konflikt', async () => {
  const call = server(),
    a = new OpenStorage(call),
    b = new OpenStorage(call);
  const first = await a.load(),
    second = await b.load();
  const edit = (amountOre: number) =>
    reducer(first, { type: 'setPeriodSalary', periodId: first.periods[0].id, amountOre });
  await a.save(edit(12000));
  expect(await b.poll(() => edit(15000))).toBeUndefined();
  await expect(b.save(edit(15000))).rejects.toThrow('conflict');
  expect((await b.poll(() => second))?.periods[0].netSalaryOre).toBe(12000);
});
it('sender raske endringer i rekkefølge uten kontoinnstillinger', async () => {
  const call = server(),
    a = new OpenStorage(call);
  const first = await a.load();
  const one = reducer(first, { type: 'setPeriodSalary', periodId: first.periods[0].id, amountOre: 123 });
  const two = reducer(one, {
    type: 'startNewPeriod',
    input: { netSalaryOre: 456, startDate: '2026-12-18', allocations: [] },
  });
  await Promise.all([a.save(one), a.save(two), a.save(two)]);
  expect(call).toHaveBeenCalledTimes(3);
  expect(call.mock.calls[2][1]).not.toHaveProperty('settings');
  expect((await new OpenStorage(call).load()).periods.map((p) => p.netSalaryOre)).toEqual([123, 456]);
});
