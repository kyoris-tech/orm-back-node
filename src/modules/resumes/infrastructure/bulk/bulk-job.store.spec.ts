import { BulkJobStore } from './bulk-job.store';

function buildStore(job: Record<string, unknown> | null) {
  const prisma = {
    bulkUploadJob: {
      create: jest.fn().mockResolvedValue({}),
      update: jest.fn().mockResolvedValue({}),
      deleteMany: jest.fn().mockResolvedValue({}),
      findUnique: jest.fn().mockResolvedValue(job),
    },
  };

  return { store: new BulkJobStore(prisma as never), prisma };
}

const baseJob = {
  ownerId: 'u',
  companyId: 'c',
  total: 10,
  processed: 4,
  processing: 5,
  errors: 1,
  done: false,
};

describe('BulkJobStore', () => {
  it('conta sucessos e erros com incremento atômico no banco', async () => {
    const { store, prisma } = buildStore(null);

    await store.recordSuccess('j');
    await store.recordError('j');

    expect(prisma.bulkUploadJob.update).toHaveBeenNthCalledWith(1, {
      where: { id: 'j' },
      data: { processed: { increment: 1 }, processing: { decrement: 1 } },
    });
    expect(prisma.bulkUploadJob.update).toHaveBeenNthCalledWith(2, {
      where: { id: 'j' },
      data: { errors: { increment: 1 }, processing: { decrement: 1 } },
    });
  });

  it('devolve null para lote inexistente', async () => {
    const { store } = buildStore(null);

    await expect(store.find('x')).resolves.toBeNull();
  });

  it('lote em andamento recente mantém o progresso', async () => {
    const { store } = buildStore({ ...baseJob, updatedAt: new Date() });

    await expect(store.find('j')).resolves.toMatchObject({
      processing: 5,
      errors: 1,
      done: false,
    });
  });

  it('lote parado há muito tempo vira concluído e o pendente conta como erro', async () => {
    const { store } = buildStore({
      ...baseJob,
      updatedAt: new Date(Date.now() - 60 * 60 * 1000),
    });

    await expect(store.find('j')).resolves.toMatchObject({
      processed: 4,
      processing: 0,
      errors: 6,
      done: true,
    });
  });
});
