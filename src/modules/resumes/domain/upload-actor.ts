import type { ResumeSource } from '@prisma/client';

export interface UploadActor {
  companyId: string;
  userId?: string;
  /** Origem do currículo. Padrão: IMPORT. */
  source?: ResumeSource;
}
