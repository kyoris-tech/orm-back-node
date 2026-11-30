import type { ConfigService } from '@nestjs/config';

/** O segredo é validado no boot (env.validation.ts); aqui só é lido. */
export function getJwtSecret(config: ConfigService): string {
  return config.getOrThrow<string>('JWT_SECRET');
}
