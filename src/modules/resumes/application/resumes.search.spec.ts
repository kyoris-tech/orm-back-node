/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-argument -- mocks do Prisma em teste */
import { ResumesService } from './resumes.service';

const USER = { userId: 'u', companyId: 'c', role: 'recruiter' } as never;

function resume(id: string, skills: string[], createdAt: string) {
  return {
    id,
    fullName: id,
    email: null,
    createdAt: new Date(createdAt),
    dataJson: { skills },
  };
}

function build(rows: ReturnType<typeof resume>[]) {
  const findMany = jest.fn((args: Record<string, any>) => {
    if (args.where?.id?.in) {
      return Promise.resolve(
        rows.filter((row) => args.where.id.in.includes(row.id)),
      );
    }

    if (args.select) {
      return Promise.resolve(rows);
    }

    return Promise.resolve(
      rows.slice(args.skip ?? 0, (args.skip ?? 0) + args.take),
    );
  });
  const prisma = {
    resume: { findMany, count: jest.fn().mockResolvedValue(rows.length) },
    $transaction: jest.fn((queries: Promise<unknown>[]) =>
      Promise.all(queries),
    ),
  };

  return {
    service: new ResumesService(prisma as never, {} as never),
    prisma,
    findMany,
  };
}

describe('ResumesService.findAllWithCompatibility', () => {
  const rows = [
    resume('a', ['Excel'], '2026-01-03'),
    resume('b', ['React'], '2026-01-02'),
    resume('c', ['ReactJS', 'Node'], '2026-01-01'),
  ];

  it('sem filtros pagina direto no banco, sem calcular nota', async () => {
    const { service, findMany, prisma } = build(rows);

    const result = await service.findAllWithCompatibility(USER, {
      page: 1,
      pageSize: 2,
    } as never);

    expect(findMany).toHaveBeenCalledTimes(1);
    expect(findMany.mock.calls[0][0]).toMatchObject({ skip: 0, take: 2 });
    expect(prisma.resume.count).toHaveBeenCalled();
    expect(result.data.every((item) => item.compatibility === 100)).toBe(true);
    expect(result.pagination.totalItems).toBe(3);
  });

  it('com filtros ordena pela nota, usa as variações e só carrega a página completa', async () => {
    const { service, findMany } = build(rows);

    const result = await service.findAllWithCompatibility(USER, {
      skills: 'React',
      page: 1,
      pageSize: 2,
    } as never);

    // Primeira consulta: só os campos de pontuação, sem empresa/autor.
    const scoringCall = findMany.mock.calls[0][0];
    expect(scoringCall.select).toBeDefined();
    expect(scoringCall.include).toBeUndefined();

    // Segunda: só os ids da página, com os relacionamentos.
    const pageCall = findMany.mock.calls[1][0];
    expect(pageCall.where.id.in).toHaveLength(2);
    expect(pageCall.include).toBeDefined();

    // b e c têm React (c via ReactJS); b é mais recente. a não casa e fica de fora da página.
    expect(result.data.map((item) => item.id)).toEqual(['b', 'c']);
    expect(result.data.map((item) => item.compatibility)).toEqual([100, 100]);
    expect(result.pagination.totalItems).toBe(3);
  });
});
