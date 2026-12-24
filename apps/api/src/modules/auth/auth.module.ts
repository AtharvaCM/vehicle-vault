import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';

import { AppConfigService } from '../../config/app-config.service';
import { JwtAuthGuard } from '../../common/auth/guards/jwt-auth.guard';
import { JwtStrategy } from '../../common/auth/strategies/jwt.strategy';
import { AuditModule } from '../audit/audit.module';
import { UsersModule } from '../users/users.module';
import { AccountSelfDeletionService } from './account-self-deletion.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { GoogleIdTokenService } from './google-id-token.service';
import { OAuthController } from './oauth.controller';
import { OAuthService } from './oauth.service';
import { GithubStrategy } from './strategies/github.strategy';
import { GoogleStrategy } from './strategies/google.strategy';
import { TokenService } from './token.service';

@Module({
  imports: [
    AuditModule,
    UsersModule,
    PassportModule,
    JwtModule.registerAsync({
      inject: [AppConfigService],
      useFactory: (appConfigService: AppConfigService) => ({
        secret: appConfigService.jwtSecret,
        signOptions: {
          expiresIn: appConfigService.jwtExpiresIn as never,
        },
      }),
    }),
  ],
  controllers: [AuthController, OAuthController],
  providers: [
    AuthService,
    AccountSelfDeletionService,
    OAuthService,
    GoogleIdTokenService,
    TokenService,
    JwtStrategy,
    GoogleStrategy,
    GithubStrategy,
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
  exports: [AuthService, TokenService],
})
export class AuthModule {}
