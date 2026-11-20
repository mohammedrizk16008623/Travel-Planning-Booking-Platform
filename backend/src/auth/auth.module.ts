import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AccountActivityController } from '../account-activity/account-activity.controller';
import { AccountActivityModule } from '../account-activity/account-activity.module';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { EmailVerificationController } from './email-verification.controller';
import { EmailVerificationService } from './email-verification.service';
import { MailService } from './mail.service';
import { PasswordRecoveryController } from './password-recovery.controller';
import { PasswordRecoveryService } from './password-recovery.service';
import { ConfigService } from '@nestjs/config';
import { UsersController } from '../users/users.controller';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { RolesGuard } from './guards/roles.guard';

@Module({
  imports: [
    UsersModule,
    AccountActivityModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const secret = configService.get<string>('JWT_SECRET');

        if (!secret) {
          throw new Error('JWT_SECRET is not configured');
        }

        return {
          secret,
          signOptions: {
            expiresIn: '1h',
          },
        };
      },
    }),
  ],
  controllers: [
    AuthController,
    EmailVerificationController,
    PasswordRecoveryController,
    UsersController,
    AccountActivityController,
  ],
  providers: [
    AuthService,
    EmailVerificationService,
    MailService,
    PasswordRecoveryService,
    JwtAuthGuard,
    RolesGuard,
  ],
  exports: [AuthService, JwtAuthGuard, RolesGuard],
})
export class AuthModule {}
