import { Global, Module } from '@nestjs/common';
import { JobsService } from './jobs.service';
import { MessagingService } from './messaging.service';
import { MetaService } from './meta.service';

@Global()
@Module({ providers: [JobsService, MessagingService, MetaService], exports: [JobsService, MessagingService] })
export class IntegrationsModule {}
