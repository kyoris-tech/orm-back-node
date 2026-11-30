/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment -- mocks do Prisma em teste */
import { NotFoundException } from '@nestjs/common';
import {
  CandidatesService,
  hashDeletionToken,
  normalizeEmail,
} from './candidates.service';

function build() {
  const prisma = {
    candidate: {
      create: jest.fn().mockResolvedValue({ id: 'new' }),
      upsert: jest.fn().mockResolvedValue({ id: 'same' }),
      update: jest.fn().mockResolvedValue({}),
      findFirst: jest.fn(),
    },
    resume: {
      findMany: jest.fn().mockResolvedValue([{ id: 'r1' }, { id: 'r2' }]),
      updateMany: jest.fn().mockReturnValue('resume-update'),
    },
    selectionProcessCandidate: {
      updateMany: jest.fn().mockReturnValue('entries-update'),
    },
    auditLog: { create: jest.fn().mockReturnValue('audit') },
    $transaction: jest.fn().mockResolvedValue([]),
  };

  return { service: new CandidatesService(prisma as never), prisma };
}

describe('CandidatesService', () => {
  describe('findOrCreateForResume', () => {
    it('reaproveita a pessoa pelo e-mail normalizado dentro da empresa', async () => {
      const { service, prisma } = build();

      const id = await service.findOrCreateForResume('c1', {
        fullName: ' Maria ',
        email: '  Maria@X.com ',
        phones: ['(11) 99999-0000'],
      });

      expect(id).toBe('same');
      expect(prisma.candidate.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { companyId_email: { companyId: 'c1', email: 'maria@x.com' } },
          create: expect.objectContaining({
            fullName: 'Maria',
            email: 'maria@x.com',
          }),
        }),
      );
    });

    it('sem e-mail cria um candidato novo para cada currículo', async () => {
      const { service, prisma } = build();

      await expect(
        service.findOrCreateForResume('c1', {
          fullName: 'Sem Email',
          email: ' ',
        }),
      ).resolves.toBe('new');
      expect(prisma.candidate.upsert).not.toHaveBeenCalled();
    });
  });

  describe('consentimento e exclusão', () => {
    it('grava o aceite e guarda só o hash do token entregue ao candidato', async () => {
      const { service, prisma } = build();

      const token = await service.recordPublicConsent('cand1');
      const { data } = prisma.candidate.update.mock.calls[0][0];

      expect(token.length).toBeGreaterThanOrEqual(40);
      expect(data.deletionTokenHash).toBe(hashDeletionToken(token));
      expect(data.deletionTokenHash).not.toBe(token);
      expect(data).toMatchObject({
        consentVersion: 'lgpd-v1',
        consentSource: 'PUBLIC_APPLICATION',
      });
      expect(data.consentGivenAt).toBeInstanceOf(Date);
    });

    it('apaga os dados pessoais, mantém o processo e registra sem dado pessoal', async () => {
      const { service, prisma } = build();
      prisma.candidate.findFirst.mockResolvedValue({
        id: 'cand1',
        companyId: 'c1',
      });

      await service.eraseByToken('meu-token');

      expect(prisma.candidate.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { deletionTokenHash: hashDeletionToken('meu-token') },
        }),
      );
      expect(prisma.resume.updateMany.mock.calls[0][0].data).toEqual({
        fullName: null,
        email: null,
        fileName: 'removido',
        dataJson: {},
      });
      expect(
        prisma.selectionProcessCandidate.updateMany.mock.calls[0][0],
      ).toMatchObject({
        where: { resumeId: { in: ['r1', 'r2'] } },
        data: { notes: null, tags: [], rejectionReason: null },
      });
      const candidateData = prisma.candidate.update.mock.calls[0][0].data;
      expect(candidateData).toMatchObject({
        fullName: null,
        email: null,
        phone: null,
        deletionTokenHash: null,
      });
      expect(candidateData.anonymizedAt).toBeInstanceOf(Date);
      expect(
        JSON.stringify(prisma.auditLog.create.mock.calls[0][0]),
      ).not.toMatch(/@/);
      expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    });

    it('recusa token desconhecido ou já usado', async () => {
      const { service, prisma } = build();
      prisma.candidate.findFirst.mockResolvedValue(null);

      await expect(service.eraseByToken('x')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(prisma.$transaction).not.toHaveBeenCalled();
    });
  });

  it('normalizeEmail', () => {
    expect(normalizeEmail(' A@B.COM ')).toBe('a@b.com');
    expect(normalizeEmail('  ')).toBeNull();
    expect(normalizeEmail(null)).toBeNull();
  });
});
