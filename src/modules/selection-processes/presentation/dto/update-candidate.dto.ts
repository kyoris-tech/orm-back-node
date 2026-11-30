import { CandidateStage } from '@prisma/client';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

/** Campos omitidos não mudam. `null` limpa o campo (notas, motivo e entrevista). */
export class UpdateCandidateDto {
  @IsOptional()
  @IsEnum(CandidateStage)
  stage?: CandidateStage;

  @IsOptional()
  @IsString()
  @MaxLength(4000)
  notes?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(30, { each: true })
  tags?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  rejectionReason?: string | null;

  @IsOptional()
  @IsDateString()
  interviewAt?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  interviewLocation?: string | null;

  /** Quantos minutos antes da entrevista o lembrete deve aparecer. */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10080)
  interviewReminderMinutes?: number | null;
}
