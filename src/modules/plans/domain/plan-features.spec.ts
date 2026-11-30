import { startOfCurrentMonth } from './plan-features';

describe('startOfCurrentMonth (Brasília)', () => {
  it('ainda é o mês anterior nas primeiras horas de UTC do dia 1', () => {
    // 01/12 01:00 UTC = 30/11 22:00 em Brasília
    expect(
      startOfCurrentMonth(new Date('2026-12-01T01:00:00Z')).toISOString(),
    ).toBe('2026-11-01T03:00:00.000Z');
  });

  it('vira o mês à meia-noite de Brasília', () => {
    // 01/12 03:00 UTC = 01/12 00:00 em Brasília
    expect(
      startOfCurrentMonth(new Date('2026-12-01T03:00:00Z')).toISOString(),
    ).toBe('2026-12-01T03:00:00.000Z');
  });

  it('funciona na virada do ano', () => {
    expect(
      startOfCurrentMonth(new Date('2027-01-01T02:59:00Z')).toISOString(),
    ).toBe('2026-12-01T03:00:00.000Z');
  });
});
