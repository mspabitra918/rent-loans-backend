import { Module } from "@nestjs/common";
import { LeadsController } from "./leads.controller";
import { LeadsService } from "./leads.service";
import { RetentionService } from "./retention.service";
import { SettingsController } from "./settings.controller";

@Module({
  controllers: [LeadsController, SettingsController],
  providers: [LeadsService, RetentionService],
  exports: [LeadsService],
})
export class AdminModule {}
