import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import { validateEnv } from './config/env.validation';
import { DEFAULT_RATE_LIMIT, DEFAULT_RATE_TTL_MS } from './common/rate-limits';
import { PrismaModule } from './infrastructure/prisma/prisma.module';
import { AuthModule } from './modules/auth/auth.module';
import { CompanyModule } from './modules/companies/company.module';
import { UserModule } from './modules/users/user.module';
import { AuditLogModule } from './modules/audit-logs/audit-log.module';
import { ResumesModule } from './modules/resumes/resumes.module';
import { SelectionProcessModule } from './modules/selection-processes/selection-process.module';
import { JobOpeningModule } from './modules/job-openings/job-opening.module';
import { HealthModule } from './modules/health/health.module';
import { ReportsModule } from './modules/reports/reports.module';
import { CandidatesModule } from './modules/candidates/candidates.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    ThrottlerModule.forRoot([
      {
        ttl: DEFAULT_RATE_TTL_MS,
        limit: DEFAULT_RATE_LIMIT,
      },
    ]),
    PrismaModule,
    HealthModule,
    AuthModule,
    CompanyModule,
    UserModule,
    AuditLogModule,
    ResumesModule,
    SelectionProcessModule,
    JobOpeningModule,
    ReportsModule,
    CandidatesModule,
  ],
})
export class AppModule {}
