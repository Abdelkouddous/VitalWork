import "dotenv/config";
import crypto from "crypto";
import mongoose from "mongoose";
import User from "./models/UserModel.js";
import ClinicProfile from "./models/ClinicProfileModel.js";
import { ownerEmails } from "./utils/platformOwner.js";
import HealthCareProfessionalProfile from "./models/HealthCareProfessionalProfileModel.js";

// These passwords are public (this repository, the login page), so they may only open demo accounts.
const PUBLIC_PASSWORD = "password123";
const MIN_ADMIN_PASSWORD = 12;
const DEMO_ACCOUNTS = {
  "clinic@vitalwork.dz": "clinic",
  "employer1@vitalwork.dz": "clinic",
  "doctor@vitalwork.dz": "healthcareprofessional",
  "seeker1@vitalwork.dz": "healthcareprofessional",
};
const randomPassword = () => crypto.randomBytes(32).toString("base64url");

/** Creates the account, or brings its password and role in line. */
async function ensureUser(email, password, role) {
  const user = await User.findOne({ email }).select("+password");
  if (!user) return User.create({ email, password, role, isConfirmed: true });
  if (!(await user.correctPassword(password, user.password))) user.password = password;
  user.role = role;
  user.isConfirmed = true;
  return user.save();
}

/** No account other than the demo ones may keep the public password: give it a random one nobody knows. */
async function lockPublicPasswords(keep) {
  const suspects = await User.find({
    $or: [{ role: "admin" }, { email: { $in: Object.keys(DEMO_ACCOUNTS) } }],
  }).select("+password");
  for (const user of suspects) {
    if (keep.includes(user.email)) continue;
    if (await user.correctPassword(PUBLIC_PASSWORD, user.password)) {
      user.password = randomPassword();
      await user.save();
      console.warn(`[Security] ${user.email} used the public password: locked`);
    }
  }
}

/** The owner's account. ADMIN_PASSWORD is the only source of its password: change it there and restart. */
async function ensureAdmin() {
  const [email] = ownerEmails();
  const password = process.env.ADMIN_PASSWORD || "";
  if (!email || !password) {
    console.warn("[Security] ADMIN_EMAIL and ADMIN_PASSWORD are not both set: no admin account was prepared");
    return;
  }
  if (password.length < MIN_ADMIN_PASSWORD || password === PUBLIC_PASSWORD) {
    console.error(`[Security] ADMIN_PASSWORD ignored: use at least ${MIN_ADMIN_PASSWORD} characters`);
    return;
  }
  if (email in DEMO_ACCOUNTS) {
    console.error("[Security] ADMIN_EMAIL is a public demo account: no admin account was prepared");
    return;
  }
  const user = await ensureUser(email, password, "admin");
  await ClinicProfile.findByIdAndUpdate(
    user._id,
    { $set: { status: "approved" }, $setOnInsert: { name: "Platform owner", hospitalName: "VitalWork", location: "Algiers" } },
    { upsert: true }
  );
}

async function ensureDemoAccounts() {
  // Clinics
  const clinicEmails = ["clinic@vitalwork.dz", "employer1@vitalwork.dz"];
  for (const email of clinicEmails) {
    const user = await ensureUser(email, PUBLIC_PASSWORD, DEMO_ACCOUNTS[email]);

    await ClinicProfile.findByIdAndUpdate(
      user._id,
      {
        name: "Dr. Mustapha Bensalah",
        hospitalName: "Clinique El Azhar",
        location: "Algiers",
        status: "approved",
      },
      { upsert: true, new: true }
    );
  }

  // Healthcare professionals
  const doctorEmails = ["doctor@vitalwork.dz", "seeker1@vitalwork.dz"];
  for (const email of doctorEmails) {
    const user = await ensureUser(email, PUBLIC_PASSWORD, DEMO_ACCOUNTS[email]);

    await HealthCareProfessionalProfile.findByIdAndUpdate(
      user._id,
      {
        name: "Dr. Amina",
        lastName: "Bouzid",
        specialization: "Cardiologist",
        location: "Algiers",
        phoneNumber: "+213555123456",
        bio: "Cardiologue clinicienne au CHU Mustapha Pacha, diplômée de la Faculté de Médecine d'Alger.",
        experience: "7 ans d'expérience clinique",
        education: "Doctorat en Médecine - Université d'Alger",
        skills: ["Auscultation", "ECG Reading", "Cardiology"],
        languages: ["Arabic", "French", "English"],
      },
      { upsert: true, new: true }
    );
  }
}

/** Runs at every start. SEED_DEMO_ACCOUNTS=false closes the public demo accounts (for a real launch). */
export async function seedDemoAccounts() {
  if (mongoose.connection.readyState === 0) await mongoose.connect(process.env.MONGO_URL);
  const demo = process.env.SEED_DEMO_ACCOUNTS !== "false";
  await lockPublicPasswords(demo ? Object.keys(DEMO_ACCOUNTS) : []);
  await ensureAdmin();
  if (demo) await ensureDemoAccounts();
  console.log(`Accounts checked (demo accounts ${demo ? "on" : "off"})`);
  return true;
}

if (process.argv[1] && process.argv[1].endsWith("seedDemoAccounts.js")) {
  seedDemoAccounts()
    .then(() => {
      console.log("Seeding process finished successfully.");
      process.exit(0);
    })
    .catch((err) => {
      console.error("Seeding failed with error:", err);
      process.exit(1);
    });
}
