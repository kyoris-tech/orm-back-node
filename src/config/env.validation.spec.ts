import { validateEnv } from './env.validation';

const VALID = {
  DATABASE_URL: 'postgresql://localhost/db',
  JWT_SECRET: 'x'.repeat(40),
  OPENAI_API_KEY: 'sk-test',
};

describe('validateEnv', () => {
  it('aceita o mínimo obrigatório e converte números', () => {
    const env = validateEnv({ ...VALID, PORT: '4000', COST_INPUT: '0.4' });

    expect(env.PORT).toBe(4000);
    expect(env.COST_INPUT).toBe(0.4);
  });

  it('trata variável vazia como ausente', () => {
    expect(() =>
      validateEnv({ ...VALID, USD_BRL: '', COST_INPUT: '' }),
    ).not.toThrow();
  });

  it('falha listando o que falta', () => {
    expect(() => validateEnv({})).toThrow(/DATABASE_URL/);
    expect(() => validateEnv({})).toThrow(/JWT_SECRET/);
    expect(() => validateEnv({})).toThrow(/OPENAI_API_KEY/);
  });

  it('recusa segredo JWT curto e valores numéricos inválidos', () => {
    expect(() => validateEnv({ ...VALID, JWT_SECRET: 'curto' })).toThrow(
      /JWT_SECRET/,
    );
    expect(() => validateEnv({ ...VALID, USD_BRL: '0.5' })).toThrow(/USD_BRL/);
    expect(() => validateEnv({ ...VALID, PORT: 'abc' })).toThrow(/PORT/);
  });
});
