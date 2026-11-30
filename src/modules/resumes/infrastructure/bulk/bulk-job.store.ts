import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../../infrastructure/prisma/prisma.service';

const JOB_RETENTION_MS = 60 * 60 * 1000;
/** Sem nenhuma atualização por este tempo, o lote é considerado interrompido (ex.: servidor reiniciado). */
const STALE_JOB_MS = 15 * 60 * 1000;

export interface BulkJobProgress {
  ownerId: string;
  companyId: string;
  total: number;
  processed: number;
  processing: number;
  errors: number;
  done: boolean;
}

/**
 * Progresso dos lotes guardado no banco: qualquer servidor responde ao status
 * e o histórico sobrevive a reinícios. Os arquivos em si continuam sendo
 * processados pelo servidor que recebeu o upload.
 */
@Injectable()
export class BulkJobStore {
  constructor(private readonly prisma: PrismaService) {}

  async create(
    id: string,
    job: { ownerId: string; companyId: string; total: number },
  ): Promise<void> {
    await this.prisma.bulkUploadJob.create({
      data: { id, ...job, processing: job.total },
    });

    void this.purgeOld();
  }

  async recordSuccess(id: string): Promise<void> {
    await this.prisma.bulkUploadJob.update({
      where: { id },
      data: { processed: { increment: 1 }, processing: { decrement: 1 } },
    });
  }

  async recordError(id: string): Promise<void> {
    await this.prisma.bulkUploadJob.update({
      where: { id },
      data: { errors: { increment: 1 }, processing: { decrement: 1 } },
    });
  }

  async finish(id: string): Promise<void> {
    await this.prisma.bulkUploadJob.update({
      where: { id },
      data: { done: true },
    });
  }

  async find(id: string): Promise<BulkJobProgress | null> {
    const job = await this.prisma.bulkUploadJob.findUnique({ where: { id } });

    if (!job) {
      return null;
    }

    const isInterrupted =
      !job.done && Date.now() - job.updatedAt.getTime() > STALE_JOB_MS;

    return {
      ownerId: job.ownerId,
      companyId: job.companyId,
      total: job.total,
      processed: job.processed,
      // Lote interrompido: o que ficou pendente é contado como erro.
      processing: isInterrupted ? 0 : job.processing,
      errors: isInterrupted ? job.errors + job.processing : job.errors,
      done: job.done || isInterrupted,
    };
  }

  private async purgeOld(): Promise<void> {
    try {
      await this.prisma.bulkUploadJob.deleteMany({
        where: { createdAt: { lt: new Date(Date.now() - JOB_RETENTION_MS) } },
      });
    } catch {
      // Limpeza é oportunista; falhar aqui não pode afetar o upload.
    }
  }
}
