<p align="center">
  <a href="http://nestjs.com/" target="blank"><img src="https://nestjs.com/img/logo-small.svg" width="120" alt="Nest Logo" /></a>
</p>

[circleci-image]: https://img.shields.io/circleci/build/github/nestjs/nest/master?token=abc123def456
[circleci-url]: https://circleci.com/gh/nestjs/nest

  <p align="center">A progressive <a href="http://nodejs.org" target="_blank">Node.js</a> framework for building efficient and scalable server-side applications.</p>
    <p align="center">
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/v/@nestjs/core.svg" alt="NPM Version" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/l/@nestjs/core.svg" alt="Package License" /></a>
<a href="https://www.npmjs.com/~nestjscore" target="_blank"><img src="https://img.shields.io/npm/dm/@nestjs/common.svg" alt="NPM Downloads" /></a>
<a href="https://circleci.com/gh/nestjs/nest" target="_blank"><img src="https://img.shields.io/circleci/build/github/nestjs/nest/master" alt="CircleCI" /></a>
<a href="https://discord.gg/G7Qnnhy" target="_blank"><img src="https://img.shields.io/badge/discord-online-brightgreen.svg" alt="Discord"/></a>
<a href="https://opencollective.com/nest#backer" target="_blank"><img src="https://opencollective.com/nest/backers/badge.svg" alt="Backers on Open Collective" /></a>
<a href="https://opencollective.com/nest#sponsor" target="_blank"><img src="https://opencollective.com/nest/sponsors/badge.svg" alt="Sponsors on Open Collective" /></a>
  <a href="https://paypal.me/kamilmysliwiec" target="_blank"><img src="https://img.shields.io/badge/Donate-PayPal-ff3f59.svg" alt="Donate us"/></a>
    <a href="https://opencollective.com/nest#sponsor"  target="_blank"><img src="https://img.shields.io/badge/Support%20us-Open%20Collective-41B883.svg" alt="Support us"></a>
  <a href="https://twitter.com/nestframework" target="_blank"><img src="https://img.shields.io/twitter/follow/nestframework.svg?style=social&label=Follow" alt="Follow us on Twitter"></a>
</p>
  <!--[![Backers on Open Collective](https://opencollective.com/nest/backers/badge.svg)](https://opencollective.com/nest#backer)
  [![Sponsors on Open Collective](https://opencollective.com/nest/sponsors/badge.svg)](https://opencollective.com/nest#sponsor)-->

## Description

[Nest](https://github.com/nestjs/nest) framework TypeScript starter repository.

## Project setup

```bash
$ npm install
```

## Compile and run the project

```bash
# development
$ npm run start

# watch mode
$ npm run start:dev

# production mode
$ npm run start:prod
```

## Run tests

```bash
# unit tests
$ npm run test

# e2e tests
$ npm run test:e2e

# test coverage
$ npm run test:cov
```

## Deployment

When you're ready to deploy your NestJS application to production, there are some key steps you can take to ensure it runs as efficiently as possible. Check out the [deployment documentation](https://docs.nestjs.com/deployment) for more information.

If you are looking for a cloud-based platform to deploy your NestJS application, check out [Mau](https://mau.nestjs.com), our official platform for deploying NestJS applications on AWS. Mau makes deployment straightforward and fast, requiring just a few simple steps:

```bash
$ npm install -g @nestjs/mau
$ mau deploy
```

With Mau, you can deploy your application in just a few clicks, allowing you to focus on building features rather than managing infrastructure.

## Resources

Check out a few resources that may come in handy when working with NestJS:

- Visit the [NestJS Documentation](https://docs.nestjs.com) to learn more about the framework.
- For questions and support, please visit our [Discord channel](https://discord.gg/G7Qnnhy).
- To dive deeper and get more hands-on experience, check out our official video [courses](https://courses.nestjs.com/).
- Deploy your application to AWS with the help of [NestJS Mau](https://mau.nestjs.com) in just a few clicks.
- Visualize your application graph and interact with the NestJS application in real-time using [NestJS Devtools](https://devtools.nestjs.com).
- Need help with your project (part-time to full-time)? Check out our official [enterprise support](https://enterprise.nestjs.com).
- To stay in the loop and get updates, follow us on [X](https://x.com/nestframework) and [LinkedIn](https://linkedin.com/company/nestjs).
- Looking for a job, or have a job to offer? Check out our official [Jobs board](https://jobs.nestjs.com).

## Support

Nest is an MIT-licensed open source project. It can grow thanks to the sponsors and support by the amazing backers. If you'd like to join them, please [read more here](https://docs.nestjs.com/support).

## Stay in touch

- Author - [Kamil Myśliwiec](https://twitter.com/kammysliwiec)
- Website - [https://nestjs.com](https://nestjs.com/)
- Twitter - [@nestframework](https://twitter.com/nestframework)

## Automated API testing

Run `npm run postman:test` for the complete Postman/Newman regression collection against a disposable MongoDB replica set. For Postman import instructions, the route inventory and actual execution coverage, see [postman/README.md](postman/README.md).

## Account verification and activity

Set `SMTP_URL` and `SMTP_FROM` in `backend/.env` to enable email verification for new registrations. Use `smtps://` for implicit TLS or `smtp://` for STARTTLS. URL-encode any reserved characters in the SMTP username or password. Outside production, set `SMTP_TEST_INBOX` to receive these emails yourself: every message then goes to that address and names the account it was for, so test accounts with made-up addresses can still be verified.

- With verification enabled, registration reports `emailVerificationRequired` and `verificationEmailSent`. Submit the emailed code as `token` to `POST /api/auth/verify-email` in Swagger (`/api/docs`). The code expires after 24 hours and can only be used once.
- If delivery fails or a code expires, call `POST /api/auth/resend-verification` with the account email and password. The server allows one resend per minute. Sign-in returns `EMAIL_VERIFICATION_REQUIRED` until the email has been verified.
- `GET /api/users/me/activity` shows the signed-in account's history. Admins can use `GET /api/admin/accounts/:id/activity` to inspect an account, including the actor for admin actions. Both support pagination and filters by action and date range.

## License

Nest is [MIT licensed](https://github.com/nestjs/nest/blob/master/LICENSE).
## GEN backend configuration

Admin content inspection is available at `GET /api/admin/content/:type/:id`
for posts, comments, reviews and itineraries. The route requires an admin
session. Itinerary inspection excludes personal booking links.

Admin lists use a fixed page size of 10. The two hotel room list endpoints
retain their array responses and accept `?page=`, with pagination in the
`X-Page`, `X-Page-Size`, `X-Total-Count` and `X-Total-Pages` headers.
Hotel details with dates include `availableRoomsPagination`.

To enable GEN-01-B locally, set `GEN_SMTP_URL`, `GEN_SMTP_FROM`, and
`SMTP_TEST_INBOX` in the backend environment. For a running local Mailpit
instance, the SMTP URL is `smtp://127.0.0.1:1025`. The backend routes all
development GEN messages to the configured test inbox. A blank `GEN_SMTP_URL`
disables the email transport. Moderator invitation emails explain how to
obtain the temporary password from the administrator.
