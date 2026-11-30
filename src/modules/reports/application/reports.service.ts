import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { PlanLimitsService } from '../../plans/application/plan-limits.service';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user';
import {
  buildFunnelRow,
  buildRecruitmentReport,
  countSources,
  type ReportProcess,
  type SourceRow,
} from '../domain/report-builder';

const PROCESS_SELECT = {
  id: true,
  status: true,
  createdAt: true,
  concludedAt: true,
  selectedResumeId: true,
  stayed30Days: true,
  stayed60Days: true,
  stayed90Days: true,
  createdBy: { select: { id: true, name: true } },
  jobOpening: { select: { id: true, title: true } },
  candidates: {
    select: {
      stage: true,
      resume: { select: { costBrl: true, source: true } },
    },
  },
} as const;

@Injectable()
export class ReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly planLimitsService: PlanLimitsService,
  ) {}

  async getRecruitmentReport(user: AuthenticatedUser) {
    await this.planLimitsService.assertFeatureEnabled(
      user.companyId,
      'reports',
    );

    const [processes, sourceGroups] = await Promise.all([
      this.prisma.selectionProcess.findMany({
        where: { companyId: user.companyId },
        select: PROCESS_SELECT,
      }),
      this.prisma.resume.groupBy({
        by: ['source'],
        where: { companyId: user.companyId, deletedAt: null },
        _count: { _all: true },
      }),
    ]);

    const sources: SourceRow[] = sourceGroups
      .map((group) => ({ source: group.source, count: group._count._all }))
      .sort((first, second) => second.count - first.count);

    const report = buildRecruitmentReport(processes, sources);

    // Lista explícita: custo de IA e custo por contratação são métricas internas
    // da Orm e não saem para o cliente.
    return {
      funnel: report.funnel.map((row) => ({
        jobOpeningId: row.jobOpeningId,
        title: row.title,
        stages: row.stages,
        totalCandidates: row.totalCandidates,
        hires: row.hires,
        avgTimeToHireDays: row.avgTimeToHireDays,
      })),
      byRecruiter: report.byRecruiter,
      sources: report.sources,
      totals: {
        hires: report.totals.hires,
        avgTimeToHireDays: report.totals.avgTimeToHireDays,
        retention: report.totals.retention,
      },
    };
  }

  /** Dados de uma vaga para o relatório em PDF (sem anotações internas). */
  async getJobOpeningReport(jobOpeningId: string, user: AuthenticatedUser) {
    await this.planLimitsService.assertFeatureEnabled(
      user.companyId,
      'reports',
    );

    const jobOpening = await this.prisma.jobOpening.findFirst({
      where: { id: jobOpeningId, companyId: user.companyId },
      select: {
        id: true,
        title: true,
        status: true,
        createdAt: true,
        company: { select: { name: true } },
      },
    });

    if (!jobOpening) {
      throw new NotFoundException('Vaga não encontrada');
    }

    const processes = await this.prisma.selectionProcess.findMany({
      where: { companyId: user.companyId, jobOpeningId },
      select: {
        ...PROCESS_SELECT,
        candidates: {
          orderBy: { addedAt: 'asc' },
          select: {
            stage: true,
            matchScore: true,
            resume: {
              select: { fullName: true, costBrl: true, source: true },
            },
          },
        },
      },
    });

    const reportProcesses = processes as unknown as ReportProcess[];

    return {
      jobOpening,
      funnel: buildFunnelRow(jobOpening, reportProcesses),
      sources: countSources(reportProcesses),
      candidates: processes.flatMap((process) =>
        process.candidates.map((candidate) => ({
          name: candidate.resume.fullName ?? 'Candidato',
          stage: candidate.stage,
          matchScore: candidate.matchScore,
        })),
      ),
    };
  }
}
