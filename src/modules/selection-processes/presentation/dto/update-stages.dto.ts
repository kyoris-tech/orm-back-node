import { CandidateStage } from '@prisma/client';
import { ArrayMinSize, IsArray, IsEnum } from 'class-validator';

export class UpdateStagesDto {
  @IsArray()
  @ArrayMinSize(1)
  @IsEnum(CandidateStage, { each: true })
  stages!: CandidateStage[];
}
