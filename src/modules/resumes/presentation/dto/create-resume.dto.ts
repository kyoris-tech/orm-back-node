import type { Prisma } from '@prisma/client';
import {
  IsEmail,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class CreateResumeDto {
  @IsString()
  @IsNotEmpty()
  fileName!: string;

  @IsOptional()
  @IsString()
  fullName?: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  confidence?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  processingMs?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  costBrl?: number;

  @IsOptional()
  @IsObject()
  dataJson?: Prisma.InputJsonObject;
}
