import { Injectable } from '@nestjs/common';
import type { Response } from 'express';
import PDFDocument from 'pdfkit';
import type { CandidateStage, ResumeSource } from '@prisma/client';
import {
  STAGE_ORDER,
  type FunnelRow,
  type SourceRow,
} from '../domain/report-builder';

const STAGE_LABELS: Record<CandidateStage, string> = {
  SCREENING: 'Triagem',
  INTERVIEW: 'Entrevista',
  TEST: 'Teste',
  OFFER: 'Proposta',
  HIRED: 'Contratado',
  REJECTED: 'Reprovado',
};

export const SOURCE_LABELS: Record<ResumeSource, string> = {
  IMPORT: 'Importação',
  PUBLIC_LINK: 'Link público da vaga',
  WHATSAPP: 'WhatsApp',
};

const JOB_STATUS_LABELS: Record<string, string> = {
  OPEN: 'Em aberto',
  CLOSED: 'Encerrada',
  CANCELLED: 'Cancelada',
};

const MARGIN = 50;
const ACCENT = '#0A7CFF';
const MUTED = '#6B7280';

export interface JobReportData {
  jobOpening: {
    title: string;
    status: string;
    createdAt: Date;
    company: { name: string };
  };
  funnel: FunnelRow;
  sources: SourceRow[];
  candidates: {
    name: string;
    stage: CandidateStage;
    matchScore: number | null;
  }[];
}

function formatDate(value: Date): string {
  return value.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });
}

function slugify(value: string): string {
  return (
    value
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-zA-Z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .toLowerCase() || 'vaga'
  );
}

@Injectable()
export class JobReportPdfService {
  generate(data: JobReportData, res: Response): void {
    const doc = new PDFDocument({ margin: MARGIN, size: 'A4' });

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="relatorio-${slugify(data.jobOpening.title)}.pdf"`,
    );

    doc.pipe(res);
    this.drawContent(doc, data);
    doc.end();
  }

  private drawContent(doc: PDFKit.PDFDocument, data: JobReportData) {
    const { jobOpening, funnel, sources, candidates } = data;

    doc
      .fillColor(MUTED)
      .fontSize(10)
      .text(`Relatório preparado por ${jobOpening.company.name}`);
    doc.moveDown(0.3);
    doc.fillColor('#111827').fontSize(22).text(jobOpening.title);
    doc
      .fillColor(MUTED)
      .fontSize(10)
      .text(
        `${JOB_STATUS_LABELS[jobOpening.status] ?? jobOpening.status} · aberta em ${formatDate(jobOpening.createdAt)} · gerado em ${formatDate(new Date())}`,
      );
    doc.moveDown();

    this.drawSummary(doc, funnel);
    this.drawFunnel(doc, funnel);
    this.drawSources(doc, sources);
    this.drawCandidates(doc, candidates);

    doc
      .moveDown(2)
      .fillColor(MUTED)
      .fontSize(8)
      .text('Gerado pela Orm Intelligence', { align: 'center' });
  }

  private heading(doc: PDFKit.PDFDocument, text: string) {
    if (doc.y > doc.page.height - 140) {
      doc.addPage();
    }

    doc.moveDown(0.8);
    doc.fillColor(ACCENT).fontSize(14).text(text);
    doc.moveDown(0.4);
    doc.fillColor('#111827').fontSize(11);
  }

  private drawSummary(doc: PDFKit.PDFDocument, funnel: FunnelRow) {
    this.heading(doc, 'Resumo');
    doc.text(`Candidatos analisados: ${funnel.totalCandidates}`);
    doc.text(`Contratações: ${funnel.hires}`);
    doc.text(
      `Tempo até contratar: ${
        funnel.avgTimeToHireDays === null
          ? 'ainda sem contratação'
          : `${funnel.avgTimeToHireDays.toLocaleString('pt-BR')} dias`
      }`,
    );
  }

  private drawFunnel(doc: PDFKit.PDFDocument, funnel: FunnelRow) {
    this.heading(doc, 'Funil de candidatos');

    const max = Math.max(
      1,
      ...STAGE_ORDER.map((stage) => funnel.stages[stage]),
    );
    const barX = MARGIN + 110;
    const barMaxWidth = doc.page.width - MARGIN * 2 - 150;

    for (const stage of STAGE_ORDER) {
      const count = funnel.stages[stage];
      const y = doc.y;

      doc
        .fillColor('#111827')
        .fontSize(11)
        .text(STAGE_LABELS[stage], MARGIN, y, { width: 100 });
      doc
        .rect(barX, y + 2, Math.max(2, (count / max) * barMaxWidth), 10)
        .fill(
          stage === 'REJECTED'
            ? '#EF4444'
            : stage === 'HIRED'
              ? '#16A34A'
              : ACCENT,
        );
      doc
        .fillColor('#111827')
        .text(
          String(count),
          barX + Math.max(2, (count / max) * barMaxWidth) + 6,
          y,
          {
            lineBreak: false,
          },
        );
      doc.y = y + 20;
      doc.x = MARGIN;
    }
  }

  private drawSources(doc: PDFKit.PDFDocument, sources: SourceRow[]) {
    this.heading(doc, 'Origem dos candidatos');

    if (sources.length === 0) {
      doc.fillColor(MUTED).text('Nenhum candidato nesta vaga.');
      return;
    }

    for (const { source, count } of sources) {
      doc.text(`${SOURCE_LABELS[source]}: ${count}`);
    }
  }

  private drawCandidates(
    doc: PDFKit.PDFDocument,
    candidates: JobReportData['candidates'],
  ) {
    this.heading(doc, 'Candidatos');

    if (candidates.length === 0) {
      doc.fillColor(MUTED).text('Nenhum candidato nesta vaga.');
      return;
    }

    const rows = [...candidates].sort(
      (first, second) => (second.matchScore ?? -1) - (first.matchScore ?? -1),
    );

    for (const candidate of rows) {
      if (doc.y > doc.page.height - 80) {
        doc.addPage();
      }

      const y = doc.y;
      const rightX = doc.page.width - MARGIN;

      doc
        .fillColor('#111827')
        .fontSize(10)
        .text(candidate.name, MARGIN, y, { width: 240, lineBreak: false });
      doc
        .fillColor(MUTED)
        .text(STAGE_LABELS[candidate.stage], MARGIN + 250, y, {
          width: 120,
          lineBreak: false,
        });
      doc.text(
        candidate.matchScore === null
          ? '—'
          : `${candidate.matchScore}% de adesão`,
        rightX - 110,
        y,
        { width: 110, align: 'right', lineBreak: false },
      );
      doc.y = y + 16;
      doc.x = MARGIN;
    }
  }
}
