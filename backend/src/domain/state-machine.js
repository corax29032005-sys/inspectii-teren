import { conflict, forbidden } from '../errors.js';

export const STATUSES = ['ASSIGNED', 'IN_PROGRESS', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED'];
export const EDITABLE = ['ASSIGNED', 'IN_PROGRESS', 'REJECTED'];

// Singurul loc în care sunt descrise tranzițiile permise și cine le poate face.
export const TRANSITIONS = {
  edit: { from: EDITABLE, to: 'IN_PROGRESS', role: 'INSPECTOR' },
  submit: { from: ['IN_PROGRESS'], to: 'SUBMITTED', role: 'INSPECTOR' },
  approve: { from: ['SUBMITTED'], to: 'APPROVED', role: 'MANAGER' },
  reject: { from: ['SUBMITTED'], to: 'REJECTED', role: 'MANAGER' },
  cancel: { from: EDITABLE, to: 'CANCELLED', role: 'MANAGER' }
};

export function nextStatus(action, status, role) {
  const transition = TRANSITIONS[action];
  if (!transition) throw new Error(`Tranziție necunoscută: ${action}`);
  if (transition.role !== role) throw forbidden();
  if (!transition.from.includes(status)) {
    throw conflict('INVALID_STATE', `Operația „${action}” nu este permisă în starea ${status}.`, {
      status, allowedFrom: transition.from
    });
  }
  return transition.to;
}
