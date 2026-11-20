import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';

/** Cookie set by POST /api/auth/login; every protected route reads it. */
const ACCESS_TOKEN_COOKIE = 'access_token';

const DESCRIPTION = `REST API for the Travel Planning and Booking Platform.

**Signing in:** call \`POST /api/auth/login\` (or register first with \`POST /api/auth/register\`).
The API sets an httpOnly \`access_token\` cookie that this page sends with every
"Try it out" request, so there is no token to paste. Routes marked with a lock need it.
Use \`POST /api/auth/logout\` and log in again to switch accounts.

Summaries name the requirement each endpoint implements (ACC, FLT, HTL, ITN, PAY, GEN).`;

/** The OpenAPI document served by Swagger UI at /api/docs. */
export function buildSwaggerDocument(app: INestApplication) {
  const config = new DocumentBuilder()
    .setTitle('Travel Planning and Booking API')
    .setDescription(DESCRIPTION)
    .setVersion('1.0')
    .addCookieAuth(
      ACCESS_TOKEN_COOKIE,
      {
        type: 'apiKey',
        in: 'cookie',
        name: ACCESS_TOKEN_COOKIE,
        description: 'Set by POST /api/auth/login',
      },
      ACCESS_TOKEN_COOKIE,
    )
    .build();

  return SwaggerModule.createDocument(app, config);
}

export function setupSwagger(app: INestApplication) {
  SwaggerModule.setup('api/docs', app, buildSwaggerDocument(app), {
    swaggerOptions: {
      withCredentials: true,
      tagsSorter: 'alpha',
    },
  });
}
