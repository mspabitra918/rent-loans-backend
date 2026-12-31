import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { setup } from './setup';
import { setupSwagger } from './swagger';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true });
  setup(app);
  setupSwagger(app);
  await app.listen(Number(process.env.PORT || 4000));
}
void bootstrap();
