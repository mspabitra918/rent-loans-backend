import { Global, Module } from '@nestjs/common';
import { SequelizeModule } from '@nestjs/sequelize';
import { MODELS } from '../models';
import { AuditService } from './audit.service';
import { CryptoService } from './crypto.service';
import { SettingsService } from './settings.service';
import { SuppressionService } from './suppression.service';

const services = [CryptoService, SettingsService, AuditService, SuppressionService];

@Global()
@Module({
  imports: [SequelizeModule.forFeature(MODELS)],
  providers: services,
  exports: [SequelizeModule, ...services],
})
export class CommonModule {}
