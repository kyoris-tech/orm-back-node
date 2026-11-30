import type {
  CandidateStage,
  ResumeSource,
  SelectionProcessStatus,
} from '@prisma/client';

export const STAGE_ORDER: CandidateStage[] = [
  'SCREENING',
  'INTERVIEW',
  'TEST',
  'OFFER',
  'HIRED',
  'REJECTED',
];

export interface ReportProcess {
  id: string;
  status: SelectionProcessStatus;
  createdAt: Date;
  concludedAt: Date | null;
  selectedResumeId: string | null;
  stayed30Days?: boolean | null;
  stayed60Days?: boolean | null;
  stayed90Days?: boolean | null;
  createdBy: { id: string; name: string } | null;
  jobOpening: { id: string; title: string } | null;
  candidates: {
    stage: CandidateStage;
    resume: { costBrl: number | null; source: ResumeSource };
  }[];
}

export interface FunnelRow {
  jobOpeningId: string | null;
  title: string;
  /** Quantidade de candidatos em cada etapa. */
  stages: Record<CandidateStage, number>;
  totalCandidates: number;
  hires: number;
  avgTimeToHireDays: number | null;
  aiCostBrl: number;
  costPerHireBrl: number | null;
}

export interface RecruiterRow {
  userId: string | null;
  name: string;
  processes: number;
  hires: number;
  avgTimeToHireDays: number | null;
}

export interface SourceRow {
  source: ResumeSource;
  count: number;
}

export interface RetentionRow {
  days: 30 | 60 | 90;
  /** Contratações com resposta (ficou ou saiu). */
  answered: number;
  stayed: number;
}

export interface RecruitmentReport {
  funnel: FunnelRow[];
  byRecruiter: RecruiterRow[];
  sources: SourceRow[];
  totals: {
    hires: number;
    avgTimeToHireDays: number | null;
    aiCostBrl: number;
    costPerHireBrl: number | null;
    retention: RetentionRow[];
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function average(values: number[]): number | null {
  return values.length === 0
    ? null
    : round(values.reduce((sum, value) => sum + value, 0) / values.length, 1);
}

/** Dias entre a criação do processo e a contratação; só para processos concluídos com escolhido. */
export function timeToHireDays(process: ReportProcess): number | null {
  if (
    process.status !== 'CONCLUDED' ||
    !process.concludedAt ||
    !process.selectedResumeId
  ) {
    return null;
  }

  return (process.concludedAt.getTime() - process.createdAt.getTime()) / DAY_MS;
}

function isHire(process: ReportProcess): boolean {
  return timeToHireDays(process) !== null;
}

function emptyStages(): Record<CandidateStage, number> {
  return Object.fromEntries(STAGE_ORDER.map((stage) => [stage, 0])) as Record<
    CandidateStage,
    number
  >;
}

function sumCost(processes: ReportProcess[]): number {
  return processes
    .flatMap((process) => process.candidates)
    .reduce((sum, candidate) => sum + (candidate.resume.costBrl ?? 0), 0);
}

function costPerHire(cost: number, hires: number): number | null {
  return hires === 0 ? null : round(cost / hires, 2);
}

export function buildRetention(processes: ReportProcess[]): RetentionRow[] {
  const hires = processes.filter(isHire);
  const milestones = [
    [30, 'stayed30Days'],
    [60, 'stayed60Days'],
    [90, 'stayed90Days'],
  ] as const;

  return milestones.map(([days, field]) => {
    const answers = hires
      .map((process) => process[field])
      .filter((value): value is boolean => typeof value === 'boolean');

    return {
      days,
      answered: answers.length,
      stayed: answers.filter(Boolean).length,
    };
  });
}

export function countSources(
  processes: Pick<ReportProcess, 'candidates'>[],
): SourceRow[] {
  const counts = new Map<ResumeSource, number>();

  for (const candidate of processes.flatMap((process) => process.candidates)) {
    const source = candidate.resume.source;
    counts.set(source, (counts.get(source) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([source, count]) => ({ source, count }))
    .sort((first, second) => second.count - first.count);
}

export function buildFunnelRow(
  jobOpening: { id: string; title: string } | null,
  processes: ReportProcess[],
): FunnelRow {
  const stages = emptyStages();

  for (const candidate of processes.flatMap((process) => process.candidates)) {
    stages[candidate.stage] += 1;
  }

  const hires = processes.filter(isHire).length;
  const aiCostBrl = round(sumCost(processes), 2);

  return {
    jobOpeningId: jobOpening?.id ?? null,
    title: jobOpening?.title ?? 'Processos sem vaga vinculada',
    stages,
    totalCandidates: processes.reduce(
      (sum, process) => sum + process.candidates.length,
      0,
    ),
    hires,
    avgTimeToHireDays: average(
      processes
        .map(timeToHireDays)
        .filter((days): days is number => days !== null),
    ),
    aiCostBrl,
    costPerHireBrl: costPerHire(aiCostBrl, hires),
  };
}

export function buildRecruitmentReport(
  processes: ReportProcess[],
  sources: SourceRow[],
): RecruitmentReport {
  const byJob = new Map<string, ReportProcess[]>();
  const byRecruiter = new Map<string, ReportProcess[]>();

  for (const process of processes) {
    const jobKey = process.jobOpening?.id ?? '';
    byJob.set(jobKey, [...(byJob.get(jobKey) ?? []), process]);

    const recruiterKey = process.createdBy?.id ?? '';
    byRecruiter.set(recruiterKey, [
      ...(byRecruiter.get(recruiterKey) ?? []),
      process,
    ]);
  }

  const funnel = [...byJob.values()]
    .map((group) => buildFunnelRow(group[0].jobOpening, group))
    .sort((first, second) => second.totalCandidates - first.totalCandidates);

  const recruiters = [...byRecruiter.values()]
    .map((group) => ({
      userId: group[0].createdBy?.id ?? null,
      name:
        group[0].createdBy?.name ?? 'Candidaturas públicas (sem recrutador)',
      processes: group.length,
      hires: group.filter(isHire).length,
      avgTimeToHireDays: average(
        group
          .map(timeToHireDays)
          .filter((days): days is number => days !== null),
      ),
    }))
    .sort((first, second) => second.hires - first.hires);

  const hires = processes.filter(isHire).length;
  const aiCostBrl = round(sumCost(processes), 2);

  return {
    funnel,
    byRecruiter: recruiters,
    sources,
    totals: {
      hires,
      avgTimeToHireDays: average(
        processes
          .map(timeToHireDays)
          .filter((days): days is number => days !== null),
      ),
      aiCostBrl,
      costPerHireBrl: costPerHire(aiCostBrl, hires),
      retention: buildRetention(processes),
    },
  };
}
