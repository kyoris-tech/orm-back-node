import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { PlansModule } from '../plans/plans.module';
import { ReportsController } from './presentation/reports.controller';
import { ReportsService } from './application/reports.service';
import { JobReportPdfService } from './infrastructure/job-report-pdf.service';

@Module({
  imports: [PrismaModule, PlansModule],
  controllers: [ReportsController],
  providers: [ReportsService, JobReportPdfService],
})
export class ReportsModule {}
