import { Body, Controller, Headers, Post, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  LOGIN_RATE_LIMIT,
  LOGIN_RATE_TTL_MS,
} from '../../../common/rate-limits';
import { AuthService } from '../application/auth.service';
import { LoginDto } from './dto/login.dto';
import { LoginThrottlerGuard } from '../infrastructure/guards/login-throttler.guard';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @UseGuards(LoginThrottlerGuard)
  @Throttle({
    default: { limit: LOGIN_RATE_LIMIT, ttl: LOGIN_RATE_TTL_MS },
  })
  @Post('login')
  async login(
    @Body() loginDto: LoginDto,
    @Headers('x-api-key') apiKey?: string,
  ) {
    return this.authService.login(loginDto, apiKey);
  }
}
