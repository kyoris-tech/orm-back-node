import { Module } from '@nestjs/common';
import { PrismaModule } from '../../infrastructure/prisma/prisma.module';
import { CandidatesService } from './application/candidates.service';
import { PublicCandidateController } from './presentation/public-candidate.controller';

@Module({
  imports: [PrismaModule],
  controllers: [PublicCandidateController],
  providers: [CandidatesService],
  exports: [CandidatesService],
})
export class CandidatesModule {}
