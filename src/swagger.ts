import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { SESSION_COOKIE } from './auth/auth.guard';

/** API docs at /api/docs, with the raw OpenAPI document at /api/docs-json. Never served in production. */
export function setupSwagger(app: INestApplication): void {
  if (process.env.NODE_ENV === 'production') return;
  const config = new DocumentBuilder()
    .setTitle('Rent loan API')
    .setDescription(
      'To call admin routes, sign in with POST /api/auth/login, then POST /api/auth/mfa. The browser keeps the session cookie, and this page adds the X-Requested-With header for you.',
    )
    .setVersion('1.0')
    .addCookieAuth(SESSION_COOKIE)
    .build();
  SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, config), {
    swaggerOptions: {
      // AuthGuard refuses writes without this header. Browsers run this function, so it must not use outside variables.
      requestInterceptor: (req: { headers: Record<string, string> }) => {
        req.headers['X-Requested-With'] = 'rent-loan-admin';
        return req;
      },
    },
  });
}
