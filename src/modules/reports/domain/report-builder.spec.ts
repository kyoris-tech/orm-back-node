import {
  buildRecruitmentReport,
  countSources,
  type ReportProcess,
} from './report-builder';

const DAY = 24 * 60 * 60 * 1000;
const START = new Date('2026-01-01T00:00:00Z');

function process(overrides: Partial<ReportProcess>): ReportProcess {
  return {
    id: 'p',
    status: 'OPEN',
    createdAt: START,
    concludedAt: null,
    selectedResumeId: null,
    createdBy: { id: 'u1', name: 'Ana' },
    jobOpening: { id: 'j1', title: 'Operador' },
    candidates: [],
    ...overrides,
  };
}

const cand = (
  stage: ReportProcess['candidates'][number]['stage'],
  costBrl: number | null = 0.1,
  source: ReportProcess['candidates'][number]['resume']['source'] = 'IMPORT',
) => ({ stage, resume: { costBrl, source } });

describe('buildRecruitmentReport', () => {
  it('monta o funil por vaga com contagem por etapa', () => {
    const report = buildRecruitmentReport(
      [
        process({
          candidates: [cand('SCREENING'), cand('SCREENING'), cand('INTERVIEW')],
        }),
      ],
      [],
    );

    expect(report.funnel).toHaveLength(1);
    expect(report.funnel[0].stages).toMatchObject({
      SCREENING: 2,
      INTERVIEW: 1,
      HIRED: 0,
    });
    expect(report.funnel[0].totalCandidates).toBe(3);
  });

  it('calcula tempo até contratar por vaga e por recrutador, ignorando processos sem contratação', () => {
    const report = buildRecruitmentReport(
      [
        process({
          id: 'a',
          status: 'CONCLUDED',
          selectedResumeId: 'r1',
          concludedAt: new Date(START.getTime() + 10 * DAY),
        }),
        process({
          id: 'b',
          status: 'CONCLUDED',
          selectedResumeId: 'r2',
          concludedAt: new Date(START.getTime() + 5 * DAY),
        }),
        process({ id: 'c', status: 'CLOSED' }),
        process({
          id: 'd',
          createdBy: { id: 'u2', name: 'Bia' },
          status: 'CONCLUDED',
          selectedResumeId: 'r3',
          concludedAt: new Date(START.getTime() + 2 * DAY),
        }),
      ],
      [],
    );

    expect(report.funnel[0].avgTimeToHireDays).toBe(5.7);
    expect(report.funnel[0].hires).toBe(3);

    const ana = report.byRecruiter.find((row) => row.userId === 'u1');
    expect(ana).toMatchObject({
      processes: 3,
      hires: 2,
      avgTimeToHireDays: 7.5,
    });
    expect(report.byRecruiter.find((row) => row.userId === 'u2')).toMatchObject(
      {
        hires: 1,
        avgTimeToHireDays: 2,
      },
    );
  });

  it('calcula custo por contratação e devolve nulo sem contratação', () => {
    const withHire = buildRecruitmentReport(
      [
        process({
          status: 'CONCLUDED',
          selectedResumeId: 'r1',
          concludedAt: new Date(START.getTime() + DAY),
          candidates: [
            cand('HIRED', 0.3),
            cand('REJECTED', 0.1),
            cand('SCREENING', null),
          ],
        }),
      ],
      [],
    );
    expect(withHire.totals.aiCostBrl).toBe(0.4);
    expect(withHire.totals.costPerHireBrl).toBe(0.4);

    const noHire = buildRecruitmentReport(
      [process({ candidates: [cand('SCREENING')] })],
      [],
    );
    expect(noHire.totals.costPerHireBrl).toBeNull();
    expect(noHire.totals.avgTimeToHireDays).toBeNull();
  });

  it('agrupa processos sem vaga e sem recrutador', () => {
    const report = buildRecruitmentReport(
      [process({ jobOpening: null, createdBy: null })],
      [],
    );

    expect(report.funnel[0].jobOpeningId).toBeNull();
    expect(report.byRecruiter[0].userId).toBeNull();
  });
});

describe('permanência pós-contratação', () => {
  const hired = (overrides: Partial<ReportProcess>) =>
    process({
      status: 'CONCLUDED',
      selectedResumeId: 'r',
      concludedAt: new Date(START.getTime() + DAY),
      ...overrides,
    });

  it('conta só contratações respondidas e ignora processos sem contratação', () => {
    const report = buildRecruitmentReport(
      [
        hired({ stayed30Days: true, stayed60Days: true, stayed90Days: false }),
        hired({ stayed30Days: false, stayed60Days: null }),
        hired({}),
        process({ status: 'CLOSED', stayed30Days: true }),
      ],
      [],
    );

    expect(report.totals.retention).toEqual([
      { days: 30, answered: 2, stayed: 1 },
      { days: 60, answered: 1, stayed: 1 },
      { days: 90, answered: 1, stayed: 0 },
    ]);
  });
});

describe('countSources', () => {
  it('conta a origem dos candidatos em ordem decrescente', () => {
    const rows = countSources([
      {
        candidates: [
          cand('SCREENING', 0, 'PUBLIC_LINK'),
          cand('SCREENING', 0, 'PUBLIC_LINK'),
          cand('SCREENING', 0, 'IMPORT'),
        ],
      },
    ]);

    expect(rows).toEqual([
      { source: 'PUBLIC_LINK', count: 2 },
      { source: 'IMPORT', count: 1 },
    ]);
  });
});
