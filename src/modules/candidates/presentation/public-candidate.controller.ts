import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { CandidatesService } from '../application/candidates.service';

class EraseCandidateDataDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  token!: string;
}

@Controller('public/candidates')
export class PublicCandidateController {
  constructor(private readonly candidatesService: CandidatesService) {}

  /** O candidato apaga os próprios dados com o token recebido ao se candidatar. */
  @Post('erase')
  @HttpCode(200)
  async erase(@Body() dto: EraseCandidateDataDto) {
    await this.candidatesService.eraseByToken(dto.token);

    return { message: 'Seus dados pessoais foram apagados.' };
  }
}
