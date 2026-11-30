import { createHash, randomBytes } from 'crypto';
import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../infrastructure/prisma/prisma.service';

/** Versão do texto de consentimento exibido ao candidato. Mudou o texto, mude a versão. */
export const CONSENT_VERSION = 'lgpd-v1';
export const PUBLIC_CONSENT_SOURCE = 'PUBLIC_APPLICATION';

const DELETION_TOKEN_BYTES = 32;
const ERASED_FILE_NAME = 'removido';

export function normalizeEmail(
  email: string | null | undefined,
): string | null {
  const normalized = email?.trim().toLowerCase();

  return normalized ? normalized : null;
}

export function hashDeletionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export interface CandidateIdentity {
  fullName?: string | null;
  email?: string | null;
  phones?: string[] | null;
}

@Injectable()
export class CandidatesService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Acha a pessoa pelo e-mail (dentro da empresa) ou cria uma nova.
   * Sem e-mail não há como saber se é a mesma pessoa, então cada currículo vira um candidato.
   */
  async findOrCreateForResume(
    companyId: string,
    identity: CandidateIdentity,
  ): Promise<string> {
    const email = normalizeEmail(identity.email);
    const fullName = identity.fullName?.trim() || null;
    const phone =
      identity.phones?.find((value) => value?.trim())?.trim() ?? null;

    if (!email) {
      const created = await this.prisma.candidate.create({
        data: { companyId, fullName, phone },
        select: { id: true },
      });

      return created.id;
    }

    const candidate = await this.prisma.candidate.upsert({
      where: { companyId_email: { companyId, email } },
      create: { companyId, email, fullName, phone },
      // O currículo mais recente atualiza nome e telefone.
      update: {
        ...(fullName ? { fullName } : {}),
        ...(phone ? { phone } : {}),
      },
      select: { id: true },
    });

    return candidate.id;
  }

  /**
   * Grava o aceite da candidatura pública e devolve, uma única vez, o token
   * com que o candidato pode pedir a exclusão dos próprios dados.
   */
  async recordPublicConsent(candidateId: string): Promise<string> {
    const token = randomBytes(DELETION_TOKEN_BYTES).toString('base64url');

    await this.prisma.candidate.update({
      where: { id: candidateId },
      data: {
        consentGivenAt: new Date(),
        consentVersion: CONSENT_VERSION,
        consentSource: PUBLIC_CONSENT_SOURCE,
        deletionTokenHash: hashDeletionToken(token),
      },
    });

    return token;
  }

  /**
   * Apaga os dados pessoais do candidato: currículos, anotações, etiquetas e
   * dados de contato. Os registros do processo ficam, sem identificar ninguém,
   * para não distorcer os números de funil e tempo de contratação.
   */
  async eraseByToken(token: string): Promise<void> {
    const candidate = await this.prisma.candidate.findFirst({
      where: { deletionTokenHash: hashDeletionToken(token) },
      select: { id: true, companyId: true },
    });

    if (!candidate) {
      throw new NotFoundException('Link de exclusão inválido ou já utilizado');
    }

    const resumes = await this.prisma.resume.findMany({
      where: { candidateId: candidate.id },
      select: { id: true },
    });
    const resumeIds = resumes.map((resume) => resume.id);

    await this.prisma.$transaction([
      this.prisma.resume.updateMany({
        where: { candidateId: candidate.id },
        data: {
          fullName: null,
          email: null,
          fileName: ERASED_FILE_NAME,
          dataJson: {},
        },
      }),
      this.prisma.selectionProcessCandidate.updateMany({
        where: { resumeId: { in: resumeIds } },
        data: {
          notes: null,
          tags: [],
          rejectionReason: null,
          interviewLocation: null,
        },
      }),
      this.prisma.candidate.update({
        where: { id: candidate.id },
        data: {
          fullName: null,
          email: null,
          phone: null,
          deletionTokenHash: null,
          anonymizedAt: new Date(),
        },
      }),
      this.prisma.auditLog.create({
        data: {
          entityType: 'CANDIDATE',
          entityId: candidate.id,
          action: 'ERASE_DATA',
          newValue: 'dados pessoais apagados a pedido do próprio candidato',
          performedByName: 'candidato',
        },
      }),
    ]);
  }
}
