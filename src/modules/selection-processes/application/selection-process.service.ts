import type { Prisma } from '@prisma/client';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user';
import type { ResumeData } from '../../resumes/domain/resume-data';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { AuditLogService } from '../../audit-logs/application/audit-log.service';
import { PlanLimitsService } from '../../plans/application/plan-limits.service';
import { CreateSelectionProcessDto } from '../presentation/dto/create-selection-process.dto';
import { LinkJobOpeningDto } from '../presentation/dto/link-job-opening.dto';
import { AddCandidatesDto } from '../presentation/dto/add-candidates.dto';
import { ConcludeSelectionProcessDto } from '../presentation/dto/conclude-selection-process.dto';
import { LinkCandidateToJobOpeningDto } from '../presentation/dto/link-candidate-to-job-opening.dto';
import {
  buildPaginatedResult,
  parsePagination,
} from '../../../common/pagination/pagination';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { scoreJobMatch } from '../../matching/matching';
import { UpdateCandidateDto } from '../presentation/dto/update-candidate.dto';
import { UpdateStagesDto } from '../presentation/dto/update-stages.dto';
import { UpdateHireOutcomeDto } from '../presentation/dto/update-hire-outcome.dto';
import type { CandidateStage } from '@prisma/client';

const STAGE_ORDER: CandidateStage[] = [
  'SCREENING',
  'INTERVIEW',
  'TEST',
  'OFFER',
  'HIRED',
  'REJECTED',
];
const REQUIRED_STAGES: CandidateStage[] = ['SCREENING', 'HIRED', 'REJECTED'];

type EventInput = Prisma.SelectionProcessCandidateEventCreateManyInput;

const STAGE_LABELS: Record<CandidateStage, string> = {
  SCREENING: 'Triagem',
  INTERVIEW: 'Entrevista',
  TEST: 'Teste',
  OFFER: 'Proposta',
  HIRED: 'Contratado',
  REJECTED: 'Reprovado',
};

function formatAuditDateTime(value: Date): string {
  return value.toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

type OwnedProcessArgs = Pick<
  Prisma.SelectionProcessDefaultArgs,
  'include' | 'select'
>;

const jobOpeningSelect = { id: true, title: true, status: true };
const selectedResumeSelect = { id: true, fullName: true, dataJson: true };
const summaryInclude = {
  _count: { select: { candidates: true } },
  jobOpening: { select: jobOpeningSelect },
  selectedResume: { select: selectedResumeSelect },
};

@Injectable()
export class SelectionProcessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogService: AuditLogService,
    private readonly planLimitsService: PlanLimitsService,
  ) {}

  private async findOwnedProcess<A extends OwnedProcessArgs = object>(
    id: string,
    companyId: string,
    args?: A,
  ): Promise<Prisma.SelectionProcessGetPayload<A>> {
    const process = await this.prisma.selectionProcess.findFirst({
      ...args,
      where: { id, companyId },
    });

    if (!process) {
      throw new NotFoundException('Processo seletivo não encontrado');
    }

    return process as Prisma.SelectionProcessGetPayload<A>;
  }

  async create(dto: CreateSelectionProcessDto, user: AuthenticatedUser) {
    await this.planLimitsService.assertFeatureEnabled(
      user.companyId,
      'selectionProcesses',
    );

    const uniqueResumeIds = Array.from(new Set(dto.resumeIds));

    const resumes = await this.prisma.resume.findMany({
      where: {
        id: { in: uniqueResumeIds },
        companyId: user.companyId,
        deletedAt: null,
      },
      select: { id: true, dataJson: true },
    });

    if (resumes.length === 0) {
      throw new NotFoundException(
        'Nenhum currículo válido foi encontrado para esta empresa',
      );
    }

    const jobOpening = dto.jobOpeningId
      ? await this.assertJobOpeningBelongsToCompany(
          dto.jobOpeningId,
          user.companyId,
        )
      : null;

    const process = await this.prisma.selectionProcess.create({
      data: {
        name: dto.name,
        companyId: user.companyId,
        createdById: user.userId,
        jobOpeningId: dto.jobOpeningId,
        candidates: {
          create: resumes.map((resume) => ({
            resumeId: resume.id,
            matchScore: jobOpening
              ? this.calculateJobMatchScore(resume, jobOpening)
              : null,
          })),
        },
      },
      include: summaryInclude,
    });

    await this.recordAdded(process.id, user);

    await this.auditLogService.create({
      entityType: 'SELECTION_PROCESS',
      entityId: process.id,
      action: 'CREATE',
      newValue: process.name,
      performedByUserId: user.userId,
      performedByName: user.email,
    });

    return process;
  }

  async findAll(user: AuthenticatedUser, query: PaginationQueryDto = {}) {
    const { page, pageSize, skip, take } = parsePagination(
      query.page,
      query.pageSize,
    );
    const where = { companyId: user.companyId };

    const [processes, totalItems] = await this.prisma.$transaction([
      this.prisma.selectionProcess.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: summaryInclude,
        skip,
        take,
      }),
      this.prisma.selectionProcess.count({ where }),
    ]);

    return buildPaginatedResult(processes, totalItems, page, pageSize);
  }

  async findOne(id: string, user: AuthenticatedUser) {
    const process = await this.findOwnedProcess(id, user.companyId, {
      include: {
        candidates: {
          orderBy: { addedAt: 'desc' },
          include: {
            resume: {
              include: {
                candidate: {
                  select: { consentGivenAt: true, consentVersion: true },
                },
              },
            },
          },
        },
        jobOpening: {
          select: {
            ...jobOpeningSelect,
            requirements: true,
            differentials: true,
          },
        },
        selectedResume: { select: selectedResumeSelect },
      },
    });

    const { jobOpening } = process;

    if (!jobOpening) {
      return process;
    }

    return {
      ...process,
      candidates: process.candidates.map((candidate) => {
        const { score, details } = scoreJobMatch(
          this.buildResumeSearchableText(candidate.resume),
          jobOpening,
        );

        return {
          ...candidate,
          matchScore: score,
          matchDetails: details,
        };
      }),
    };
  }

  async cancel(id: string, user: AuthenticatedUser) {
    const process = await this.findOwnedProcess(id, user.companyId);

    if (process.status !== 'OPEN') {
      throw new BadRequestException(
        'Este processo seletivo não está mais em andamento',
      );
    }

    await this.prisma.selectionProcess.update({
      where: { id },
      data: { status: 'CANCELLED', cancelledAt: new Date() },
    });

    await this.closeLinkedJobOpeningIfNoOpenProcesses(
      process.jobOpeningId,
      user,
    );

    await this.auditLogService.create({
      entityType: 'SELECTION_PROCESS',
      entityId: process.id,
      action: 'CANCEL',
      oldValue: process.status,
      newValue: 'CANCELLED',
      performedByUserId: user.userId,
      performedByName: user.email,
    });

    return this.getSummary(id);
  }

  async close(id: string, user: AuthenticatedUser) {
    const process = await this.findOwnedProcess(id, user.companyId);

    if (process.status !== 'OPEN') {
      throw new BadRequestException(
        'Este processo seletivo não está mais em andamento',
      );
    }

    await this.prisma.selectionProcess.update({
      where: { id },
      data: { status: 'CLOSED', closedAt: new Date() },
    });

    await this.closeLinkedJobOpeningIfNoOpenProcesses(
      process.jobOpeningId,
      user,
    );

    await this.auditLogService.create({
      entityType: 'SELECTION_PROCESS',
      entityId: process.id,
      action: 'CLOSE',
      oldValue: process.status,
      newValue: 'CLOSED',
      performedByUserId: user.userId,
      performedByName: user.email,
    });

    return this.getSummary(id);
  }

  async conclude(
    id: string,
    dto: ConcludeSelectionProcessDto,
    user: AuthenticatedUser,
  ) {
    const process = await this.findOwnedProcess(id, user.companyId, {
      include: {
        candidates: { select: { id: true, resumeId: true, stage: true } },
      },
    });

    if (process.status !== 'OPEN') {
      throw new BadRequestException(
        'Este processo seletivo não está mais em andamento',
      );
    }

    const hiredEntry = process.candidates.find(
      (candidate) => candidate.resumeId === dto.resumeId,
    );

    if (!hiredEntry) {
      throw new BadRequestException(
        'O candidato selecionado não faz parte deste processo seletivo',
      );
    }

    await this.prisma.$transaction([
      this.prisma.selectionProcess.update({
        where: { id },
        data: {
          status: 'CONCLUDED',
          selectedResumeId: dto.resumeId,
          concludedAt: new Date(),
        },
      }),
      this.prisma.selectionProcessCandidate.updateMany({
        where: { selectionProcessId: id, resumeId: dto.resumeId },
        data: {
          stage: 'HIRED',
          stageChangedAt: new Date(),
          rejectionReason: null,
        },
      }),
    ]);

    if (hiredEntry.stage !== 'HIRED') {
      await this.recordEvents([
        {
          entryId: hiredEntry.id,
          selectionProcessId: id,
          type: 'STAGE_CHANGED',
          fromStage: hiredEntry.stage,
          toStage: 'HIRED',
          performedByUserId: user.userId,
          performedByName: user.email,
        },
      ]);
    }

    await this.closeLinkedJobOpeningIfNoOpenProcesses(
      process.jobOpeningId,
      user,
    );

    await this.auditLogService.create({
      entityType: 'SELECTION_PROCESS',
      entityId: process.id,
      action: 'CONCLUDE',
      oldValue: process.status,
      newValue: 'CONCLUDED',
      performedByUserId: user.userId,
      performedByName: user.email,
    });

    return this.getSummary(id);
  }

  async updateStages(
    id: string,
    dto: UpdateStagesDto,
    user: AuthenticatedUser,
  ) {
    const process = await this.findOwnedProcess(id, user.companyId, {
      include: { candidates: { select: { stage: true } } },
    });

    if (process.status !== 'OPEN') {
      throw new BadRequestException(
        'Este processo seletivo não está mais em andamento',
      );
    }

    const wanted = new Set<CandidateStage>([...dto.stages, ...REQUIRED_STAGES]);
    const stages = STAGE_ORDER.filter((stage) => wanted.has(stage));

    const blocked = process.candidates.some(
      (candidate) => !stages.includes(candidate.stage),
    );

    if (blocked) {
      throw new BadRequestException(
        'Há candidatos em etapas que você está removendo. Mova-os antes de desativar a etapa.',
      );
    }

    await this.prisma.selectionProcess.update({
      where: { id },
      data: { stages },
    });

    if (stages.join() !== process.stages.join()) {
      await this.auditLogService.create({
        entityType: 'SELECTION_PROCESS',
        entityId: id,
        action: 'UPDATE_STAGES',
        oldValue: process.stages.map((stage) => STAGE_LABELS[stage]).join(', '),
        newValue: stages.map((stage) => STAGE_LABELS[stage]).join(', '),
        performedByUserId: user.userId,
        performedByName: user.email,
      });
    }

    return this.findOne(id, user);
  }

  async updateCandidate(
    id: string,
    candidateId: string,
    dto: UpdateCandidateDto,
    user: AuthenticatedUser,
  ) {
    const process = await this.findOwnedProcess(id, user.companyId);

    if (process.status !== 'OPEN') {
      throw new BadRequestException(
        'Este processo seletivo não está mais em andamento',
      );
    }

    const entry = await this.prisma.selectionProcessCandidate.findFirst({
      where: { id: candidateId, selectionProcessId: id },
      include: { resume: { select: { fullName: true } } },
    });

    if (!entry) {
      throw new NotFoundException('Candidato não encontrado neste processo');
    }

    if (dto.stage && !process.stages.includes(dto.stage)) {
      throw new BadRequestException('Esta etapa não está ativa neste processo');
    }

    const stage = dto.stage ?? entry.stage;
    const data: Prisma.SelectionProcessCandidateUpdateInput = {};

    if (dto.stage && dto.stage !== entry.stage) {
      data.stage = dto.stage;
      data.stageChangedAt = new Date();
    }

    if (dto.notes !== undefined) {
      data.notes = dto.notes?.trim() || null;
    }

    if (dto.tags !== undefined) {
      data.tags = [
        ...new Set(dto.tags.map((tag) => tag.trim()).filter(Boolean)),
      ];
    }

    if (stage !== 'REJECTED') {
      data.rejectionReason = null;
    } else if (dto.rejectionReason !== undefined) {
      data.rejectionReason = dto.rejectionReason?.trim() || null;
    }

    if (dto.interviewAt !== undefined) {
      if (dto.interviewAt === null) {
        data.interviewAt = null;
        data.interviewLocation = null;
        data.interviewReminderMinutes = null;
      } else {
        data.interviewAt = new Date(dto.interviewAt);

        if (dto.interviewLocation !== undefined) {
          data.interviewLocation = dto.interviewLocation?.trim() || null;
        }

        if (dto.interviewReminderMinutes !== undefined) {
          data.interviewReminderMinutes = dto.interviewReminderMinutes;
        }
      }
    }

    await this.prisma.selectionProcessCandidate.update({
      where: { id: candidateId },
      data,
    });

    if (data.stage && data.stage !== entry.stage) {
      await this.recordEvents([
        {
          entryId: candidateId,
          selectionProcessId: id,
          type: 'STAGE_CHANGED',
          fromStage: entry.stage,
          toStage: data.stage as CandidateStage,
          performedByUserId: user.userId,
          performedByName: user.email,
        },
      ]);
    }

    await this.auditCandidateChanges(id, entry, data, user);

    return this.findOne(id, user);
  }

  /** Registra só o que mudou de fato. Anotações não têm o texto copiado para o log. */
  private async auditCandidateChanges(
    processId: string,
    entry: {
      stage: CandidateStage;
      notes: string | null;
      tags: string[];
      rejectionReason: string | null;
      interviewAt: Date | null;
      resume: { fullName: string | null };
    },
    data: Prisma.SelectionProcessCandidateUpdateInput,
    user: AuthenticatedUser,
  ) {
    const name = entry.resume.fullName ?? 'Candidato';
    const events: { action: string; oldValue: string; newValue: string }[] = [];

    if (data.stage && data.stage !== entry.stage) {
      const newStage = data.stage as CandidateStage;
      const reason =
        newStage === 'REJECTED' && typeof data.rejectionReason === 'string'
          ? ` (motivo: ${data.rejectionReason})`
          : '';

      events.push({
        action: 'MOVE_CANDIDATE',
        oldValue: `${name}: ${STAGE_LABELS[entry.stage]}`,
        newValue: `${name}: ${STAGE_LABELS[newStage]}${reason}`,
      });
    } else if (
      typeof data.rejectionReason === 'string' &&
      data.rejectionReason !== entry.rejectionReason
    ) {
      events.push({
        action: 'CHANGE_REJECTION_REASON',
        oldValue: `${name}: ${entry.rejectionReason ?? 'sem motivo'}`,
        newValue: `${name}: ${data.rejectionReason}`,
      });
    }

    if (data.notes !== undefined && data.notes !== entry.notes) {
      events.push({
        action: 'UPDATE_CANDIDATE_NOTES',
        oldValue: `${name}: ${entry.notes ? 'com anotações' : 'sem anotações'}`,
        newValue: `${name}: ${data.notes ? 'anotações alteradas' : 'anotações removidas'}`,
      });
    }

    if (
      Array.isArray(data.tags) &&
      data.tags.join('|') !== entry.tags.join('|')
    ) {
      events.push({
        action: 'UPDATE_CANDIDATE_TAGS',
        oldValue: `${name}: ${entry.tags.join(', ') || 'sem etiquetas'}`,
        newValue: `${name}: ${data.tags.join(', ') || 'sem etiquetas'}`,
      });
    }

    if (data.interviewAt !== undefined) {
      const newDate = data.interviewAt as Date | null;

      if (newDate?.getTime() !== entry.interviewAt?.getTime()) {
        events.push({
          action: 'SCHEDULE_INTERVIEW',
          oldValue: `${name}: ${entry.interviewAt ? formatAuditDateTime(entry.interviewAt) : 'sem entrevista'}`,
          newValue: `${name}: ${newDate ? formatAuditDateTime(newDate) : 'entrevista removida'}`,
        });
      }
    }

    for (const event of events) {
      await this.auditLogService.create({
        entityType: 'SELECTION_PROCESS',
        entityId: processId,
        ...event,
        performedByUserId: user.userId,
        performedByName: user.email,
      });
    }
  }

  async candidateHistory(resumeId: string, user: AuthenticatedUser) {
    const resume = await this.prisma.resume.findFirst({
      where: { id: resumeId, companyId: user.companyId },
      select: { candidateId: true },
    });

    const entries = await this.prisma.selectionProcessCandidate.findMany({
      where: {
        selectionProcess: { companyId: user.companyId },
        // A pessoa pode ter mais de um currículo: o histórico segue a pessoa.
        ...(resume?.candidateId
          ? { resume: { candidateId: resume.candidateId } }
          : { resumeId }),
      },
      orderBy: { addedAt: 'desc' },
      select: {
        resumeId: true,
        stage: true,
        rejectionReason: true,
        addedAt: true,
        selectionProcess: {
          select: {
            id: true,
            name: true,
            status: true,
            selectedResumeId: true,
            jobOpening: { select: { title: true } },
          },
        },
      },
    });

    return entries.map((entry) => {
      const process = entry.selectionProcess;

      let outcome:
        | 'HIRED'
        | 'REJECTED'
        | 'NOT_SELECTED'
        | 'PROCESS_ENDED'
        | 'IN_PROGRESS';

      if (process.selectedResumeId === entry.resumeId) {
        outcome = 'HIRED';
      } else if (entry.stage === 'REJECTED') {
        outcome = 'REJECTED';
      } else if (process.status === 'OPEN') {
        outcome = 'IN_PROGRESS';
      } else if (process.status === 'CONCLUDED') {
        outcome = 'NOT_SELECTED';
      } else {
        outcome = 'PROCESS_ENDED';
      }

      return {
        processId: process.id,
        processName: process.name,
        jobOpeningTitle: process.jobOpening?.title ?? null,
        processStatus: process.status,
        stage: entry.stage,
        rejectionReason: entry.rejectionReason,
        outcome,
        addedAt: entry.addedAt,
      };
    });
  }

  private async recordEvents(events: EventInput[]) {
    if (events.length > 0) {
      await this.prisma.selectionProcessCandidateEvent.createMany({
        data: events,
      });
    }
  }

  /** Grava o evento "entrou no processo" para quem ainda não tem nenhum evento. */
  private async recordAdded(processId: string, user: AuthenticatedUser | null) {
    const withoutEvents = await this.prisma.selectionProcessCandidate.findMany({
      where: { selectionProcessId: processId, events: { none: {} } },
      select: { id: true, stage: true },
    });

    await this.recordEvents(
      withoutEvents.map((entry) => ({
        entryId: entry.id,
        selectionProcessId: processId,
        type: 'ADDED' as const,
        toStage: entry.stage,
        performedByUserId: user?.userId ?? null,
        performedByName: user?.email ?? 'candidatura pública',
      })),
    );
  }

  async candidateEvents(
    id: string,
    candidateId: string,
    user: AuthenticatedUser,
  ) {
    await this.findOwnedProcess(id, user.companyId);

    return this.prisma.selectionProcessCandidateEvent.findMany({
      where: { selectionProcessId: id, entryId: candidateId },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        type: true,
        fromStage: true,
        toStage: true,
        performedByName: true,
        createdAt: true,
      },
    });
  }

  /** Pós-contratação: o contratado ficou 30, 60 e 90 dias? Só em processo concluído. */
  async updateHireOutcome(
    id: string,
    dto: UpdateHireOutcomeDto,
    user: AuthenticatedUser,
  ) {
    const process = await this.findOwnedProcess(id, user.companyId);

    if (process.status !== 'CONCLUDED' || !process.selectedResumeId) {
      throw new BadRequestException(
        'O acompanhamento pós-contratação só vale para processos concluídos com um contratado',
      );
    }

    const data: Prisma.SelectionProcessUpdateInput = {
      hireOutcomeUpdatedAt: new Date(),
    };
    const changes: string[] = [];
    const milestones = [
      ['stayed30Days', 30],
      ['stayed60Days', 60],
      ['stayed90Days', 90],
    ] as const;

    for (const [field, days] of milestones) {
      const value = dto[field];

      if (value !== undefined && value !== process[field]) {
        data[field] = value;
        changes.push(
          `${days} dias: ${value === null ? 'não informado' : value ? 'ficou' : 'saiu'}`,
        );
      }
    }

    if (changes.length === 0) {
      return this.getSummary(id);
    }

    await this.prisma.selectionProcess.update({ where: { id }, data });

    await this.auditLogService.create({
      entityType: 'SELECTION_PROCESS',
      entityId: id,
      action: 'UPDATE_HIRE_OUTCOME',
      newValue: changes.join('; '),
      performedByUserId: user.userId,
      performedByName: user.email,
    });

    return this.getSummary(id);
  }

  async linkJobOpening(
    id: string,
    dto: LinkJobOpeningDto,
    user: AuthenticatedUser,
  ) {
    await this.findOwnedProcess(id, user.companyId);

    await this.assertJobOpeningBelongsToCompany(
      dto.jobOpeningId,
      user.companyId,
    );

    return this.prisma.selectionProcess.update({
      where: { id },
      data: { jobOpeningId: dto.jobOpeningId },
      include: summaryInclude,
    });
  }

  async addCandidates(
    id: string,
    dto: AddCandidatesDto,
    user: AuthenticatedUser,
  ) {
    const process = await this.findOwnedProcess(id, user.companyId, {
      include: {
        jobOpening: { select: { requirements: true, differentials: true } },
      },
    });

    if (process.status !== 'OPEN') {
      throw new BadRequestException(
        'Não é possível adicionar candidatos a um processo que não está em andamento',
      );
    }

    const uniqueResumeIds = Array.from(new Set(dto.resumeIds));

    const resumes = await this.prisma.resume.findMany({
      where: {
        id: { in: uniqueResumeIds },
        companyId: user.companyId,
        deletedAt: null,
      },
      select: { id: true, dataJson: true },
    });

    if (resumes.length === 0) {
      throw new NotFoundException(
        'Nenhum currículo válido foi encontrado para esta empresa',
      );
    }

    const existingCandidates =
      await this.prisma.selectionProcessCandidate.findMany({
        where: {
          selectionProcessId: id,
          resumeId: { in: resumes.map((resume) => resume.id) },
        },
        select: { resumeId: true },
      });

    const existingResumeIds = new Set(
      existingCandidates.map((candidate) => candidate.resumeId),
    );
    const resumesToAdd = resumes.filter(
      (resume) => !existingResumeIds.has(resume.id),
    );

    if (resumesToAdd.length > 0) {
      await this.prisma.selectionProcessCandidate.createMany({
        data: resumesToAdd.map((resume) => ({
          selectionProcessId: id,
          resumeId: resume.id,
          matchScore: process.jobOpening
            ? this.calculateJobMatchScore(resume, process.jobOpening)
            : null,
        })),
      });

      await this.recordAdded(id, user);
    }

    return this.findOne(id, user);
  }

  /** Primeiro e-mail encontrado no texto bruto (sem IA), usado para barrar candidaturas duplicadas antes do custo de IA. */
  extractEmailFromText(text: string): string | null {
    const match = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    return match ? match[0] : null;
  }

  async assertNotAlreadyApplied(
    jobOpeningId: string,
    email: string | null | undefined,
  ) {
    const normalized = email?.trim();

    if (!normalized) {
      return;
    }

    const existing = await this.prisma.selectionProcessCandidate.findFirst({
      where: {
        selectionProcess: { jobOpeningId },
        resume: {
          deletedAt: null,
          email: { equals: normalized, mode: 'insensitive' },
        },
      },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException(
        'Já existe uma candidatura com este e-mail para esta vaga.',
      );
    }
  }

  async attachPublicApplication(
    jobOpening: {
      id: string;
      title: string;
      requirements: string[];
      differentials: string[];
      companyId: string;
    },
    resume: { id: string; dataJson: Prisma.JsonValue },
  ) {
    let process = await this.prisma.selectionProcess.findFirst({
      where: { jobOpeningId: jobOpening.id, status: 'OPEN' },
      orderBy: { createdAt: 'asc' },
    });

    if (!process) {
      process = await this.prisma.selectionProcess.create({
        data: {
          name: `Candidaturas — ${jobOpening.title}`,
          companyId: jobOpening.companyId,
          jobOpeningId: jobOpening.id,
        },
      });
    }

    await this.prisma.selectionProcessCandidate.upsert({
      where: {
        selectionProcessId_resumeId: {
          selectionProcessId: process.id,
          resumeId: resume.id,
        },
      },
      create: {
        selectionProcessId: process.id,
        resumeId: resume.id,
        matchScore: this.calculateJobMatchScore(resume, jobOpening),
      },
      update: {},
    });

    await this.recordAdded(process.id, null);

    return process;
  }

  async linkCandidateToJobOpening(
    dto: LinkCandidateToJobOpeningDto,
    user: AuthenticatedUser,
  ) {
    const resume = await this.prisma.resume.findFirst({
      where: { id: dto.resumeId, companyId: user.companyId, deletedAt: null },
      select: { id: true, fullName: true, dataJson: true },
    });

    if (!resume) {
      throw new NotFoundException('Currículo não encontrado');
    }

    const jobOpening = await this.prisma.jobOpening.findFirst({
      where: { id: dto.jobOpeningId, companyId: user.companyId },
      select: {
        id: true,
        title: true,
        requirements: true,
        differentials: true,
        companyId: true,
        status: true,
      },
    });

    if (!jobOpening) {
      throw new NotFoundException('Vaga não encontrada');
    }

    if (jobOpening.status !== 'OPEN') {
      throw new BadRequestException('Esta vaga não está mais em aberto');
    }

    const process = await this.attachPublicApplication(jobOpening, resume);

    await this.auditLogService.create({
      entityType: 'SELECTION_PROCESS',
      entityId: process.id,
      action: 'ADD_CANDIDATE',
      newValue: resume.fullName ?? resume.id,
      performedByUserId: user.userId,
      performedByName: user.email,
    });

    return this.findOne(process.id, user);
  }

  private async getSummary(id: string) {
    return this.prisma.selectionProcess.findUniqueOrThrow({
      where: { id },
      include: summaryInclude,
    });
  }

  private async closeLinkedJobOpeningIfNoOpenProcesses(
    jobOpeningId: string | null,
    user: AuthenticatedUser,
  ) {
    if (!jobOpeningId) {
      return;
    }

    const jobOpening = await this.prisma.jobOpening.findUnique({
      where: { id: jobOpeningId },
      select: { status: true },
    });

    if (!jobOpening || jobOpening.status !== 'OPEN') {
      return;
    }

    const remainingOpenProcesses = await this.prisma.selectionProcess.count({
      where: { jobOpeningId, status: 'OPEN' },
    });

    if (remainingOpenProcesses === 0) {
      await this.prisma.jobOpening.update({
        where: { id: jobOpeningId },
        data: { status: 'CLOSED' },
      });

      await this.auditLogService.create({
        entityType: 'JOB_OPENING',
        entityId: jobOpeningId,
        action: 'AUTO_CLOSE',
        oldValue: 'OPEN',
        newValue: 'CLOSED',
        performedByUserId: user.userId,
        performedByName: `${user.email} (sem processos seletivos em aberto)`,
      });
    }
  }

  private async assertJobOpeningBelongsToCompany(
    jobOpeningId: string,
    companyId: string,
  ) {
    const jobOpening = await this.prisma.jobOpening.findFirst({
      where: { id: jobOpeningId, companyId },
      select: { id: true, requirements: true, differentials: true },
    });

    if (!jobOpening) {
      throw new NotFoundException('Vaga não encontrada para esta empresa');
    }

    return jobOpening;
  }

  private buildResumeSearchableText(resume: {
    dataJson: Prisma.JsonValue;
  }): string {
    const data = (resume.dataJson ?? {}) as ResumeData;

    const experienceText = (data.experience ?? [])
      .map(
        (experience) =>
          `${experience.role ?? ''} ${(experience.description ?? []).join(' ')}`,
      )
      .join(' ');

    return `
      ${(data.skills ?? []).join(' ')}
      ${data.role ?? ''}
      ${data.summary ?? ''}
      ${data.qualifications ?? ''}
      ${(data.courses ?? []).join(' ')}
      ${experienceText}
    `.toLowerCase();
  }

  private calculateJobMatchScore(
    resume: { dataJson: Prisma.JsonValue },
    jobOpening: { requirements: string[]; differentials: string[] },
  ): number | null {
    return scoreJobMatch(this.buildResumeSearchableText(resume), jobOpening)
      .score;
  }
}
