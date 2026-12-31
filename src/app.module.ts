import { Controller, Get, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ApiTags } from '@nestjs/swagger';
import { InjectConnection, SequelizeModule } from '@nestjs/sequelize';
import { SkipThrottle, ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { Sequelize } from 'sequelize-typescript';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { CommonModule } from './common/common.module';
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
      inject: [ConfigService],
      useFactory: (c: ConfigService) => ({
        dialect: 'postgres' as const,
        host: c.get('DB_HOST') || 'localhost', port: Number(c.get('DB_PORT') || 5432),
        database: c.getOrThrow<string>('DB_NAME'), username: c.getOrThrow<string>('DB_USER'), password: c.get('DB_PASSWORD') || undefined,
        dialectOptions: c.get('DB_SSL') === 'true' ? { ssl: { require: true, rejectUnauthorized: true, ca: c.get('DB_SSL_CA') || undefined } } : {},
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
