import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  ForgotPasswordDto,
  ResetPasswordDto,
} from './dto/password-recovery.dto';
import { PasswordRecoveryService } from './password-recovery.service';

/** ACC-07 (optional): forgotten-password recovery by email. */
@ApiTags('Auth')
@Controller('api/auth')
export class PasswordRecoveryController {
  constructor(private readonly recovery: PasswordRecoveryService) {}

  @Post('forgot-password')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({
    summary: 'Email a password reset code (ACC-07, optional)',
    description:
      'Always answers the same way, so it does not reveal whether an account uses the email. One email per account per minute; the code is valid for 1 hour.',
  })
  @ApiAcceptedResponse({
    description: 'Reset email sent if the account exists',
  })
  @ApiServiceUnavailableResponse({ description: 'Email is not configured' })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.recovery.requestReset(dto.email);
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Set a new password with the emailed code (ACC-07, optional)',
    description:
      'The code works once. Every session of the account ends and a login lockout is cleared.',
  })
  @ApiOkResponse({ description: 'Password changed; log in again' })
  @ApiBadRequestResponse({
    description: 'Invalid, expired or used code, or a weak password',
  })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.recovery.resetPassword(dto.token, dto.newPassword);
  }
}
