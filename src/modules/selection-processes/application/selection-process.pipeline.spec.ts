import { BadRequestException } from '@nestjs/common';
import { SelectionProcessService } from './selection-process.service';

const USER = { userId: 'u1', email: 'a@b.c', companyId: 'c1' } as never;

function entry(stage: string, extra: Record<string, unknown> = {}) {
  return {
    id: 'e1',
    stage,
    notes: null,
    tags: [],
    rejectionReason: null,
    interviewAt: null,
    resume: { fullName: 'Maria' },
    ...extra,
  };
}

function buildService(overrides: {
  process?: Record<string, unknown>;
  entry?: Record<string, unknown> | null;
}) {
  const process = {
    id: 'p1',
    status: 'OPEN',
    stages: ['SCREENING', 'INTERVIEW', 'HIRED', 'REJECTED'],
    candidates: [],
    jobOpening: null,
    ...overrides.process,
  };
  const prisma = {
    selectionProcess: {
      findFirst: jest.fn().mockResolvedValue(process),
      update: jest.fn().mockResolvedValue({}),
    },
    selectionProcessCandidate: {
      findFirst: jest
        .fn()
        .mockResolvedValue(
          overrides.entry === undefined
            ? entry('SCREENING')
            : overrides.entry,
        ),
      update: jest.fn().mockResolvedValue({}),
    },
  };

  const audit = { create: jest.fn().mockResolvedValue({}) };
  const service = new SelectionProcessService(
    prisma as never,
    audit as never,
    {} as never,
  );
  jest.spyOn(service, 'findOne').mockResolvedValue({} as never);

  return { service, prisma, audit };
}

describe('SelectionProcessService pipeline', () => {
  describe('updateCandidate', () => {
    it('move o candidato e registra a data da mudança', async () => {
      const { service, prisma } = buildService({});

      await service.updateCandidate('p1', 'e1', { stage: 'INTERVIEW' }, USER);

      const { data } = prisma.selectionProcessCandidate.update.mock.calls[0][0];
      expect(data.stage).toBe('INTERVIEW');
      expect(data.stageChangedAt).toBeInstanceOf(Date);
      expect(data.rejectionReason).toBeNull();
    });

    it('recusa etapa desativada no processo', async () => {
      const { service } = buildService({});

      await expect(
        service.updateCandidate('p1', 'e1', { stage: 'OFFER' }, USER),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('recusa alterações em processo encerrado', async () => {
      const { service } = buildService({ process: { status: 'CLOSED' } });

      await expect(
        service.updateCandidate('p1', 'e1', { notes: 'x' }, USER),
      ).rejects.toBeInstanceOf(BadRequestException);
    });

    it('guarda o motivo só quando reprovado e limpa ao sair da reprovação', async () => {
      const rejected = buildService({});
      await rejected.service.updateCandidate(
        'p1',
        'e1',
        { stage: 'REJECTED', rejectionReason: ' Sem experiência ' },
        USER,
      );
      expect(
        rejected.prisma.selectionProcessCandidate.update.mock.calls[0][0].data
          .rejectionReason,
      ).toBe('Sem experiência');

      const back = buildService({
        entry: entry('REJECTED', { rejectionReason: 'x' }),
      });
      await back.service.updateCandidate(
        'p1',
        'e1',
        { stage: 'SCREENING' },
        USER,
      );
      expect(
        back.prisma.selectionProcessCandidate.update.mock.calls[0][0].data
          .rejectionReason,
      ).toBeNull();
    });

    it('remove os dados da entrevista quando a data é limpa e normaliza etiquetas', async () => {
      const { service, prisma } = buildService({});

      await service.updateCandidate(
        'p1',
        'e1',
        { interviewAt: null, tags: [' Urgente ', 'Urgente', ''] },
        USER,
      );

      const { data } = prisma.selectionProcessCandidate.update.mock.calls[0][0];
      expect(data.interviewAt).toBeNull();
      expect(data.interviewLocation).toBeNull();
      expect(data.interviewReminderMinutes).toBeNull();
      expect(data.tags).toEqual(['Urgente']);
    });
  });

  describe('auditoria', () => {
    it('registra a mudança de etapa com o motivo da reprovação', async () => {
      const { service, audit } = buildService({});

      await service.updateCandidate(
        'p1',
        'e1',
        { stage: 'REJECTED', rejectionReason: 'Sem experiência' },
        USER,
      );

      expect(audit.create).toHaveBeenCalledTimes(1);
      expect(audit.create).toHaveBeenCalledWith(
        expect.objectContaining({
          entityType: 'SELECTION_PROCESS',
          action: 'MOVE_CANDIDATE',
          oldValue: 'Maria: Triagem',
          newValue: 'Maria: Reprovado (motivo: Sem experiência)',
        }),
      );
    });

    it('não copia o texto das anotações e registra só o que mudou', async () => {
      const { service, audit } = buildService({});

      await service.updateCandidate(
        'p1',
        'e1',
        { notes: 'texto sigiloso', tags: [] },
        USER,
      );

      expect(audit.create).toHaveBeenCalledTimes(1);
      const log = audit.create.mock.calls[0][0];
      expect(log.action).toBe('UPDATE_CANDIDATE_NOTES');
      expect(JSON.stringify(log)).not.toContain('sigiloso');
    });

    it('registra agendamento e remoção de entrevista', async () => {
      const { service, audit } = buildService({});

      await service.updateCandidate(
        'p1',
        'e1',
        { interviewAt: '2026-12-10T17:00:00.000Z' },
        USER,
      );

      expect(audit.create.mock.calls[0][0]).toMatchObject({
        action: 'SCHEDULE_INTERVIEW',
        oldValue: 'Maria: sem entrevista',
      });
    });

    it('não registra nada quando nada mudou', async () => {
      const { service, audit } = buildService({});

      await service.updateCandidate('p1', 'e1', { stage: 'SCREENING' }, USER);

      expect(audit.create).not.toHaveBeenCalled();
    });

    it('registra a alteração das etapas do processo', async () => {
      const { service, audit } = buildService({});

      await service.updateStages('p1', { stages: ['TEST'] }, USER);

      expect(audit.create).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'UPDATE_STAGES' }),
      );
    });
  });

  describe('updateStages', () => {
    it('mantém as etapas obrigatórias e a ordem padrão', async () => {
      const { service, prisma } = buildService({});

      await service.updateStages('p1', { stages: ['OFFER', 'INTERVIEW'] }, USER);

      expect(prisma.selectionProcess.update.mock.calls[0][0].data.stages).toEqual(
        ['SCREENING', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED'],
      );
    });

    it('não deixa desativar etapa que ainda tem candidatos', async () => {
      const { service } = buildService({
        process: { candidates: [{ stage: 'INTERVIEW' }] },
      });

      await expect(
        service.updateStages('p1', { stages: ['SCREENING'] }, USER),
      ).rejects.toBeInstanceOf(BadRequestException);
    });
  });
});
