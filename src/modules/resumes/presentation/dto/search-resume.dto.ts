import { IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../../common/dto/pagination-query.dto';

export class SearchResumeDto extends PaginationQueryDto {
  @IsOptional()
  query?: string;

  @IsOptional()
  skills?: string;

  @IsOptional()
  title?: string;

  @IsOptional()
  city?: string;

  @IsOptional()
  degree?: string;

  @IsOptional()
  languages?: string;

  @IsOptional()
  neighborhood?: string;

  /** Pretensão salarial máxima, em reais. */
  @IsOptional()
  salaryMax?: string;

  @IsOptional()
  availability?: string;

  /** Categorias de CNH exigidas, separadas por vírgula (ex.: "B" ou "A,D"). */
  @IsOptional()
  cnh?: string;

  @IsOptional()
  confidenceMin?: string;
}
