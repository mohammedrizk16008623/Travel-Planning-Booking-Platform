import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const backendRequire = createRequire(path.join(root, "backend/package.json"));

/** A fresh database and in-memory mail outbox; never accepts an external URI. */
export async function createSandbox() {
  const { MongoMemoryReplSet } = backendRequire("mongodb-memory-server");
  const replSet = await MongoMemoryReplSet.create({
    binary: { version: "7.0.14" },
    replSet: {
      count: 1,
      storageEngine: "wiredTiger",
      ip: "127.0.0.1",
      spawn: { windowsHide: true, detached: process.platform === "win32" },
    },
  });
  const uploads = await mkdtemp(path.join(os.tmpdir(), "travel-ui-tests-"));
  let app;
  let closing;
  const close = () => closing ??= (async () => {
    try {
      if (app) await app.close();
    } finally {
      await replSet.stop();
      if (path.dirname(uploads) === os.tmpdir() && path.basename(uploads).startsWith("travel-ui-tests-")) {
        await rm(uploads, { recursive: true, force: true });
      }
    }
  })();

  try {
    Object.assign(process.env, {
      NODE_ENV: "test",
      MONGODB_URI: replSet.getUri("travel_frontend_test"),
      JWT_SECRET: randomBytes(48).toString("hex"),
      STRIPE_SECRET_KEY: "sk_test_ui_sandbox_no_external_payments",
      STRIPE_WEBHOOK_SECRET: "whsec_ui_sandbox",
      SMTP_URL: "",
      SMTP_FROM: "",
      GEN_SMTP_URL: "",
      GEN_SMTP_FROM: "",
      SMTP_TEST_INBOX: "",
      FXRATES_API_KEY: "",
      FXRATES_API_URL: "http://127.0.0.1:1/disabled",
      UPLOADS_DIR: uploads,
    });
    backendRequire("reflect-metadata");
    const { Test } = backendRequire("@nestjs/testing");
    const { ValidationPipe } = backendRequire("@nestjs/common");
    const { getConnectionToken } = backendRequire("@nestjs/mongoose");
    const { AppModule } = backendRequire("./dist/app.module.js");
    const { MailService } = backendRequire("./dist/auth/mail.service.js");
    const mail = {
      enabled: true,
      messages: [],
      async send(to, subject, text) {
        this.messages.push({ to, subject, text });
        return true;
      },
      code(email, subject) {
        const message = this.messages.findLast((item) => item.to === email && item.subject.includes(subject));
        const code = message?.text.match(/\b[a-f0-9]{64}\b/)?.[0];
        if (!code) throw new Error(`No ${subject} code captured for sandbox account`);
        return code;
      },
    };
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(MailService).useValue(mail).compile();
    app = moduleRef.createNestApplication({ rawBody: true, logger: ["error", "warn"] });
    app.use(backendRequire("cookie-parser")());
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }));
    await app.init();
    const connection = app.get(getConnectionToken());
    await Promise.all(Object.values(connection.models).map((model) => model.init()));
    await connection.db.collection("countries").insertMany([
      { code: "EG", name: "Egypt", currency: "EGP" },
      { code: "US", name: "United States", currency: "USD" },
      { code: "FR", name: "France", currency: "EUR" },
    ]);
    await connection.db.collection("cities").insertOne({ city_id: "cairo", name: "Cairo", country_code: "EG" });
    const password = "SandboxPass123!";
    const passwordHash = await backendRequire("bcrypt").hash(password, 4);
    const makeUser = (name, email, extra = {}) => connection.model("User").create({
      name, email, passwordHash, role: "user", status: "active",
      termsAccepted: true, privacyAccepted: true, ...extra,
    });
    const admin = await makeUser("Sandbox administrator", "admin@ui.example.test", { role: "admin" });
    const traveler = await makeUser("Sandbox traveller", "traveler@ui.example.test");
    const target = await makeUser("Manage this traveller", "manage@ui.example.test");
    const locked = await makeUser("Locked traveller", "locked@ui.example.test", {
      failedLoginAttempts: 5, lockUntil: new Date(Date.now() + 15 * 60_000),
    });
    for (let index = 0; index < 9; index++) {
      await makeUser(`Pagination traveller ${index}`, `paging-${index}@ui.example.test`);
    }
    const hotel = await connection.model("Hotel").create({
      name: "Sandbox Nile Hotel", address: "1 Test Street", cityId: "cairo", countryCode: "EG",
      description: "Disposable browser test hotel", starClass: 4,
    });
    const airline = await connection.model("Airline").create({ name: "Sandbox Air", code: "ZZ" });
    const post = await connection.model("Post").create({
      authorId: traveler._id, title: "Reported sandbox post", body: "Disposable content to inspect and moderate.",
      status: "published", publishedAt: new Date(),
    });
    const report = await connection.model("ContentReport").create({
      reporterId: target._id, contentType: "post", contentId: post._id,
      reason: "Sandbox report for checking moderation", status: "open",
    });
    const checkIn = new Date(Date.now() + 30 * 86_400_000);
    const checkOut = new Date(checkIn.getTime() + 2 * 86_400_000);
    const booking = await connection.model("HotelBooking").create({
      userId: target._id, hotelId: hotel._id, rooms: [], checkInDate: checkIn, checkOutDate: checkOut,
      nights: 2, totalPrice: 2400, currency: "EGP", status: "Confirmed",
      bookingReference: "UI-SANDBOX-BOOKING", confirmedAt: new Date(),
    });
    await connection.model("AuditLog").create({
      adminId: admin._id, action: "SANDBOX_CREATED", targetType: "user", targetId: target.id,
      details: { note: "Disposable browser fixture" },
    });
    await app.listen(0, "127.0.0.1");
    return {
      url: `http://127.0.0.1:${app.getHttpServer().address().port}`,
      password, admin, traveler, target, locked, hotel, airline, post, report, booking,
      mail, connection, createUser: makeUser, close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
