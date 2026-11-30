/**
 * Limite de requisições. Só rotas com um ThrottlerGuard são limitadas:
 * login e candidatura pública, que são abertas e alvo de abuso.
 * O restante da API (autenticada) não tem limite por requisição.
 */
export const LOGIN_RATE_LIMIT = 5;
export const LOGIN_RATE_TTL_MS = 60_000;

export const PUBLIC_APPLY_RATE_LIMIT = 30;
export const PUBLIC_APPLY_RATE_TTL_MS = 30 * 60 * 1000;

/** Valor padrão do módulo, só para guards que não definam o próprio @Throttle. */
export const DEFAULT_RATE_LIMIT = 100;
export const DEFAULT_RATE_TTL_MS = 60_000;
