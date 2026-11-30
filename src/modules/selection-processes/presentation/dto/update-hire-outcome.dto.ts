import { IsBoolean, IsOptional } from 'class-validator';

/** Campos omitidos não mudam. `null` volta para "ainda não informado". */
export class UpdateHireOutcomeDto {
  @IsOptional()
  @IsBoolean()
  stayed30Days?: boolean | null;

  @IsOptional()
  @IsBoolean()
  stayed60Days?: boolean | null;

  @IsOptional()
  @IsBoolean()
  stayed90Days?: boolean | null;
}
