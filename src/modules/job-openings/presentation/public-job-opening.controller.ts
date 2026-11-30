import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Post,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import {
  PUBLIC_APPLY_RATE_LIMIT,
  PUBLIC_APPLY_RATE_TTL_MS,
} from '../../../common/rate-limits';
import { JobOpeningService } from '../application/job-opening.service';
import { CandidatesService } from '../../candidates/application/candidates.service';
import { UploadService } from '../../resumes/application/upload.service';
import { SelectionProcessService } from '../../selection-processes/application/selection-process.service';
import { PublicApplyThrottlerGuard } from '../infrastructure/guards/public-apply-throttler.guard';

const MAX_UPLOAD_SIZE_BYTES = 25 * 1024 * 1024;
const ACCESS_CODE_HEADER = 'x-access-code';

@Controller('public/job-openings')
export class PublicJobOpeningController {
  constructor(
    private readonly jobOpeningService: JobOpeningService,
    private readonly uploadService: UploadService,
    private readonly selectionProcessService: SelectionProcessService,
    private readonly candidatesService: CandidatesService,
  ) {}

  @Get()
  async findAllOpen() {
    return this.jobOpeningService.findAllPublicOpen();
  }

  @Get(':code')
  async findByCode(
    @Param('code') code: string,
    @Headers(ACCESS_CODE_HEADER) accessCode?: string,
  ) {
    return this.jobOpeningService.findPublicByCode(code, accessCode);
  }

  @Post(':code/apply')
  @UseGuards(PublicApplyThrottlerGuard)
  @Throttle({
    default: {
      limit: PUBLIC_APPLY_RATE_LIMIT,
      ttl: PUBLIC_APPLY_RATE_TTL_MS,
    },
  })
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MAX_UPLOAD_SIZE_BYTES } }),
  )
  async apply(
    @Param('code') code: string,
    @UploadedFile() file: Express.Multer.File,
    @Headers(ACCESS_CODE_HEADER) accessCode?: string,
    @Body('consent') consent?: string,
  ) {
    if (consent !== 'true') {
      throw new BadRequestException(
        'É necessário aceitar o tratamento dos seus dados para se candidatar',
      );
    }

    const jobOpening = await this.jobOpeningService.getOpenJobOpeningForApply(
      code,
      accessCode,
    );
    const result = await this.uploadService.upload(
      file,
      { companyId: jobOpening.companyId, source: 'PUBLIC_LINK' },
      {
        beforeAnalysis: (text) =>
          this.selectionProcessService.assertNotAlreadyApplied(
            jobOpening.id,
            this.selectionProcessService.extractEmailFromText(text),
          ),
        afterAnalysis: (email) =>
          this.selectionProcessService.assertNotAlreadyApplied(
            jobOpening.id,
            email,
          ),
      },
    );

    await this.selectionProcessService.attachPublicApplication(
      jobOpening,
      result.resume,
    );

    const deletionToken = result.resume.candidateId
      ? await this.candidatesService.recordPublicConsent(
          result.resume.candidateId,
        )
      : null;

    // Não devolve o currículo nem o texto extraído em uma rota pública.
    return { message: 'Candidatura enviada com sucesso', deletionToken };
  }
}
