import type { AuthenticatedUser } from '../../../common/types/authenticated-user';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcrypt';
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

const ACCESS_CODE_SALT_ROUNDS = 10;
const MAX_FAILED_ACCESS_ATTEMPTS = 20;
const FAILED_ACCESS_WINDOW_MS = 15 * 60 * 1000;

export const ACCESS_CODE_REQUIRED = 'ACCESS_CODE_REQUIRED';
export const ACCESS_CODE_INVALID = 'ACCESS_CODE_INVALID';

/** Removes the access code hash from a record and exposes only whether one is set. */
function toOwnerView<T extends { accessCodeHash?: string | null }>(
  jobOpening: T,
): Omit<T, 'accessCodeHash'> & { hasAccessCode: boolean } {
  const { accessCodeHash, ...rest } = jobOpening;

  return { ...rest, hasAccessCode: Boolean(accessCodeHash) };
}

function isUniqueConstraintViolation(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

@Injectable()
export class JobOpeningService {
  private readonly failedAccessAttempts = new Map<
    string,
    { count: number; resetAt: number }
  >();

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

    if (jobOpening.accessCodeHash) {
      await this.auditLogService.create({
        entityType: 'JOB_OPENING',
        entityId: jobOpening.id,
        action: 'ACCESS_CODE_SET',
        oldValue: 'sem código de acesso',
        newValue: 'com código de acesso',
        performedByUserId: user.userId,
        performedByName: user.email,
      });
    }

    await this.auditLogService.create({
      entityType: 'JOB_OPENING',
      entityId: jobOpening.id,
      action: 'CREATE',
      newValue: jobOpening.title,
      performedByUserId: user.userId,
      performedByName: user.email,
    });

    return toOwnerView(jobOpening);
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

    return buildPaginatedResult(
      jobOpenings.map(toOwnerView),
      totalItems,
      page,
      pageSize,
    );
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

    return toOwnerView(jobOpening);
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

  async findPublicByCode(code: string, accessCode?: string) {
    const jobOpening = await this.prisma.jobOpening.findUnique({
      where: { publicCode: code },
      select: {
        accessCodeHash: true,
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

    await this.assertAccessCode(code, jobOpening, accessCode);

    const { company, ...rest } = jobOpening;

    // O hash do código nunca sai na resposta pública.
    return { ...rest, accessCodeHash: undefined, companyName: company.name };
  }

  /**
   * A PRIVATE job opening with an access code only opens (and accepts
   * applications) when the right code is sent. Without a code set, the link is enough.
   */
  private async assertAccessCode(
    publicCode: string,
    jobOpening: { visibility: string; accessCodeHash: string | null },
    accessCode?: string,
  ) {
    if (jobOpening.visibility !== 'PRIVATE' || !jobOpening.accessCodeHash) {
      return;
    }

    if (!accessCode) {
      throw new ForbiddenException({
        message: 'Esta vaga exige um código de acesso',
        code: ACCESS_CODE_REQUIRED,
      });
    }

    this.assertNotRateLimited(publicCode);

    const isValid = await bcrypt.compare(accessCode, jobOpening.accessCodeHash);

    if (!isValid) {
      this.registerFailedAccessAttempt(publicCode);

      throw new ForbiddenException({
        message: 'Código de acesso inválido',
        code: ACCESS_CODE_INVALID,
      });
    }

    this.failedAccessAttempts.delete(publicCode);
  }

  /** Nunca registra o valor do código, só que ele foi definido, trocado ou removido. */
  private describeAccessCodeChange(
    had: boolean,
    has: boolean,
    replaced: boolean,
  ): string | null {
    if (!had && has) return 'ACCESS_CODE_SET';
    if (had && !has) return 'ACCESS_CODE_REMOVE';
    if (had && has && replaced) return 'ACCESS_CODE_CHANGE';

    return null;
  }

  private assertNotRateLimited(publicCode: string) {
    const entry = this.failedAccessAttempts.get(publicCode);

    if (!entry) {
      return;
    }

    if (entry.resetAt <= Date.now()) {
      this.failedAccessAttempts.delete(publicCode);
      return;
    }

    if (entry.count >= MAX_FAILED_ACCESS_ATTEMPTS) {
      throw new HttpException(
        'Muitas tentativas com código inválido. Tente novamente em alguns minutos.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private registerFailedAccessAttempt(publicCode: string) {
    const entry = this.failedAccessAttempts.get(publicCode);

    if (!entry || entry.resetAt <= Date.now()) {
      this.failedAccessAttempts.set(publicCode, {
        count: 1,
        resetAt: Date.now() + FAILED_ACCESS_WINDOW_MS,
      });
      return;
    }

    entry.count += 1;
  }

  private async resolveAccessCodeHash(
    visibility: string,
    accessCode: string | null | undefined,
  ): Promise<string | null | undefined> {
    if (visibility !== 'PRIVATE' || accessCode === null) {
      return null;
    }

    if (accessCode === undefined) {
      return undefined;
    }

    return bcrypt.hash(accessCode, ACCESS_CODE_SALT_ROUNDS);
  }

  async update(id: string, dto: UpdateJobOpeningDto, user: AuthenticatedUser) {
    const jobOpening = await this.findOwnedJobOpening(id, user.companyId);

    const visibility = dto.visibility ?? jobOpening.visibility;
    const accessCodeHash = await this.resolveAccessCodeHash(
      visibility,
      dto.accessCode,
    );

    const updated = await this.prisma.jobOpening.update({
      where: { id },
      data: {
        title: dto.title,
        workModel: dto.workModel,
        contractType: dto.contractType,
        visibility,
        accessCodeHash,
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

    const hadAccessCode = Boolean(jobOpening.accessCodeHash);
    const hasAccessCode = Boolean(updated.accessCodeHash);
    const accessCodeAction = this.describeAccessCodeChange(
      hadAccessCode,
      hasAccessCode,
      typeof dto.accessCode === 'string',
    );

    if (accessCodeAction) {
      await this.auditLogService.create({
        entityType: 'JOB_OPENING',
        entityId: jobOpening.id,
        action: accessCodeAction,
        oldValue: hadAccessCode
          ? 'com código de acesso'
          : 'sem código de acesso',
        newValue: hasAccessCode
          ? 'com código de acesso'
          : 'sem código de acesso',
        performedByUserId: user.userId,
        performedByName: user.email,
      });
    }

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

  async getOpenJobOpeningForApply(code: string, accessCode?: string) {
    const jobOpening = await this.prisma.jobOpening.findUnique({
      where: { publicCode: code },
      select: {
        accessCodeHash: true,
        visibility: true,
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

    await this.assertAccessCode(code, jobOpening, accessCode);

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
    const visibility = dto.visibility ?? 'PUBLIC';
    const accessCodeHash = await this.resolveAccessCodeHash(
      visibility,
      dto.accessCode,
    );

    for (let attempt = 1; attempt <= MAX_PUBLIC_CODE_ATTEMPTS; attempt += 1) {
      try {
        return await this.prisma.jobOpening.create({
          data: {
            title: dto.title,
            workModel: dto.workModel,
            contractType: dto.contractType,
            visibility,
            accessCodeHash,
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
