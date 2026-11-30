import { PassThrough } from 'stream';
import type { Response } from 'express';
import {
  JobReportPdfService,
  type JobReportData,
} from './job-report-pdf.service';

function fakeResponse() {
  const stream = new PassThrough();
  const headers: Record<string, string> = {};
  const chunks: Buffer[] = [];

  stream.on('data', (chunk: Buffer) => chunks.push(chunk));

  const res = Object.assign(stream, {
    setHeader: (name: string, value: string) => {
      headers[name] = value;
    },
  }) as unknown as Response;

  const done = new Promise<Buffer>((resolve) =>
    stream.on('end', () => resolve(Buffer.concat(chunks))),
  );

  return { res, headers, done };
}

const stages = {
  SCREENING: 4,
  INTERVIEW: 2,
  TEST: 1,
  OFFER: 1,
  HIRED: 1,
  REJECTED: 3,
};

describe('JobReportPdfService', () => {
  it('gera um PDF válido com nome de arquivo baseado na vaga', async () => {
    const data: JobReportData = {
      jobOpening: {
        title: 'Operador de Empilhadeira — Turno Noturno',
        status: 'OPEN',
        createdAt: new Date('2026-10-01T12:00:00Z'),
        company: { name: 'Agência Exemplo' },
      },
      funnel: {
        jobOpeningId: 'j1',
        title: 'Operador',
        stages,
        totalCandidates: 12,
        hires: 1,
        avgTimeToHireDays: 14.5,
        aiCostBrl: 1.2,
        costPerHireBrl: 1.2,
      },
      sources: [
        { source: 'PUBLIC_LINK', count: 8 },
        { source: 'IMPORT', count: 4 },
      ],
      // Muitos candidatos para forçar quebra de página.
      candidates: Array.from({ length: 80 }, (_, index) => ({
        name: `Candidato ${index + 1}`,
        stage: 'SCREENING' as const,
        matchScore: index % 3 === 0 ? null : 40 + (index % 60),
      })),
    };

    const { res, headers, done } = fakeResponse();

    new JobReportPdfService().generate(data, res);
    const pdf = await done;

    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);
    expect(headers['Content-Type']).toBe('application/pdf');
    expect(headers['Content-Disposition']).toContain(
      'relatorio-operador-de-empilhadeira-turno-noturno.pdf',
    );
  });

  it('gera o PDF de uma vaga sem candidatos', async () => {
    const { res, done } = fakeResponse();

    new JobReportPdfService().generate(
      {
        jobOpening: {
          title: 'Vaga vazia',
          status: 'OPEN',
          createdAt: new Date(),
          company: { name: 'X' },
        },
        funnel: {
          jobOpeningId: 'j',
          title: 'Vaga vazia',
          stages: {
            SCREENING: 0,
            INTERVIEW: 0,
            TEST: 0,
            OFFER: 0,
            HIRED: 0,
            REJECTED: 0,
          },
          totalCandidates: 0,
          hires: 0,
          avgTimeToHireDays: null,
          aiCostBrl: 0,
          costPerHireBrl: null,
        },
        sources: [],
        candidates: [],
      },
      res,
    );

    expect((await done).subarray(0, 5).toString()).toBe('%PDF-');
  });
});
