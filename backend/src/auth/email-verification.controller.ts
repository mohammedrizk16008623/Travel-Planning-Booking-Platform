import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
} from '@nestjs/swagger';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import { VerifyEmailDto } from './dto/verify-email.dto';
import { EmailVerificationService } from './email-verification.service';

@Controller('api/auth')
export class EmailVerificationController {
  constructor(
    private readonly auth: AuthService,
    private readonly verification: EmailVerificationService,
  ) {}

  @Post('verify-email')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Verify a registration email address (ACC-02)' })
  @ApiBadRequestResponse({ description: 'Invalid, expired or used code' })
  verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.verification.verify(dto.token);
  }

  @Post('resend-verification')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Request another verification email (ACC-02)',
    description:
      'Provide the account email and password. Resends are limited to one per minute.',
  })
  @ApiServiceUnavailableResponse({ description: 'Email delivery unavailable' })
  resendVerification(@Body() dto: LoginDto) {
    return this.auth.resendVerificationEmail(dto);
  }
}
