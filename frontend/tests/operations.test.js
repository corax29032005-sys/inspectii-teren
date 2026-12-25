import { describe, expect, it } from 'vitest';
import { buildViews, mergeDraft, missingRequired, nextStep, resolveDrafts } from '../src/offline/operations.js';

const op = (seq, type, inspectionId = 'a', extra = {}) => ({ seq, operationId: `op-${seq}`, type, inspectionId, baseVersion: 1, payload: {}, ...extra });
const answer = (itemId, value) => ({ itemId, value, note: '' });
const catalog = { templates: [{ id: 1, name: 'PSI', items: [] }], sites: [{ id: 2, name: 'Depozit' }] };

describe('mergeDraft', () => {
  it('păstrează ultima valoare a fiecărui câmp', () => {
    expect(mergeDraft({ answers: [answer(1, true), answer(2, 5)], notes: 'a' }, { answers: [answer(1, false)] }))
      .toEqual({ answers: [answer(1, false), answer(2, 5)], notes: 'a' });
  });
  it('acceptă golirea observațiilor', () => {
    expect(mergeDraft({ notes: 'text' }, { notes: '' })).toEqual({ notes: '' });
  });
});

describe('missingRequired', () => {
  const items = [{ id: 1, required: true }, { id: 2, required: true }, { id: 3, required: false }];
  it('false și 0 sunt răspunsuri; null și textul gol nu', () => {
    expect(missingRequired(items, [answer(1, false), answer(2, 0)])).toEqual([]);
    expect(missingRequired(items, [answer(1, null), answer(2, '  ')]).map((i) => i.id)).toEqual([1, 2]);
  });
});

describe('buildViews', () => {
  const base = { id: 'a', version: 3, status: 'ASSIGNED', notes: '', answers: [], photos: [] };
  it('aplică operațiile peste varianta de pe server, fără să o modifice', () => {
    const [view] = buildViews([base], [op(1, 'SAVE_DRAFT', 'a', { payload: { answers: [answer(1, true)] } }), op(2, 'SUBMIT')], catalog);
    expect(view).toMatchObject({ status: 'SUBMITTED', version: 3, pending: 2, answers: [answer(1, true)], onServer: true });
    expect(base).toMatchObject({ status: 'ASSIGNED', answers: [] });
  });
  it('construiește o inspecție creată fără rețea', () => {
    const [view] = buildViews([], [op(1, 'CREATE_INSPECTION', 'n', { payload: { templateId: 1, siteId: 2 } })], catalog);
    expect(view).toMatchObject({ id: 'n', version: 0, onServer: false, template: { name: 'PSI' }, site: { name: 'Depozit' } });
  });
  it('o trimitere refuzată lasă inspecția de completat', () => {
    const [view] = buildViews([{ ...base, status: 'IN_PROGRESS' }], [op(1, 'SUBMIT', 'a', { issue: { status: 'REJECTED' } })], catalog);
    expect(view.status).toBe('IN_PROGRESS');
    expect(view.issue.type).toBe('SUBMIT');
  });
  it('ignoră operațiile unei inspecții care nu mai există local', () => {
    expect(buildViews([], [op(1, 'SAVE_DRAFT', 'x')], catalog)).toEqual([]);
  });
});

describe('nextStep', () => {
  it('păstrează ordinea dintre ciorne, fotografii și trimitere', () => {
    const queue = [op(1, 'SAVE_DRAFT'), op(2, 'ADD_PHOTO'), op(3, 'SUBMIT')];
    expect(nextStep(queue).batch.map((o) => o.seq)).toEqual([1]);
    expect(nextStep(queue.slice(1)).photo.seq).toBe(2);
    expect(nextStep(queue.slice(2)).batch.map((o) => o.seq)).toEqual([3]);
    expect(nextStep([])).toBeNull();
  });
  it('sare peste inspecția cu probleme, dar le trimite pe celelalte', () => {
    const queue = [op(1, 'SAVE_DRAFT', 'a', { issue: {} }), op(2, 'SUBMIT', 'a'), op(3, 'SAVE_DRAFT', 'b')];
    expect(nextStep(queue).batch.map((o) => o.seq)).toEqual([3]);
  });
  it('trimite cel mult 50 de operații și limitează dimensiunea cererii', () => {
    expect(nextStep(Array.from({ length: 60 }, (_, i) => op(i, 'SAVE_DRAFT'))).batch).toHaveLength(50);
    const big = { payload: { notes: 'x'.repeat(300000) } };
    expect(nextStep([op(1, 'SAVE_DRAFT', 'a', big), op(2, 'SAVE_DRAFT', 'a', big)]).batch).toHaveLength(1);
  });
});

describe('resolveDrafts', () => {
  let n = 0;
  const newId = () => `nou-${++n}`;
  const failed = (payload, conflicts) => op(1, 'SAVE_DRAFT', 'a', { payload, issue: { error: { details: { version: 9, conflicts } } } });

  it('„varianta mea” pornește de la versiunea văzută; restul câmpurilor își păstrează baseVersion', () => {
    const result = resolveDrafts([failed({ answers: [answer(1, true), answer(2, 5)] }, [{ field: 'answer:1' }])], { 'answer:1': 'mine' }, newId);
    expect(result.map(({ baseVersion, payload }) => ({ baseVersion, payload }))).toEqual([
      { baseVersion: 9, payload: { answers: [answer(1, true)] } },
      { baseVersion: 1, payload: { answers: [answer(2, 5)] } }
    ]);
  });
  it('„varianta de pe server” scoate câmpul din toate ciornele, nu doar din cea refuzată', () => {
    const later = op(2, 'SAVE_DRAFT', 'a', { payload: { answers: [answer(1, null)], notes: 'n' } });
    const result = resolveDrafts([failed({ answers: [answer(1, true)] }, [{ field: 'answer:1' }]), later], { 'answer:1': 'server' }, newId);
    expect(result.map((o) => o.payload)).toEqual([{ answers: [], notes: 'n' }]);
  });
  it('folosește operationId noi, fiindcă s-a schimbat conținutul', () => {
    const [result] = resolveDrafts([failed({ notes: 'x' }, [{ field: 'notes' }])], { notes: 'mine' }, newId);
    expect(result.operationId).toMatch(/^nou-/);
    expect(result).not.toHaveProperty('issue');
  });
});
