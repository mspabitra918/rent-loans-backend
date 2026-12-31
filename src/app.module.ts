import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ApiTags } from '@nestjs/swagger';
import { InjectConnection, SequelizeModule } from '@nestjs/sequelize';
import { SkipThrottle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { Sequelize } from 'sequelize-typescript';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { CommonModule } from './common/common.module';
import { databaseOptions } from './common/database';
import { validateEnv } from './common/env';
import { IntegrationsModule } from './integrations/integrations.module';
import { MODELS } from './models';
import { PublicModule } from './public/public.module';
import { WebhooksController } from './webhooks/webhooks.controller';

@ApiTags('Health')
@Controller('health')
@SkipThrottle()
class HealthController {
  constructor(@InjectConnection() private readonly db: Sequelize) {}

  @Get()
  async check() {
    await this.db.query('SELECT 1');
    return { ok: true };
  }
}

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnv }),
    SequelizeModule.forRootAsync({
      useFactory: () => ({
        ...databaseOptions(process.env),
        // The schema belongs to the sequelize-cli migrations; the app never alters it.
        models: MODELS, synchronize: false, autoLoadModels: false, logging: false, pool: { max: 15 },
      }),
    }),
    ScheduleModule.forRoot(),
    ThrottlerModule.forRoot([{ ttl: 60_000, limit: 240 }]),
    CommonModule, AuthModule, IntegrationsModule, PublicModule, AdminModule,
  ],
  controllers: [HealthController, WebhooksController],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
