import { answerError, evaluate, isCompliant, missingRequired } from '../../src/domain/answers.js';
import { backoffDelay } from '../../src/domain/backoff.js';
import { findConflicts, foreignChanges } from '../../src/domain/conflicts.js';
import { STATUSES, TRANSITIONS, nextStatus } from '../../src/domain/state-machine.js';
import { loadConfig } from '../../src/config.js';
import { detectImage } from '../../src/routes/inspections.js';

describe('Mașina de stări', () => {
  // Parcurgem toate combinațiile acțiune x stare, nu doar cele fericite.
  const all = Object.keys(TRANSITIONS).flatMap((action) => STATUSES.map((status) => [action, status]));

  test.each(all)('%s din %s respectă tabelul de tranziții', (action, status) => {
    const { from, to, role } = TRANSITIONS[action];
    if (from.includes(status)) expect(nextStatus(action, status, role)).toBe(to);
    else expect(() => nextStatus(action, status, role)).toThrow(expect.objectContaining({ code: 'INVALID_STATE' }));
  });

  test('rolul greșit este refuzat chiar dacă starea e potrivită', () => {
    expect(() => nextStatus('approve', 'SUBMITTED', 'INSPECTOR')).toThrow(expect.objectContaining({ status: 403 }));
    expect(() => nextStatus('submit', 'IN_PROGRESS', 'MANAGER')).toThrow(expect.objectContaining({ status: 403 }));
  });

  test('stările finale nu au ieșire', () => {
    for (const { from } of Object.values(TRANSITIONS)) {
      expect(from).not.toContain('APPROVED');
      expect(from).not.toContain('CANCELLED');
    }
  });
});

describe('Răspunsuri', () => {
  const bool = { id: 1, type: 'BOOLEAN', required: true, critical: true };
  const number = { id: 2, type: 'NUMBER', required: true, min: 0, max: 5 };
  const choice = { id: 3, type: 'CHOICE', required: false, options: ['A', 'B'] };
  const text = { id: 4, type: 'TEXT', required: true };

  test.each([
    [bool, true, true], [bool, 'true', false],
    [number, 12, true], [number, '4', false], [number, NaN, false],
    [choice, 'A', true], [choice, 'C', false],
    [text, 'ok', true], [text, 'x'.repeat(2001), false], [text, 5, false],
    [bool, null, true]
  ])('validează tipul (%#)', (item, value, valid) => {
    expect(answerError(item, value) === null).toBe(valid);
  });

  test('o valoare în afara limitelor este neconformă, nu invalidă', () => {
    expect(isCompliant(number, 12)).toBe(false);
    expect(isCompliant(number, 0)).toBe(true);
    expect(isCompliant(choice, 'A')).toBeNull();
    expect(isCompliant(bool, null)).toBeNull();
  });

  test('false și 0 sunt răspunsuri; textul gol nu', () => {
    const answers = [{ templateItemId: 1, value: false }, { templateItemId: 2, value: 0 }, { templateItemId: 4, value: '  ' }];
    expect(missingRequired([bool, number, choice, text], answers)).toEqual([text]);
  });

  test('calculează scorul și problemele critice', () => {
    expect(evaluate([bool, number], [{ templateItemId: 1, value: false }, { templateItemId: 2, value: 3 }]))
      .toEqual({ score: 50, criticalIssues: 1 });
    expect(evaluate([text], [])).toEqual({ score: null, criticalIssues: 0 });
  });
});

describe('Conflicte', () => {
  const event = (version, deviceId, fields, actorId = 1) => ({ version, deviceId, actorId, fields, createdAt: 'x' });
  const me = { baseVersion: 1, actorId: 1, deviceId: 'eu' };

  test('ignoră ce am văzut deja și ce am trimis chiar noi', () => {
    const events = [event(1, 'altul', ['a']), event(2, 'eu', ['b']), event(3, 'altul', ['c'])];
    expect([...foreignChanges(events, me).keys()]).toEqual(['c']);
  });
  test('același deviceId, dar alt utilizator, este străin', () => {
    expect(foreignChanges([event(2, 'eu', ['a'], 9)], me).size).toBe(1);
  });
  test('fără deviceId, orice modificare nevăzută este străină', () => {
    expect(foreignChanges([event(2, null, ['a'])], { ...me, deviceId: null }).size).toBe(1);
  });
  test('conflict numai pe același câmp, cu valori diferite', () => {
    const foreign = foreignChanges([event(2, 'altul', ['a', 'b'])], me);
    const conflicts = findConflicts([
      { field: 'a', value: 1, serverValue: 2 },
      { field: 'b', value: 5, serverValue: 5 },
      { field: 'c', value: 1, serverValue: 2 }
    ], foreign);
    expect(conflicts.map((c) => c.field)).toEqual(['a']);
  });
});

describe('Backoff', () => {
  const options = { backoffMs: 100, maxBackoffMs: 1000 };
  test('crește exponențial și este plafonat', () => {
    expect([1, 2, 3, 4, 5].map((n) => backoffDelay(n, options, 0, () => 1))).toEqual([100, 200, 400, 800, 1000]);
  });
  test('jitter între jumătate și maxim; respectă Retry-After', () => {
    expect(backoffDelay(1, options, 0, () => 0)).toBe(50);
    expect(backoffDelay(1, options, 700, () => 0)).toBe(700);
    expect(backoffDelay(1, options, 999999, () => 0)).toBe(1000);
  });
});

describe('Configurație și imagini', () => {
  test('refuză un secret slab sau un număr invalid', () => {
    expect(() => loadConfig({})).toThrow('JWT_SECRET');
    expect(() => loadConfig({ JWT_SECRET: 'x'.repeat(32), PORT: 'abc' })).toThrow('numerică');
  });
  test('simulatoarele nu pot fi pornite în producție', () => {
    const config = loadConfig({
      JWT_SECRET: 'x'.repeat(32), NODE_ENV: 'production', NETWORK_SIMULATOR: 'true', START_SIMULATOR: 'true'
    });
    expect(config).toMatchObject({ networkSimulator: false, startSimulator: false });
  });
  test('recunoaște imaginile după conținut', () => {
    expect(detectImage(Buffer.from([0xff, 0xd8, 0xff, 0]))).toBe('image/jpeg');
    expect(detectImage(Buffer.from('RIFF0000WEBP'))).toBe('image/webp');
    expect(detectImage(Buffer.from('<svg onload=alert(1)>'))).toBeNull();
  });
});
