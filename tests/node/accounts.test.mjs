// Who can become admin? Runs on a throwaway MongoDB: MONGO_URL=mongodb://localhost:27017/some-test npm run test:accounts
import assert from "node:assert/strict";
import { after, beforeEach, test } from "node:test";
import mongoose from "mongoose";

const url = process.env.MONGO_URL || "";
if (!/^mongodb:\/\/(localhost|127\.0\.0\.1)[:/].*test$/.test(url)) {
  throw new Error("These tests erase the database: MONGO_URL must be local and its name must end in 'test'");
}
process.env.JWT_SECRET = "test-secret";
process.env.JWT_EXPIRE = "1h";

const api = "../../apps/api-v1-community";
const { default: User } = await import(`${api}/models/UserModel.js`);
const { seedDemoAccounts } = await import(`${api}/seedDemoAccounts.js`);
const { loginAdmin } = await import(`${api}/controllers/adminController.js`);
const { login, register } = await import(`${api}/controllers/authController.js`);

const PUBLIC = "password123";
const PRIVATE = "a-long-private-password";
await mongoose.connect(url);
after(() => mongoose.disconnect());
beforeEach(async () => {
  await mongoose.connection.dropDatabase();
  for (const k of ["ADMIN_EMAIL", "ADMIN_PASSWORD", "SEED_DEMO_ACCOUNTS"]) delete process.env[k];
});

async function call(handler, body) {
  const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; }, cookie() { return this; } };
  await handler({ body }, res, (err) => { res.code = err.statusCode ?? 500; });
  return res;
}
const adminLogin = async (email, password) => (await call(loginAdmin, { email, password })).code;
const userLogin = async (email, password) => (await call(login, { email, password })).code;
const addAdmin = (email) => User.create({ email, password: PUBLIC, role: "admin", isConfirmed: true });

test("admins left by the old version lose the public password", async () => {
  await addAdmin("admin@vitalwork.dz");
  await addAdmin("abdelkouddoushamel@vitalwork.dz");
  await seedDemoAccounts();
  for (const email of ["admin@vitalwork.dz", "abdelkouddoushamel@vitalwork.dz"]) {
    assert.equal(await adminLogin(email, PUBLIC), 401);
    assert.equal(await userLogin(email, PUBLIC), 401);
  }
});

test("the owner signs in with the private password, also after a restart or a change", async () => {
  await addAdmin("owner@example.com");
  Object.assign(process.env, { ADMIN_EMAIL: "Owner@Example.com", ADMIN_PASSWORD: PRIVATE });
  await seedDemoAccounts();
  await seedDemoAccounts();
  assert.equal(await adminLogin("owner@example.com", PRIVATE), 200);
  assert.equal(await adminLogin("owner@example.com", PUBLIC), 401);
  process.env.ADMIN_PASSWORD = "another-private-password";
  await seedDemoAccounts();
  assert.equal(await adminLogin("owner@example.com", PRIVATE), 401);
  assert.equal(await adminLogin("owner@example.com", "another-private-password"), 200);
});

test("an admin who is not in ADMIN_EMAIL is refused, whatever the address", async () => {
  await User.create({ email: "admin@vitalwork.dz", password: PRIVATE, role: "admin", isConfirmed: true });
  assert.equal(await adminLogin("admin@vitalwork.dz", PRIVATE), 403);
  process.env.ADMIN_EMAIL = "owner@example.com";
  assert.equal(await adminLogin("admin@vitalwork.dz", PRIVATE), 403);
});

for (const [name, email, password] of [
  ["no password", "owner@example.com", ""], ["a short one", "owner@example.com", "short"],
  ["the public one", "owner@example.com", PUBLIC], ["a demo address", "clinic@vitalwork.dz", PRIVATE],
]) {
  test(`unsafe settings create no admin: ${name}`, async () => {
    Object.assign(process.env, { ADMIN_EMAIL: email, ADMIN_PASSWORD: password });
    await seedDemoAccounts();
    assert.equal(await User.countDocuments({ role: "admin" }), 0);
  });
}

test("demo clinic and doctor keep working, and can be closed for a launch", async () => {
  await seedDemoAccounts();
  assert.equal(await userLogin("clinic@vitalwork.dz", PUBLIC), 200);
  process.env.SEED_DEMO_ACCOUNTS = "false";
  await seedDemoAccounts();
  assert.equal(await userLogin("clinic@vitalwork.dz", PUBLIC), 401);
  assert.equal(await userLogin("doctor@vitalwork.dz", PUBLIC), 401);
});

test("signing up never gives admin rights, even first or when asked for", async () => {
  await call(register, { email: "first@example.com", password: "long-enough-1", role: "admin" });
  assert.equal((await User.findOne({ email: "first@example.com" })).role, "clinic");
});

test("passwords are not written to the logs", async () => {
  await seedDemoAccounts();
  const seen = [];
  const original = console.log;
  console.log = (...a) => seen.push(JSON.stringify(a));
  try { await userLogin("clinic@vitalwork.dz", PUBLIC); } finally { console.log = original; }
  assert.ok(!seen.join().includes(PUBLIC));
});
