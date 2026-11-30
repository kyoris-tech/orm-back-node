export type PlanFeature = 'jobOpenings' | 'selectionProcesses' | 'reports';

export const ALL_PLAN_FEATURES: PlanFeature[] = [
  'jobOpenings',
  'selectionProcesses',
  'reports',
];

export const FEATURE_LABELS: Record<PlanFeature, string> = {
  jobOpenings: 'Vagas publicadas',
  selectionProcesses: 'Processos seletivos',
  reports: 'Relatórios',
};

/** Brasília é UTC-3 o ano todo (sem horário de verão desde 2019). */
const BRASILIA_UTC_OFFSET_HOURS = 3;
const HOUR_MS = 60 * 60 * 1000;

/** Início do mês corrente no fuso de Brasília, como instante UTC. A cota mensal vira à meia-noite daqui. */
export function startOfCurrentMonth(now: Date = new Date()): Date {
  const brasilia = new Date(
    now.getTime() - BRASILIA_UTC_OFFSET_HOURS * HOUR_MS,
  );

  return new Date(
    Date.UTC(
      brasilia.getUTCFullYear(),
      brasilia.getUTCMonth(),
      1,
      BRASILIA_UTC_OFFSET_HOURS,
    ),
  );
}
