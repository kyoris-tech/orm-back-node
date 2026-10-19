import type { AuthenticatedUser } from '../../../common/types/authenticated-user';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';
import { AuditLogService } from '../../audit-logs/application/audit-log.service';
import { PlanLimitsService } from '../../plans/application/plan-limits.service';
import { CreateJobOpeningDto } from '../presentation/dto/create-job-opening.dto';
import { UpdateJobOpeningDto } from '../presentation/dto/update-job-opening.dto';
import {
  buildPaginatedResult,
  parsePagination,
} from '../../../common/pagination/pagination';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';

type OwnedJobOpeningArgs = Pick<
  Prisma.JobOpeningDefaultArgs,
  'include' | 'select'
>;

const PUBLIC_CODE_LENGTH = 10;
const MAX_PUBLIC_CODE_ATTEMPTS = 5;

function generatePublicCode(): string {
  return randomBytes(8).toString('base64url').slice(0, PUBLIC_CODE_LENGTH);
}

function isUniqueConstraintViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

@Injectable()
export class JobOpeningService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditLogService: AuditLogService,
    private readonly planLimitsService: PlanLimitsService,
  ) {}

  private async findOwnedJobOpening<A extends OwnedJobOpeningArgs = object>(
    id: string,
    companyId: string,
    args?: A,
  ): Promise<Prisma.JobOpeningGetPayload<A>> {
    const jobOpening = await this.prisma.jobOpening.findFirst({
      ...args,
      where: { id, companyId },
    });

    if (!jobOpening) {
      throw new NotFoundException('Vaga não encontrada');
    }

    return jobOpening as Prisma.JobOpeningGetPayload<A>;
  }

  async create(dto: CreateJobOpeningDto, user: AuthenticatedUser) {
    await this.planLimitsService.assertFeatureEnabled(
      user.companyId,
      'jobOpenings',
    );

    const jobOpening = await this.createWithUniquePublicCode(dto, user);

    await this.auditLogService.create({
      entityType: 'JOB_OPENING',
      entityId: jobOpening.id,
      action: 'CREATE',
      newValue: jobOpening.title,
      performedByUserId: user.userId,
      performedByName: user.email,
    });

    return jobOpening;
  }

  async findAll(user: AuthenticatedUser, query: PaginationQueryDto = {}) {
    const { page, pageSize, skip, take } = parsePagination(
      query.page,
      query.pageSize,
    );
    const where = { companyId: user.companyId };

    const [jobOpenings, totalItems] = await this.prisma.$transaction([
      this.prisma.jobOpening.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        include: {
          _count: { select: { selectionProcesses: true } },
        },
        skip,
        take,
      }),
      this.prisma.jobOpening.count({ where }),
    ]);

    return buildPaginatedResult(jobOpenings, totalItems, page, pageSize);
  }

  async findOne(id: string, user: AuthenticatedUser) {
    const jobOpening = await this.findOwnedJobOpening(id, user.companyId, {
      include: {
        selectionProcesses: {
          orderBy: { createdAt: 'desc' },
          include: {
            _count: { select: { candidates: true } },
          },
        },
      },
    });

    return jobOpening;
  }

  async findAllPublicOpen() {
    const jobOpenings = await this.prisma.jobOpening.findMany({
      where: {
        status: 'OPEN',
        visibility: 'PUBLIC',
        company: { status: 'ACTIVE' },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        publicCode: true,
        title: true,
        workModel: true,
        contractType: true,
        salaryRange: true,
        requirements: true,
        createdAt: true,
        company: { select: { name: true } },
      },
    });

    return jobOpenings.map(({ company, ...rest }) => ({
      ...rest,
      companyName: company.name,
    }));
  }

  async findPublicByCode(code: string) {
    const jobOpening = await this.prisma.jobOpening.findUnique({
      where: { publicCode: code },
      select: {
        title: true,
        workModel: true,
        contractType: true,
        salaryRange: true,
        requirements: true,
        differentials: true,
        benefits: true,
        status: true,
        visibility: true,
        createdAt: true,
        company: { select: { name: true } },
      },
    });

    if (!jobOpening) {
      throw new NotFoundException('Vaga não encontrada');
    }

    const { company, ...rest } = jobOpening;

    return { ...rest, companyName: company.name };
  }

  async update(id: string, dto: UpdateJobOpeningDto, user: AuthenticatedUser) {
    const jobOpening = await this.findOwnedJobOpening(id, user.companyId);

    const updated = await this.prisma.jobOpening.update({
      where: { id },
      data: {
        title: dto.title,
        workModel: dto.workModel,
        contractType: dto.contractType,
        visibility: dto.visibility ?? jobOpening.visibility,
        salaryRange: dto.salaryRange,
        requirements: dto.requirements ?? [],
        differentials: dto.differentials ?? [],
        benefits: dto.benefits ?? [],
      },
    });

    await this.auditLogService.create({
      entityType: 'JOB_OPENING',
      entityId: jobOpening.id,
      action: 'UPDATE',
      oldValue: jobOpening.title,
      newValue: updated.title,
      performedByUserId: user.userId,
      performedByName: user.email,
    });

    if (updated.visibility !== jobOpening.visibility) {
      await this.auditLogService.create({
        entityType: 'JOB_OPENING',
        entityId: jobOpening.id,
        action: 'CHANGE_VISIBILITY',
        oldValue: jobOpening.visibility,
        newValue: updated.visibility,
        performedByUserId: user.userId,
        performedByName: user.email,
      });
    }

    return this.findOne(id, user);
  }

  async cancel(id: string, user: AuthenticatedUser) {
    const jobOpening = await this.findOwnedJobOpening(id, user.companyId);

    if (jobOpening.status !== 'OPEN') {
      throw new BadRequestException('Esta vaga não está mais em aberto');
    }

    const openProcesses = await this.prisma.selectionProcess.findMany({
      where: { jobOpeningId: id, status: 'OPEN' },
      select: { id: true, name: true },
    });

    await this.prisma.$transaction([
      this.prisma.jobOpening.update({
        where: { id },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      }),
      ...openProcesses.map((process) =>
        this.prisma.selectionProcess.update({
          where: { id: process.id },
          data: { status: 'CANCELLED', cancelledAt: new Date() },
        }),
      ),
    ]);

    await this.auditLogService.create({
      entityType: 'JOB_OPENING',
      entityId: jobOpening.id,
      action: 'CANCEL',
      oldValue: jobOpening.status,
      newValue: 'CANCELLED',
      performedByUserId: user.userId,
      performedByName: user.email,
    });

    for (const process of openProcesses) {
      await this.auditLogService.create({
        entityType: 'SELECTION_PROCESS',
        entityId: process.id,
        action: 'CANCEL',
        oldValue: 'OPEN',
        newValue: 'CANCELLED',
        performedByUserId: user.userId,
        performedByName: `${user.email} (vaga cancelada)`,
      });
    }

    return this.findOne(id, user);
  }

  async getOpenJobOpeningForApply(code: string) {
    const jobOpening = await this.prisma.jobOpening.findUnique({
      where: { publicCode: code },
      select: {
        id: true,
        title: true,
        requirements: true,
        differentials: true,
        companyId: true,
        status: true,
        company: { select: { status: true } },
      },
    });

    if (!jobOpening) {
      throw new NotFoundException('Vaga não encontrada');
    }

    if (
      jobOpening.status !== 'OPEN' ||
      jobOpening.company.status !== 'ACTIVE'
    ) {
      throw new BadRequestException(
        'Esta vaga não está mais recebendo candidaturas',
      );
    }

    return jobOpening;
  }

  private async createWithUniquePublicCode(
    dto: CreateJobOpeningDto,
    user: AuthenticatedUser,
  ) {
    for (let attempt = 1; attempt <= MAX_PUBLIC_CODE_ATTEMPTS; attempt += 1) {
      try {
        return await this.prisma.jobOpening.create({
          data: {
            title: dto.title,
            workModel: dto.workModel,
            contractType: dto.contractType,
            visibility: dto.visibility ?? 'PUBLIC',
            salaryRange: dto.salaryRange,
            requirements: dto.requirements ?? [],
            differentials: dto.differentials ?? [],
            benefits: dto.benefits ?? [],
            companyId: user.companyId,
            createdById: user.userId,
            publicCode: generatePublicCode(),
          },
        });
      } catch (error) {
        if (
          !isUniqueConstraintViolation(error) ||
          attempt === MAX_PUBLIC_CODE_ATTEMPTS
        ) {
          throw error;
        }
      }
    }

    throw new ConflictException(
      'Não foi possível gerar um código público único para a vaga',
    );
  }
}
