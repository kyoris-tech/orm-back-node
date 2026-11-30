import { Controller, Get, Param, Res, UseGuards } from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../../common/types/authenticated-user';
import { ReportsService } from '../application/reports.service';
import { JobReportPdfService } from '../infrastructure/job-report-pdf.service';

@Controller('reports')
@UseGuards(JwtAuthGuard)
export class ReportsController {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly jobReportPdfService: JobReportPdfService,
  ) {}

  @Get('recruitment')
  async recruitment(@CurrentUser() currentUser: AuthenticatedUser) {
    return this.reportsService.getRecruitmentReport(currentUser);
  }

  @Get('job-openings/:id/pdf')
  async jobOpeningPdf(
    @Param('id') id: string,
    @CurrentUser() currentUser: AuthenticatedUser,
    @Res() res: Response,
  ) {
    const data = await this.reportsService.getJobOpeningReport(id, currentUser);

    return this.jobReportPdfService.generate(data, res);
  }
}
