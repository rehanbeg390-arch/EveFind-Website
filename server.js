require("dotenv").config();

const express = require("express");
const path = require("path");
const crypto = require("crypto");
const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "2mb" }));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=(self)");
  next();
});
app.use(express.static(__dirname));


const PORT = process.env.PORT || 3000;
const WIDGET_ID = process.env.MSG91_WIDGET_ID || "366c44746875333130393436";
const MSG91_AUTH_KEY = process.env.MSG91_AUTH_KEY || "";
const MSG91_TOKEN_AUTH = process.env.MSG91_TOKEN_AUTH || "605738TFkvv79uyVt6b3564f6P1";
const SESSION_SECRET = process.env.EVEFIND_SESSION_SECRET || "";
const TEST_MODE = String(process.env.EVEFIND_TEST_MODE || "false").toLowerCase() === "true";
const TEST_MOBILE = normalizePhone(process.env.EVEFIND_TEST_MOBILE || "");
const RAZORPAY_KEY_ID = process.env.RAZORPAY_KEY_ID || "";
const RAZORPAY_KEY_SECRET = process.env.RAZORPAY_KEY_SECRET || "";
const RAZORPAY_ROUTE_ENABLED = String(process.env.RAZORPAY_ROUTE_ENABLED || "false").toLowerCase() === "true";
const UIDAI_OFFLINE_PUBLIC_KEY_PEM = process.env.UIDAI_OFFLINE_PUBLIC_KEY_PEM || "";
const supportRateMap = new Map();

const firebaseConfigured = Boolean(
  process.env.FIREBASE_PROJECT_ID &&
  process.env.FIREBASE_CLIENT_EMAIL &&
  process.env.FIREBASE_PRIVATE_KEY
);

let db = null;

if (!SESSION_SECRET) console.warn("EveFind session secret is not configured; secure login will be unavailable until EVEFIND_SESSION_SECRET is set.");

if (firebaseConfigured) {
  try {
    const { initializeApp, cert, getApps } = require("firebase-admin/app");
    const { getFirestore } = require("firebase-admin/firestore");
    const serviceAccount = {
      projectId: process.env.FIREBASE_PROJECT_ID,
      clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
      privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n")
    };
    const firebaseApp = getApps().length
      ? getApps()[0]
      : initializeApp({ credential: cert(serviceAccount) });
    db = getFirestore(firebaseApp);
  } catch (e) {
    console.error("Firebase Admin SDK could not be loaded:", e?.message || e);
  }
}

function cleanText(value, max = 500) {
  return String(value ?? "").trim().slice(0, max);
}

function normalizeRole(value) {
  if (value === "Cook") return "Chef Helper";
  return ["Customer", "Waiter", "Captain", "Butler", "Manager", "Chef Helper", "Chef", "Housekeeping", "Agency"].includes(value) ? value : "Customer";
}

function profileTypeForRole(role) {
  if (role === "Agency") return "agency";
  if (role === "Waiter") return "waiter";
  if (role === "Captain") return "captain";
  if (role === "Butler") return "butler";
  if (role === "Manager") return "manager";
  if (role === "Cook") return "chefhelper";
  if (role === "Chef Helper") return "chefhelper";
  if (role === "Chef") return "chef";
  if (role === "Housekeeping") return "housekeeping";
  return "customer";
}

function profileRoleLabel(type) {
  if (type === "captain") return "Service Captain";
  if (type === "butler") return "Premium Butler";
  if (type === "manager") return "Event Manager";
  if (type === "chefhelper") return "Chef Helper";
  if (type === "chef") return "Professional Chef";
  if (type === "housekeeping") return "Housekeeping Professional";
  if (type === "agency") return "Event Staff Agency";
  if (type === "waiter") return "Event Waiter";
  return "Customer";
}

function hashUid(phone) {
  return "ef_" + crypto.createHash("sha256").update(phone).digest("hex").slice(0, 32);
}

function normalizePhone(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length === 10) return "91" + digits;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return "";
}

function findVerifiedPhone(value) {
  const found = new Set();

  function walk(v, key = "") {
    if (v == null) return;
    if (typeof v === "string") {
      const digits = v.replace(/\D/g, "");
      if (
        /mobile|phone|number|identifier|contact|msisdn|recipient|sub|user.?id|userid/i.test(key) &&
        digits.length >= 10 &&
        digits.length <= 15
      ) {
        found.add(normalizePhone(digits));
      }
      try {
        if ((v.startsWith("{") && v.endsWith("}")) || (v.startsWith("[") && v.endsWith("]"))) {
          walk(JSON.parse(v), key);
        }
      } catch (_) {}
      return;
    }
    if (typeof v !== "object") return;
    for (const k of Object.keys(v)) walk(v[k], k);
  }

  walk(value);
  return [...found].find(Boolean) || "";
}

function findExactMobile(value) {
  let found = "";
  function walk(v) {
    if (found || v == null) return;
    if (typeof v === "string") {
      const raw = v.trim();
      const digits = raw.replace(/\D/g, "");
      if (/^\d{10}$/.test(raw) || /^91\d{10}$/.test(raw)) {
        found = normalizePhone(digits);
      }
      return;
    }
    if (typeof v !== "object") return;
    for (const k of Object.keys(v)) walk(v[k]);
  }
  walk(value);
  return found;
}

function findPhoneInJwt(token) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return "";
    const payload = JSON.parse(
      Buffer.from(parts[1].replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")
    );

    // MSG91 JWT claims can use different names for the verified identifier.
    // Prefer explicit phone-like claims first, then inspect the remaining
    // primitive claims for an exact 10-digit Indian mobile or 91XXXXXXXXXX.
    const direct = findVerifiedPhone(payload);
    if (direct) return direct;

    let candidate = "";
    const walk = (v) => {
      if (candidate || v == null) return;
      if (typeof v === "string") {
        const raw = v.trim();
        const digits = raw.replace(/\D/g, "");
        if ((/^\d{10}$/.test(raw) || /^91\d{10}$/.test(raw)) && digits.length >= 10) {
          candidate = normalizePhone(digits);
        }
        return;
      }
      if (typeof v !== "object") return;
      for (const k of Object.keys(v)) walk(v[k]);
    };
    walk(payload);
    return candidate;
  } catch (_) {
    return "";
  }
}


const PLAN_DEFINITIONS = {
  staff_pro: { role: "STAFF", name: "EveFind Staff Pro", amount: 19900, durationDays: 90, label: "₹199 / 3 months" }
};

function planAllowedForRole(plan, role) {
  if (!plan) return false;
  if (plan.role === role) return true;
  return plan.role === "STAFF" && ["Waiter","Captain","Butler","Manager","Chef Helper","Chef","Housekeeping"].includes(role);
}

function uniqueEvefindId(role, uid) {
  const prefix = ({Waiter:"WTR",Captain:"CPT",Butler:"BTL",Manager:"MGR","Chef Helper":"CHH","Chef":"CHF",Housekeeping:"HKG",Agency:"AGN",Customer:"CUS"})[role] || "USR";
  const hash = crypto.createHash("sha256").update(`${role}:${uid}`).digest("hex").slice(0, 6).toUpperCase();
  return `EVF-${prefix}-${hash}`;
}

function subscriptionActive(user) {
  return Boolean(user?.subscription?.status === "ACTIVE" && user.subscription.expiresAt && new Date(user.subscription.expiresAt).getTime() > Date.now());
}

function publicUser(user) {
  return {
    id: user.uid,
    role: user.role,
    name: user.name || "",
    email: user.email || "",
    mobile: user.phone || "",
    evefindId: user.evefindId || uniqueEvefindId(user.role, user.uid),
    subscription: user.subscription || { status: "INACTIVE" },
    verificationStatus: user.verificationStatus || "NOT_VERIFIED"
  };
}

function safeLast4(value) {
  const digits = String(value || "").replace(/\D/g, "");
  return digits.length >= 4 ? digits.slice(-4) : "";
}

function safeHttpUrl(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  try {
    const url = new URL(raw);
    return ["http:", "https:"].includes(url.protocol) ? raw.slice(0, 500) : "";
  } catch (_) {
    return "";
  }
}

async function createRazorpayOrder(amount, receipt) {
  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) throw new Error("RAZORPAY_NOT_CONFIGURED");
  const auth = Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64");
  const r = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/json" },
    body: JSON.stringify({ amount, currency: "INR", receipt, payment_capture: 1 })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || !data.id) {
    const err = new Error(data?.error?.description || "Razorpay order creation failed");
    err.statusCode = r.status;
    throw err;
  }
  return data;
}

function verifyRazorpaySignature(orderId, paymentId, signature) {
  if (!RAZORPAY_KEY_SECRET) return false;
  const expected = crypto.createHmac("sha256", RAZORPAY_KEY_SECRET).update(`${orderId}|${paymentId}`).digest("hex");
  const a = Buffer.from(String(signature || ""));
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}


async function razorpayRequest(method, endpoint, body) {
  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) throw new Error("RAZORPAY_NOT_CONFIGURED");
  const auth = Buffer.from(`${RAZORPAY_KEY_ID}:${RAZORPAY_KEY_SECRET}`).toString("base64");
  const options = { method, headers: { Authorization: `Basic ${auth}` } };
  if (body !== undefined) { options.headers["Content-Type"] = "application/json"; options.body = JSON.stringify(body); }
  const r = await fetch(`https://api.razorpay.com/v1${endpoint}`, options);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data?.error?.description || "Razorpay API request failed"); e.statusCode = r.status; throw e; }
  return data;
}

async function verifyCapturedPayment(paymentId, expectedAmount) {
  const payment = await razorpayRequest("GET", `/payments/${encodeURIComponent(paymentId)}`);
  const amount = Number(payment.amount || 0);
  if (amount !== Number(expectedAmount)) throw new Error("PAYMENT_AMOUNT_MISMATCH");
  if (payment.status !== "captured") throw new Error(`PAYMENT_NOT_CAPTURED:${payment.status || "unknown"}`);
  return payment;
}

async function createRouteTransferIfAvailable({ paymentId, linkedAccountId, amount, bookingId }) {
  if (!RAZORPAY_ROUTE_ENABLED || !linkedAccountId || !amount) return { transferred: false, reason: "LINKED_ACCOUNT_NOT_CONFIGURED" };
  const transfer = await razorpayRequest("POST", `/payments/${encodeURIComponent(paymentId)}/transfers`, {
    transfers: [{ account: linkedAccountId, amount: Number(amount), currency: "INR", notes: { booking_id: bookingId, source: "EveFind" } }]
  });
  return { transferred: true, transfer };
}

function extractAadhaarXmlText(xml) {
  const clean = String(xml || "").replace(/\r/g, "");
  const ref = (clean.match(/(?:referenceId|reference_id)=["']([^"']+)["']/i) || [])[1] || "";
  const uidLast4 = safeLast4(ref.split("-")[0]) || safeLast4((clean.match(/(?:uid|aadhaar)[^>]*>(\d{4,12})</i) || [])[1]);
  const name = (clean.match(/<(?:Poi|poi)[^>]*\bname=["']([^"']+)["']/i) || [])[1] || (clean.match(/<Name[^>]*>([^<]+)</i) || [])[1] || "";
  return { referenceId: ref.slice(0, 120), last4: uidLast4, name: name.trim().slice(0, 120) };
}

function requireDb(res) {
  if (!db) {
    res.status(503).json({
      ok: false,
      code: "FIREBASE_BACKEND_NOT_CONFIGURED",
      error: "Firebase server backend is not configured yet."
    });
    return false;
  }
  return true;
}

function signSession(payload) {
  if (!SESSION_SECRET) throw new Error("EVEFIND_SESSION_SECRET is not configured");
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  return `${body}.${sig}`;
}

function verifySession(token) {
  if (!token || !SESSION_SECRET) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const expected = crypto.createHmac("sha256", SESSION_SECRET).update(body).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch (_) {
    return null;
  }
}

function setSessionCookie(req, res, session) {
  const secure = (req.secure || req.headers["x-forwarded-proto"] === "https" || process.env.NODE_ENV === "production") ? "; Secure" : "";
  res.setHeader(
    "Set-Cookie",
    `evefind_session=${session}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 60 * 60}${secure}`
  );
}

function clearSessionCookie(res) {
  res.setHeader(
    "Set-Cookie",
    "evefind_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0"
  );
}

function getSession(req) {
  const header = req.headers.cookie || "";
  const match = header.match(/(?:^|;\s*)evefind_session=([^;]+)/);
  return verifySession(match ? decodeURIComponent(match[1]) : "");
}

function requireSession(req, res) {
  const session = getSession(req);
  if (!session) {
    res.status(401).json({ ok: false, error: "Login required" });
    return null;
  }
  return session;
}

function publicProfile(data) {
  return {
    id: data.id,
    type: data.type,
    role: data.role,
    name: data.name,
    email: data.email || "",
    mobile: data.mobile || "",
    evefindId: data.evefindId || "",
    skills: data.skills || "",
    availability: data.availability || "",
    personalUniformConfirmed: data.personalUniformConfirmed === true,
    rating: Number(data.rating || 0),
    ratingCount: Number(data.ratingCount || 0),
    verificationStatus: data.verificationStatus || (data.verified ? "VERIFIED" : "NOT_VERIFIED"),
    aadhaarLast4: data.aadhaarLast4 || "",
    resumeText: data.resumeText || "",
    location: data.location || "",
    rate: data.rate ?? null,
    experience: data.experience || "",
    age: Number(data.age || 0) || null,
    ageConfirmed: data.ageConfirmed === true,
    services: data.services || "",
    chefSpecialties: Array.isArray(data.chefSpecialties) ? data.chefSpecialties.slice(0,12) : [],
    verified: data.verified === true,
    available: data.available !== false,
    agencyId: data.agencyId || null,
    teamCounts: data.teamCounts || { waiter: 0, captain: 0, butler: 0, manager: 0, chefhelper: 0, chef: 0, housekeeping: 0 },
    teamRates: data.teamRates || { waiter: 0, captain: 0, butler: 0, manager: 0, chefhelper: 0, chef: 0, housekeeping: 0 },
    razorpayLinkedAccountConfigured: Boolean(data.razorpayLinkedAccountId),
    profilePhoto: data.profilePhoto || "",
    portfolioPhotos: Array.isArray(data.portfolioPhotos) ? data.portfolioPhotos.slice(0,4) : []
  };
}

async function getProfile(uid) {
  const snap = await db.collection("profiles").doc(uid).get();
  if (!snap.exists) return null;
  const data = { id: uid, ...snap.data() };
  if (data.type === "cook") { data.type = "chefhelper"; data.role = "Chef Helper"; }
  return data;
}

async function getUser(uid) {
  const snap = await db.collection("users").doc(uid).get();
  return snap.exists ? { id: uid, ...snap.data() } : null;
}

app.get("/api/config", (req, res) => {
  res.json({
    widgetId: WIDGET_ID,
    webOtpReady: Boolean(WIDGET_ID && MSG91_TOKEN_AUTH),
    tokenAuth: MSG91_TOKEN_AUTH,
    backendReady: Boolean(firebaseConfigured && SESSION_SECRET),
    testMode: TEST_MODE,
    paymentsReady: Boolean(RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET),
    plans: PLAN_DEFINITIONS
  });
});

app.get("/api/backend-status", (req, res) => {
  res.json({ ok: true, firebaseReady: Boolean(firebaseConfigured), sessionReady: Boolean(SESSION_SECRET) });
});


async function msg91WidgetRequest(endpoint, body) {
  if (!WIDGET_ID || !MSG91_AUTH_KEY) throw new Error("MSG91 server OTP is not configured");
  const r = await fetch(`https://control.msg91.com/api/v5/widget/${endpoint}`, {
    method: "POST",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json",
      "authkey": MSG91_AUTH_KEY
    },
    body: JSON.stringify({ widgetId: WIDGET_ID, ...body })
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(data?.message || data?.error || `MSG91 HTTP ${r.status}`);
    err.statusCode = r.status;
    err.msg91 = data;
    throw err;
  }
  if (data?.type === "error" || data?.code === 201 || data?.status === "fail" || data?.hasError === true) {
    const err = new Error(data?.message || data?.errors || "MSG91 rejected the OTP request");
    err.statusCode = 502;
    err.msg91 = data;
    throw err;
  }
  return data;
}

app.post("/api/otp/send", async (req, res) => {
  const mobile = normalizePhone(req.body?.mobile || "");
  if (!mobile) return res.status(400).json({ ok: false, error: "Valid mobile number required" });
  if (!WIDGET_ID || !MSG91_AUTH_KEY) {
    return res.status(500).json({ ok: false, error: "MSG91 server OTP is not configured" });
  }
  try {
    const data = await msg91WidgetRequest("sendOtp", { identifier: mobile });
    const reqId = data?.reqId || data?.requestId || data?.req_id || data?.message || data?.data?.reqId || data?.data?.requestId || data?.data?.message || "";
    if (!reqId) return res.status(502).json({ ok: false, error: "MSG91 did not return an OTP request ID" });
    return res.json({ ok: true, reqId: String(reqId), msg91Type: data?.type || "success" });
  } catch (e) {
    console.error("MSG91 send OTP error:", e?.msg91 || e?.message || e);
    return res.status(e?.statusCode || 502).json({ ok: false, error: e?.message || "MSG91 OTP send failed" });
  }
});

app.post("/api/otp/retry", async (req, res) => {
  const reqId = cleanText(req.body?.reqId, 200);
  const channel = req.body?.retryChannel == null ? null : cleanText(req.body.retryChannel, 20);
  if (!reqId) return res.status(400).json({ ok: false, error: "OTP request ID required" });
  try {
    const body = { reqId };
    if (channel) body.retryChannel = channel;
    const data = await msg91WidgetRequest("retryOtp", body);
    const returnedReqId = data?.reqId || data?.requestId || data?.req_id || data?.message || data?.data?.reqId || data?.data?.requestId || reqId;
    return res.json({ ok: true, reqId: String(returnedReqId), msg91Type: data?.type || "success" });
  } catch (e) {
    console.error("MSG91 retry OTP error:", e?.msg91 || e?.message || e);
    return res.status(e?.statusCode || 502).json({ ok: false, error: e?.message || "MSG91 OTP resend failed" });
  }
});

app.post("/api/otp/verify", async (req, res) => {
  const reqId = cleanText(req.body?.reqId, 200);
  const otp = String(req.body?.otp || "").replace(/\D/g, "");
  if (!reqId) return res.status(400).json({ ok: false, error: "OTP request ID required" });
  if (!/^\d{6}$/.test(otp)) return res.status(400).json({ ok: false, error: "Valid 6-digit OTP required" });
  try {
    const data = await msg91WidgetRequest("verifyOtp", { reqId, otp });
    const accessToken = data?.access_token || data?.accessToken || data?.token || data?.data?.access_token || data?.data?.accessToken || data?.data?.token;
    if (!accessToken) return res.status(502).json({ ok: false, error: "MSG91 verified the OTP but did not return an access token" });
    return res.json({ ok: true, accessToken: String(accessToken) });
  } catch (e) {
    console.error("MSG91 verify OTP error:", e?.msg91 || e?.message || e);
    return res.status(e?.statusCode || 502).json({ ok: false, error: e?.message || "MSG91 OTP verification failed" });
  }
});

app.post("/api/verify-access-token", async (req, res) => {
  const { accessToken, role, name, mobile, age, ageConfirmed } = req.body || {};
  if (!accessToken) return res.status(400).json({ ok: false, error: "Access token required" });
  if (!WIDGET_ID || !MSG91_AUTH_KEY) {
    return res.status(500).json({ ok: false, error: "MSG91 server verification is not configured" });
  }
  if (!requireDb(res)) return;
  if (!SESSION_SECRET) {
    return res.status(500).json({ ok: false, error: "Session security is not configured" });
  }

  try {
    // MSG91's server-side Verify Access Token endpoint expects the
    // account authkey and the widget access-token as form parameters.
    // Do not send widgetId/JSON here; that format can make MSG91 log
    // the access token as "unverified" even when the OTP itself passed.
    const verifyBody = new URLSearchParams({
      authkey: MSG91_AUTH_KEY,
      "access-token": String(accessToken)
    });
    const r = await fetch("https://control.msg91.com/api/v5/widget/verifyAccessToken", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: verifyBody.toString()
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return res.status(r.status).json({ ok: false, msg91: { type: data?.type, message: data?.message } });

    // MSG91 can return a successful access-token verification without
    // echoing the verified mobile number in the JSON response. The widget
    // access token is a JWT in the supported flow, so recover the verified
    // identifier from its claims after MSG91 has accepted the token.
    // Some MSG91 Web OTP configurations return a successful access-token
    // verification without echoing the verified mobile number. In that case
    // use the same mobile identifier that the browser supplied to the widget.
    // The access token has already been accepted by MSG91 at this point.
    const phone =
      findVerifiedPhone(data) ||
      findExactMobile(data) ||
      findPhoneInJwt(accessToken) ||
      normalizePhone(mobile);

    if (!phone) {
      return res.status(422).json({
        ok: false,
        error: "MSG91 verification succeeded, but the verified mobile number could not be resolved."
      });
    }

    const uid = hashUid(phone);
    const requestedRole = normalizeRole(role);
    const requestedName = cleanText(name, 120);
    const requestedAge = Number(age || 0);
    const requestedAgeConfirmed = ageConfirmed === true;
    const isStaffRole = ["Waiter", "Captain", "Butler", "Manager", "Chef Helper", "Chef", "Housekeeping"].includes(requestedRole);
    if (isStaffRole && (!Number.isInteger(requestedAge) || requestedAge < 18 || requestedAge > 100 || !requestedAgeConfirmed)) {
      return res.status(400).json({ ok: false, error: "Staff registration requires age 18 or above and age confirmation." });
    }
    const userRef = db.collection("users").doc(uid);
    const existing = await userRef.get();

    const userData = existing.exists ? existing.data() : {
      uid,
      phone,
      role: requestedRole,
      name: requestedName || "EveFind User",
      age: isStaffRole ? requestedAge : null,
      ageConfirmed: isStaffRole ? requestedAgeConfirmed : false,
      email: "",
      evefindId: uniqueEvefindId(requestedRole, uid),
      verificationStatus: "NOT_VERIFIED",
      subscription: { status: "INACTIVE" },
      createdAt: new Date().toISOString()
    };

    userData.phone = phone;
    userData.evefindId = userData.evefindId || uniqueEvefindId(userData.role || requestedRole, uid);
    userData.verificationStatus = userData.verificationStatus || "NOT_VERIFIED";
    userData.subscription = userData.subscription || { status: "INACTIVE" };
    if (!existing.exists) userData.role = requestedRole;
    if (existing.exists && userData.role === "Cook") userData.role = "Chef Helper";
    if (requestedName) userData.name = requestedName;
    if (isStaffRole && !existing.exists) { userData.age = requestedAge; userData.ageConfirmed = requestedAgeConfirmed; }
    userData.updatedAt = new Date().toISOString();

    await userRef.set(userData, { merge: true });

    const profileRef = db.collection("profiles").doc(uid);
    const profileSnap = await profileRef.get();
    if (!profileSnap.exists) {
      const initialType = profileTypeForRole(userData.role);
      await profileRef.set({
        id: uid,
        type: initialType,
        role: profileRoleLabel(initialType),
        name: userData.name || "EveFind User",
        location: userData.serviceArea || "",
        rate: ["Waiter","Captain","Butler","Manager","Chef Helper","Chef","Housekeeping"].includes(userData.role) ? Number(userData.dailyRate || 0) : null,
        experience: userData.bio || "",
        age: userData.age || null,
        ageConfirmed: userData.ageConfirmed === true,
        services: Array.isArray(userData.servicesOffered) ? userData.servicesOffered.join(", ") : "",
        verified: userData.verificationStatus === "VERIFIED",
        email: userData.email || "",
        mobile: userData.phone || phone,
        evefindId: userData.evefindId,
        aadhaarLast4: userData.aadhaarLast4 || "",
        verificationStatus: userData.verificationStatus || "NOT_VERIFIED",
        rating: Number(userData.rating || 0),
        ratingCount: Number(userData.ratingCount || 0),
        skills: userData.skills || "",
        availability: userData.availability || "",
        resumeText: userData.resumeText || "",
        available: userData.isAvailable !== false,
        agencyId: null,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }

    const sessionPayload = {
      uid,
      role: userData.role,
      iat: Date.now(),
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000
    };
    setSessionCookie(req, res, signSession(sessionPayload));

    const requiresAadhaar = ["Waiter","Captain","Butler","Manager","Chef Helper","Chef","Housekeeping","Agency"].includes(userData.role) && (userData.verificationStatus || "NOT_VERIFIED") === "NOT_VERIFIED";
    res.json({
      ok: true,
      requiresAadhaar,
      user: {
        id: uid,
        role: userData.role,
        name: userData.name || "EveFind User"
      }
    });
  } catch (e) {
    console.error("MSG91/Firebase login error:", e?.message || e);
    res.status(502).json({ ok: false, error: "Secure login could not be completed." });
  }
});

app.get("/api/me", async (req, res) => {
  if (!requireDb(res)) return;
  const session = requireSession(req, res);
  if (!session) return;
  try {
    const user = await getUser(session.uid);
    const profile = await getProfile(session.uid);
    if (!user || !profile) return res.status(404).json({ ok: false, error: "User profile not found" });
    const requiresAadhaar = ["Waiter","Captain","Butler","Manager","Chef Helper","Chef","Housekeeping","Agency"].includes(user.role) && (user.verificationStatus || "NOT_VERIFIED") === "NOT_VERIFIED";
    res.json({ ok: true, requiresAadhaar, user: publicUser(user), profile: publicProfile(profile) });
  } catch (e) {
    res.status(500).json({ ok: false, error: "Could not load account" });
  }
});

app.post("/api/logout", (req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get("/api/profiles", async (req, res) => {
  if (!requireDb(res)) return;
  try {
    const snap = await db.collection("profiles").where("type", "in", ["waiter", "captain", "butler", "manager", "chefhelper", "chef", "housekeeping", "agency", "cook"]).get();
    const profiles = [];
    snap.forEach(doc => {
      const raw = { id: doc.id, ...doc.data() }; if (raw.type === "cook") raw.type = "chefhelper"; if (raw.role === "Professional Cook") raw.role = "Chef Helper"; const p = publicProfile(raw);
      const roleRequiresAadhaar = ["Waiter","Captain","Butler","Manager","Chef Helper","Chef","Housekeeping","Agency","Event Staff Agency"].includes(raw.role) || raw.type === "agency";
      if (roleRequiresAadhaar && (raw.verificationStatus || "NOT_VERIFIED") === "NOT_VERIFIED") return;
      // Every verified Staff/Agency profile is publicly discoverable. Availability only controls whether a booking can proceed; it must not hide the profile from the marketplace.
      profiles.push(p);
    });
    profiles.sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
    res.json({ ok: true, profiles });
  } catch (e) {
    console.error("Profile list error:", e?.message || e);
    res.status(500).json({ ok: false, error: "Could not load staff directory" });
  }
});

app.put("/api/profile", async (req, res) => {
  if (!requireDb(res)) return;
  const session = requireSession(req, res);
  if (!session) return;

  const body = req.body || {};
  const profileRef = db.collection("profiles").doc(session.uid);
  const existing = await profileRef.get();
  if (!existing.exists) return res.status(404).json({ ok: false, error: "Profile not found" });

  const role = session.role;
  const aadhaarRequiredRoles = ["Waiter","Captain","Butler","Manager","Chef Helper","Chef","Housekeeping","Agency"];
  if (aadhaarRequiredRoles.includes(role) && (existing.data().verificationStatus || "NOT_VERIFIED") === "NOT_VERIFIED") {
    return res.status(403).json({ ok: false, error: "Aadhaar Offline e-KYC submission is mandatory for Staff and Agency profiles before saving a professional profile." });
  }
  let type = existing.data().type || profileTypeForRole(role);
  let rate = existing.data().rate ?? null;
  let displayRole = existing.data().role || profileRoleLabel(type);

  if (["Waiter", "Captain", "Butler", "Manager", "Chef Helper", "Chef", "Housekeeping"].includes(role)) {
    type = profileTypeForRole(role);
    rate = Math.max(0, Number(body.rate ?? existing.data().rate ?? 0));
    displayRole = profileRoleLabel(type);
  } else if (role === "Agency") {
    type = "agency";
    rate = null;
    displayRole = "Event Staff Agency";
  } else {
    type = "customer";
    rate = null;
    displayRole = "Customer";
  }

  if (["Waiter","Captain","Butler","Manager","Chef Helper","Chef","Housekeeping"].includes(role)) {
    const staffAge = Math.max(0, Number(body.age ?? existing.data().age ?? 0));
    const staffAgeConfirmed = body.ageConfirmed === true || existing.data().ageConfirmed === true;
    if (!Number.isInteger(staffAge) || staffAge < 18 || staffAge > 100 || !staffAgeConfirmed) {
      return res.status(400).json({ ok: false, error: "Staff profile requires age 18 or above and age confirmation." });
    }
  }

  if (["Waiter","Captain","Butler","Manager","Chef Helper","Housekeeping"].includes(role)) {
    const uniformConfirmed = body.personalUniformConfirmed === true || existing.data().personalUniformConfirmed === true;
    if (!uniformConfirmed) {
      return res.status(400).json({ ok: false, error: "Personal uniform is mandatory for this Staff role: black pant, white/black shirt, black shoes and black socks." });
    }
  }

  if (["Waiter","Captain","Butler","Manager","Chef Helper","Chef","Housekeeping"].includes(role) && rate <= 0) {
    return res.status(400).json({ ok: false, error: "Daily rate is mandatory for every Staff profile." });
  }

  const profilePhoto = cleanText(body.profilePhoto, 180000);
  const portfolioPhotos = Array.isArray(body.portfolioPhotos)
    ? body.portfolioPhotos.slice(0, 4).map(x => cleanText(x, 180000)).filter(Boolean)
    : (Array.isArray(existing.data().portfolioPhotos) ? existing.data().portfolioPhotos.slice(0,4) : []);

  const patch = {
    id: session.uid,
    type,
    role: displayRole,
    name: cleanText(body.name, 120) || existing.data().name || "EveFind User",
    email: cleanText(body.email, 160),
    mobile: existing.data().mobile || existing.data().phone || "",
    evefindId: existing.data().evefindId || uniqueEvefindId(role, session.uid),
    skills: cleanText(body.skills, 1000),
    availability: cleanText(body.availability, 500),
    resumeText: cleanText(body.resumeText, 3000),
    rating: Number(existing.data().rating || 0),
    ratingCount: Number(existing.data().ratingCount || 0),
    verificationStatus: existing.data().verificationStatus || "NOT_VERIFIED",
    aadhaarLast4: existing.data().aadhaarLast4 || "",
    location: cleanText(body.location, 160),
    services: cleanText(body.services, 500),
    chefSpecialties: type === "chef" && Array.isArray(body.chefSpecialties) ? body.chefSpecialties.slice(0,12).map(x => cleanText(x, 60)).filter(Boolean) : (existing.data().chefSpecialties || []),
    experience: cleanText(body.experience, 1000),
    age: ["Waiter","Captain","Butler","Manager","Chef Helper","Chef","Housekeeping"].includes(role) ? Math.max(0, Number(body.age ?? existing.data().age ?? 0)) : null,
    ageConfirmed: ["Waiter","Captain","Butler","Manager","Chef Helper","Chef","Housekeeping"].includes(role) ? body.ageConfirmed === true : false,
    profilePhoto: profilePhoto || existing.data().profilePhoto || "",
    portfolioPhotos,
    available: body.available !== false,
    personalUniformConfirmed: ["Waiter","Captain","Butler","Manager","Chef Helper","Housekeeping"].includes(role) ? (body.personalUniformConfirmed === true || existing.data().personalUniformConfirmed === true) : (role === "Chef" ? false : Boolean(existing.data().personalUniformConfirmed)),
    rate,
    // Client cannot grant itself a verified badge.
    verified: existing.data().verified === true,
    agencyId: existing.data().agencyId || null,
    teamCounts: {
      waiter: Math.max(0, Number(body.waiterCount ?? existing.data().teamCounts?.waiter ?? 0)),
      captain: Math.max(0, Number(body.captainCount ?? existing.data().teamCounts?.captain ?? 0)),
      butler: Math.max(0, Number(body.butlerCount ?? existing.data().teamCounts?.butler ?? 0)),
      manager: Math.max(0, Number(body.managerCount ?? existing.data().teamCounts?.manager ?? 0)),
      chefhelper: Math.max(0, Number(body.chefhelperCount ?? existing.data().teamCounts?.chefhelper ?? existing.data().teamCounts?.cook ?? 0)),
      chef: Math.max(0, Number(body.chefCount ?? existing.data().teamCounts?.chef ?? 0)),
      housekeeping: Math.max(0, Number(body.housekeepingCount ?? existing.data().teamCounts?.housekeeping ?? 0))
    },
    teamRates: {
      waiter: Math.max(0, Number(body.waiterRate ?? existing.data().teamRates?.waiter ?? 0)),
      captain: Math.max(0, Number(body.captainRate ?? existing.data().teamRates?.captain ?? 0)),
      butler: Math.max(0, Number(body.butlerRate ?? existing.data().teamRates?.butler ?? 0)),
      manager: Math.max(0, Number(body.managerRate ?? existing.data().teamRates?.manager ?? 0)),
      chefhelper: Math.max(0, Number(body.chefhelperRate ?? existing.data().teamRates?.chefhelper ?? existing.data().teamRates?.cook ?? 0)),
      chef: Math.max(0, Number(body.chefRate ?? existing.data().teamRates?.chef ?? 0)),
      housekeeping: Math.max(0, Number(body.housekeepingRate ?? existing.data().teamRates?.housekeeping ?? 0))
    },
    razorpayLinkedAccountId: cleanText(existing.data().razorpayLinkedAccountId, 80),
    updatedAt: new Date().toISOString()
  };

  try {
    await profileRef.set(patch, { merge: true });
    await db.collection("users").doc(session.uid).set({
      name: patch.name,
      role,
      mobileNumber: existing.data().mobileNumber || existing.data().phone || "",
      email: patch.email,
      evefindId: patch.evefindId,
      skills: patch.skills,
      availability: patch.availability,
      resumeText: patch.resumeText,
      rating: patch.rating,
      ratingCount: patch.ratingCount,
      aadhaarLast4: patch.aadhaarLast4,
      dailyRate: ["Waiter","Captain","Butler","Manager","Chef Helper","Chef","Housekeeping"].includes(role) ? rate : 0,
      isAvailable: patch.available,
      verificationStatus: existing.data().verificationStatus || "NOT_VERIFIED",
      serviceArea: patch.location,
      experienceYears: Number(existing.data().experienceYears || 1),
      bio: patch.experience,
      staffCount: Number(existing.data().staffCount || 1),
      servicesOffered: patch.services ? patch.services.split(",").map(x => x.trim()).filter(Boolean) : [],
      updatedAt: new Date().toISOString()
    }, { merge: true });
    res.json({ ok: true, profile: publicProfile(patch) });
  } catch (e) {
    res.status(500).json({ ok: false, error: "Could not save profile" });
  }
});


app.get("/api/plans", (req, res) => res.json({ ok: true, plans: PLAN_DEFINITIONS, paymentsReady: Boolean(RAZORPAY_KEY_ID && RAZORPAY_KEY_SECRET), testMode: TEST_MODE }));

app.post("/api/subscription/order", async (req, res) => {
  if (!requireDb(res)) return;
  const session = requireSession(req, res); if (!session) return;
  const planId = cleanText(req.body?.planId, 60);
  const plan = PLAN_DEFINITIONS[planId];
  if (!plan || !planAllowedForRole(plan, session.role)) return res.status(400).json({ ok: false, error: "This plan is not available for your role." });
  try {
    if (TEST_MODE) {
      if (!TEST_MOBILE) return res.status(503).json({ ok: false, error: "Test mode is enabled but no test mobile account is configured." });
      const user = await getUser(session.uid);
      if (user?.phone !== TEST_MOBILE) return res.status(403).json({ ok: false, error: "Test subscription is restricted to the configured test account." });
      const expiresAt = new Date(Date.now() + plan.durationDays * 86400000).toISOString();
      await db.collection("users").doc(session.uid).set({ subscription: { planId, planName: plan.name, amount: plan.amount/100, currency: "INR", status: "ACTIVE", expiresAt, testMode: true, activatedAt: new Date().toISOString() } }, { merge: true });
      return res.json({ ok: true, testMode: true, subscription: { planId, status: "ACTIVE", expiresAt } });
    }
    if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) return res.status(503).json({ ok: false, error: "Payment gateway is not configured yet." });
    const order = await createRazorpayOrder(plan.amount, `EVF-${session.uid.slice(-8)}-${Date.now()}`);
    await db.collection("paymentOrders").doc(order.id).set({ orderId: order.id, uid: session.uid, role: session.role, planId, amount: plan.amount, status: "CREATED", createdAt: new Date().toISOString() });
    res.json({ ok: true, keyId: RAZORPAY_KEY_ID, orderId: order.id, amount: plan.amount, currency: "INR", plan });
  } catch (e) {
    console.error("Subscription order error:", e?.message || e);
    if (e?.message === "RAZORPAY_NOT_CONFIGURED") return res.status(503).json({ ok: false, error: "Payment gateway is not configured yet." });
    if (e?.statusCode === 401) return res.status(401).json({ ok: false, error: "Razorpay authentication failed. Check the server-side API credentials." });
    return res.status(502).json({ ok: false, error: "Could not create payment order." });
  }
});

app.post("/api/subscription/verify", async (req, res) => {
  if (!requireDb(res)) return;
  const session = requireSession(req, res); if (!session) return;
  const { orderId, paymentId, signature, planId } = req.body || {};
  const plan = PLAN_DEFINITIONS[planId];
  if (!orderId || !paymentId || !signature || !plan || !planAllowedForRole(plan, session.role)) return res.status(400).json({ ok: false, error: "Incomplete payment verification data." });
  if (!verifyRazorpaySignature(orderId, paymentId, signature)) return res.status(400).json({ ok: false, error: "Payment signature verification failed." });
  const orderRef = db.collection("paymentOrders").doc(orderId); const orderSnap = await orderRef.get();
  if (!orderSnap.exists) return res.status(404).json({ ok: false, error: "Payment order was not found." });
  const orderData = orderSnap.data();
  if (orderData.uid !== session.uid || orderData.planId !== planId) return res.status(403).json({ ok: false, error: "Payment order could not be matched to this account." });
  if (orderData.status === "PAID" && orderData.paymentId === paymentId) {
    const user = await getUser(session.uid);
    if (user?.subscription?.orderId === orderId) return res.json({ ok: true, subscription: user.subscription, alreadyVerified: true });
  }
  try {
    const payment = await verifyCapturedPayment(paymentId, orderData.amount);
    if (payment.order_id && payment.order_id !== orderId) return res.status(400).json({ ok: false, error: "Payment order mismatch." });
    const expiresAt = new Date(Date.now() + plan.durationDays * 86400000).toISOString();
    const subscription = { planId, planName: plan.name, amount: plan.amount / 100, currency: "INR", status: "ACTIVE", expiresAt, paymentId, orderId, activatedAt: new Date().toISOString(), testMode: false };
    await db.collection("users").doc(session.uid).set({ subscription }, { merge: true });
    await orderRef.set({ status: "PAID", paymentId, verifiedAt: new Date().toISOString() }, { merge: true });
    res.json({ ok: true, subscription });
  } catch (e) {
    console.error("Subscription payment verification error:", e?.message || e);
    if (e?.message === "PAYMENT_AMOUNT_MISMATCH") return res.status(400).json({ ok: false, error: "Paid amount does not match the subscription price." });
    if (String(e?.message || "").startsWith("PAYMENT_NOT_CAPTURED")) return res.status(409).json({ ok: false, error: "Payment is not captured yet. Please wait and retry." });
    return res.status(502).json({ ok: false, error: "Payment was received but membership activation could not be completed." });
  }
});

app.post("/api/support", async (req, res) => {
  if (!requireDb(res)) return;
  const ip = String(req.ip || req.headers["x-forwarded-for"] || "unknown").split(",")[0].trim();
  const now = Date.now();
  const recent = (supportRateMap.get(ip) || []).filter(ts => now - ts < 15 * 60 * 1000);
  if (recent.length >= 5) return res.status(429).json({ ok: false, error: "Too many support requests. Please try again later." });
  recent.push(now);
  if (recent.length) supportRateMap.set(ip, recent); else supportRateMap.delete(ip);
  const name = cleanText(req.body?.name, 120);
  const mobile = normalizePhone(req.body?.mobile);
  const message = cleanText(req.body?.message, 2000);
  if (!name || !/^91\d{10}$/.test(mobile) || !message) return res.status(400).json({ ok: false, error: "Please provide your name, valid mobile number and message." });
  try {
    const ref = await db.collection("supportRequests").add({ name, mobile, message, status: "OPEN", createdAt: new Date().toISOString() });
    res.json({ ok: true, requestId: ref.id, message: "Support request submitted successfully." });
  } catch (e) {
    console.error("Support request error:", e?.message || e);
    res.status(500).json({ ok: false, error: "Support request could not be submitted." });
  }
});

app.post("/api/verification/aadhaar-offline", async (req, res) => {
  if (!requireDb(res)) return;
  const session = requireSession(req, res); if (!session) return;
  if (!["Waiter","Captain","Butler","Manager","Chef Helper","Chef","Housekeeping","Agency"].includes(session.role)) return res.status(403).json({ ok: false, error: "Aadhaar e-KYC is required only for Staff and Agency accounts." });
  const { xml, referenceId, last4 } = req.body || {};
  if (!xml || typeof xml !== "string" || xml.length > 250000) return res.status(400).json({ ok: false, error: "Valid Aadhaar Offline e-KYC XML is required." });
  const parsed = extractAadhaarXmlText(xml);
  const derivedLast4 = safeLast4(parsed.last4) || safeLast4(last4);
  if (!derivedLast4) return res.status(400).json({ ok: false, error: "Could not determine the Aadhaar reference/last four digits from the supplied e-KYC document." });
  let status = "PENDING_PROVIDER_VALIDATION";
  let signatureVerified = false;
  if (UIDAI_OFFLINE_PUBLIC_KEY_PEM) {
    try {
      const { DOMParser } = require("@xmldom/xmldom");
      const xpath = require("xpath");
      const { SignedXml } = require("xml-crypto");
      const doc = new DOMParser().parseFromString(xml, "text/xml");
      const signature = xpath.select1("//*[local-name(.)='Signature' and namespace-uri(.)='http://www.w3.org/2000/09/xmldsig#']", doc);
      if (!signature) return res.status(422).json({ ok: false, error: "The supplied Offline e-KYC XML does not contain a digital signature." });
      const sig = new SignedXml({ publicCert: UIDAI_OFFLINE_PUBLIC_KEY_PEM, getCertFromKeyInfo: () => null });
      sig.loadSignature(signature);
      signatureVerified = sig.checkSignature(xml) === true;
      if (!signatureVerified) return res.status(422).json({ ok: false, error: "UIDAI digital signature validation failed. No verified badge was granted." });
      status = "VERIFIED";
    } catch (e) {
      console.error("Aadhaar XML signature validation error:", e?.message || e);
      return res.status(422).json({ ok: false, error: "Aadhaar digital signature could not be validated. Check the UIDAI public certificate configuration." });
    }
  }
  const patch = { verificationStatus: status, aadhaarLast4: derivedLast4, aadhaarReferenceId: cleanText(referenceId || parsed.referenceId, 120), aadhaarName: cleanText(parsed.name, 120), verificationSubmittedAt: new Date().toISOString() };
  await db.collection("users").doc(session.uid).set(patch, { merge: true });
  await db.collection("profiles").doc(session.uid).set({ verificationStatus: status, aadhaarLast4: derivedLast4, verified: signatureVerified, updatedAt: new Date().toISOString() }, { merge: true });
  res.json({ ok: true, status, verified: signatureVerified, aadhaarLast4: derivedLast4, message: signatureVerified ? "Aadhaar Offline e-KYC signature verified automatically." : "Aadhaar e-KYC received. Configure the UIDAI public certificate to complete automatic cryptographic validation." });
});

app.post("/api/ratings", async (req, res) => {
  if (!requireDb(res)) return;
  const session = requireSession(req, res); if (!session) return;
  const targetId = cleanText(req.body?.profileId, 100); const rating = Number(req.body?.rating); const review = cleanText(req.body?.review, 500);
  if (!targetId || !Number.isInteger(rating) || rating < 1 || rating > 5) return res.status(400).json({ ok: false, error: "Rating must be an integer from 1 to 5." });
  const targetRef = db.collection("profiles").doc(targetId); const target = await targetRef.get();
  if (!target.exists || !["waiter","captain","butler","manager","chefhelper","chef","housekeeping","agency"].includes(target.data().type)) return res.status(404).json({ ok: false, error: "Profile not found." });
  const reviewerRatings = await db.collection("ratings").where("reviewerId", "==", session.uid).get();
  const existingRating = reviewerRatings.docs.some(doc => doc.data().profileId === targetId);
  if (existingRating) return res.status(409).json({ ok: false, error: "You have already rated this profile." });
  const reviewerBookings = await db.collection("bookings").where("customerId", "==", session.uid).get();
  const hasBooking = reviewerBookings.docs.some(doc => doc.data().staffId === targetId && doc.data().paymentStatus === "captured");
  if (!hasBooking) return res.status(403).json({ ok: false, error: "You can rate a profile only after a booking with that professional." });
  const old = target.data(); const oldCount = Number(old.ratingCount || 0); const oldRating = Number(old.rating || 0); const newCount = oldCount + 1; const newRating = ((oldRating * oldCount) + rating) / newCount;
  await targetRef.set({ rating: Math.round(newRating * 10) / 10, ratingCount: newCount, updatedAt: new Date().toISOString() }, { merge: true });
  await db.collection("ratings").add({ reviewerId: session.uid, profileId: targetId, rating, review, createdAt: new Date().toISOString() });
  res.json({ ok: true, rating: Math.round(newRating * 10) / 10, ratingCount: newCount });
});

app.get("/api/resume/:id", async (req, res) => {
  if (!requireDb(res)) return;
  const session = requireSession(req, res); if (!session) return;
  const p = await getProfile(req.params.id); if (!p || !["waiter","captain","butler","manager","chefhelper","chef","housekeeping","agency"].includes(p.type)) return res.status(404).json({ ok: false, error: "Profile not found." });
  res.json({ ok: true, resume: { evefindId: p.evefindId, name: p.name, role: p.role, email: p.email || "", mobile: p.mobile || "", location: p.location || "", experience: p.experience || "", skills: p.skills || "", services: p.services || "", availability: p.availability || "", rating: p.rating || 0, ratingCount: p.ratingCount || 0, verified: p.verified === true, verificationStatus: p.verificationStatus || "NOT_VERIFIED", aadhaarLast4: p.aadhaarLast4 || "" } });
});

app.post("/api/bookings/order", async (req, res) => {
  if (!requireDb(res)) return;
  const session = requireSession(req, res); if (!session) return;
  if (!["Customer", "Agency"].includes(session.role)) return res.status(403).json({ ok: false, error: "Only Customer or Agency accounts can hire staff." });
  const body = req.body || {};
  const payer = await getUser(session.uid);
  const staffId = cleanText(body.staffId, 100);
  if (!staffId) return res.status(400).json({ ok: false, error: "Staff profile is required" });
  const staff = await getProfile(staffId);
  if (!staff || !["waiter","captain","butler","manager","chefhelper","chef","housekeeping","agency"].includes(staff.type)) return res.status(404).json({ ok: false, error: "Staff or agency profile not found" });
  if (staff.available === false) return res.status(409).json({ ok: false, error: "This profile is currently unavailable" });
  const agencyCategory = cleanText(body.staffCategory, 30).toLowerCase();
  const categoryLabels = { waiter:"Waiter", captain:"Captain", butler:"Butler", manager:"Manager", chefhelper:"Chef Helper", chef:"Chef", housekeeping:"Housekeeping" };
  let bookingRole = staff.role || "Event Staff";
  let dailyRate = Number(staff.rate || 0);
  const requestedCount = Math.max(1, Number(body.count || 1));
  const requestedDays = Math.max(1, Number(body.days || 1));
  if (staff.type === "agency") {
    if (!categoryLabels[agencyCategory]) return res.status(400).json({ ok:false, error:"Select the staff category you want from this agency." });
    const availableCount = Math.max(0, Number(staff.teamCounts?.[agencyCategory] || 0));
    dailyRate = Number(staff.teamRates?.[agencyCategory] || 0);
    if (availableCount <= 0) return res.status(409).json({ ok:false, error:`This agency has no ${categoryLabels[agencyCategory].toLowerCase()} team listed.` });
    if (requestedCount > availableCount) return res.status(409).json({ ok:false, error:`Only ${availableCount} ${categoryLabels[agencyCategory].toLowerCase()} staff are currently listed by this agency.` });
    bookingRole = `${categoryLabels[agencyCategory]} · ${staff.name || "Agency"}`;
  }
  const baseAmount = Math.round(Math.max(0, dailyRate) * requestedCount * requestedDays * 100);
  if (baseAmount <= 0) return res.status(400).json({ ok: false, error: "Staff daily wage must be set before online booking." });
  const commissionAmount = Math.round(baseAmount * 0.10);
  const totalAmount = baseAmount + commissionAmount;
  if (!RAZORPAY_KEY_ID || !RAZORPAY_KEY_SECRET) return res.status(503).json({ ok: false, error: "Payment gateway is not configured yet." });
  try {
    const order = await createRazorpayOrder(totalAmount, `EVF-B-${session.uid.slice(-8)}-${Date.now()}`);
    await db.collection("bookingPaymentOrders").doc(order.id).set({
      orderId: order.id, customerId: session.uid, payerRole: session.role, staffId, staffType: staff.type, staffRole: bookingRole, staffCategory: staff.type === "agency" ? agencyCategory : staff.type,
      count: requestedCount, days: requestedDays, dailyRate,
      baseAmount, commissionAmount, totalAmount, status: "CREATED", bookingData: {
        date: cleanText(body.date,40), type: cleanText(body.type,80), location: cleanText(body.location,200),
        latitude: Number.isFinite(Number(body.latitude)) ? Number(body.latitude) : null, longitude: Number.isFinite(Number(body.longitude)) ? Number(body.longitude) : null,
        locationSource: cleanText(body.locationSource,40) || "manual", mapUrl: safeHttpUrl(body.mapUrl)
      }, createdAt: new Date().toISOString()
    });
    res.json({ ok:true, keyId:RAZORPAY_KEY_ID, orderId:order.id, amount:totalAmount, currency:"INR", baseAmount:baseAmount/100, commissionAmount:commissionAmount/100, totalAmount:totalAmount/100, staff:publicProfile(staff), routeEnabled:RAZORPAY_ROUTE_ENABLED });
  } catch(e) {
    console.error("Booking payment order error:", e?.message || e);
    if (e?.statusCode === 401) return res.status(401).json({ ok:false, error:"Razorpay authentication failed. Check LIVE server credentials." });
    res.status(502).json({ ok:false, error:"Could not create booking payment order." });
  }
});

app.post("/api/bookings/verify-payment", async (req, res) => {
  if (!requireDb(res)) return;
  const session = requireSession(req, res); if (!session) return;
  if (!["Customer", "Agency"].includes(session.role)) return res.status(403).json({ ok:false, error:"Only Customer or Agency accounts can confirm paid bookings." });
  const { orderId, paymentId, signature } = req.body || {};
  if (!orderId || !paymentId || !signature) return res.status(400).json({ ok:false, error:"Incomplete payment verification data." });
  if (!verifyRazorpaySignature(orderId, paymentId, signature)) return res.status(400).json({ ok:false, error:"Payment signature verification failed." });
  const orderRef = db.collection("bookingPaymentOrders").doc(orderId); const snap = await orderRef.get();
  if (!snap.exists || snap.data().customerId !== session.uid) return res.status(403).json({ ok:false, error:"Payment order could not be matched to this account." });
  const paidOrder = snap.data();
  if (paidOrder.status === "PAID" && paidOrder.bookingId) {
    const existingBooking = await db.collection("bookings").doc(paidOrder.bookingId).get();
    if (existingBooking.exists) {
      const existingData = existingBooking.data();
      return res.json({ ok: true, alreadyConfirmed: true, booking: { id: existingBooking.id, ...existingData }, payout: existingData.payout || null, commissionAmount: Number(existingData.commissionAmount || 0) });
    }
  }
  try {
    const payment = await verifyCapturedPayment(paymentId, paidOrder.totalAmount);
    const payer = await getProfile(session.uid);
    const staff = await getProfile(paidOrder.staffId);
    if (!staff) return res.status(404).json({ ok:false, error:"Staff profile no longer exists." });
    const b = paidOrder.bookingData || {};
    const booking = {
      customerId: session.uid, customerName: payer?.name || "EveFind User", payerRole: session.role,
      staffId: paidOrder.staffId, staffName: staff.type === "agency" ? `${staff.name || "Agency"} · ${paidOrder.staffRole || "Event Staff"}` : (staff.name || staff.role), staffType: staff.type, role: paidOrder.staffRole || staff.role,
      date:b.date||"", type:b.type||"", count:paidOrder.count, days:paidOrder.days, location:b.location||"", latitude:b.latitude??null, longitude:b.longitude??null,
      locationSource:b.locationSource||"manual", mapUrl:b.mapUrl||"", eventLocation:b.location||"", eventDate:b.date||"", eventType:b.type||"",
      numberOfWorkers:paidOrder.count, numberOfDays:paidOrder.days, dailyRatePerWorker:paidOrder.dailyRate,
      baseAmount:paidOrder.baseAmount/100, commissionRate:10, commissionAmount:paidOrder.commissionAmount/100, totalAmount:paidOrder.totalAmount/100,
      rate:paidOrder.dailyRate, total:paidOrder.totalAmount/100, paymentId, paymentOrderId:orderId, paymentStatus:"captured", status:"Pending",
      payoutStatus:"CASH_SETTLEMENT_PENDING", createdAt:new Date().toISOString()
    };
    const ref = await db.collection("bookings").add(booking);
    let payout = { transferred:false, reason:"LINKED_ACCOUNT_NOT_CONFIGURED" };
    if (staff.razorpayLinkedAccountId) {
      try { payout = await createRouteTransferIfAvailable({ paymentId, linkedAccountId:staff.razorpayLinkedAccountId, amount:paidOrder.baseAmount, bookingId:ref.id }); }
      catch(e){ payout={transferred:false,reason:e?.message||"TRANSFER_FAILED"}; }
    }
    await ref.set({ payoutStatus:payout.transferred?"PAID_TO_STAFF":"CASH_SETTLEMENT_PENDING", payout:payout, commissionStatus:"RETAINED_BY_EVEFIND" }, {merge:true});
    await orderRef.set({status:"PAID", paymentId, bookingId:ref.id, verifiedAt:new Date().toISOString()}, {merge:true});
    res.json({ok:true, booking:{id:ref.id,...booking,payoutStatus:payout.transferred?"PAID_TO_STAFF":"CASH_SETTLEMENT_PENDING"}, payout, commissionAmount:paidOrder.commissionAmount/100});
  } catch(e) {
    console.error("Booking payment verification error:", e?.message || e);
    if (e?.message === "PAYMENT_AMOUNT_MISMATCH") return res.status(400).json({ok:false,error:"Paid amount does not match the booking total."});
    if (String(e?.message||"").startsWith("PAYMENT_NOT_CAPTURED")) return res.status(409).json({ok:false,error:"Payment is not captured yet. Please wait and retry."});
    res.status(502).json({ok:false,error:"Payment was received but booking confirmation could not be completed."});
  }
});

app.get("/api/bookings", async (req, res) => {
  if (!requireDb(res)) return;
  const session = requireSession(req, res);
  if (!session) return;

  try {
    const field = ["Customer", "Agency"].includes(session.role) ? "customerId" : "staffId";
    const snap = await db.collection("bookings").where(field, "==", session.uid).get();
    const bookings = [];
    snap.forEach(doc => bookings.push({ id: doc.id, ...doc.data() }));
    bookings.sort((a, b) => String(b.createdAt || "").localeCompare(String(a.createdAt || "")));
    res.json({ ok: true, bookings });
  } catch (e) {
    res.status(500).json({ ok: false, error: "Could not load booking requests" });
  }
});

app.patch("/api/bookings/:id/status", async (req, res) => {
  if (!requireDb(res)) return;
  const session = requireSession(req, res);
  if (!session) return;
  if (!["Waiter", "Captain", "Butler", "Manager", "Chef Helper", "Chef", "Housekeeping", "Agency"].includes(session.role)) return res.status(403).json({ ok: false, error: "Only service professionals or agencies can update requests" });

  const status = ["Accepted", "Declined"].includes(req.body?.status) ? req.body.status : "";
  if (!status) return res.status(400).json({ ok: false, error: "Invalid booking status" });

  try {
    const ref = db.collection("bookings").doc(req.params.id);
    const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ ok: false, error: "Booking not found" });
    const booking = snap.data();
    if (booking.staffId !== session.uid) return res.status(403).json({ ok: false, error: "You cannot update this booking" });
    await ref.update({ status, updatedAt: new Date().toISOString() });
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ ok: false, error: "Could not update booking" });
  }
});

app.post("/api/bookings/:id/refund", async (req, res) => {
  if (!requireDb(res)) return;
  const session = requireSession(req, res); if (!session) return;
  try {
    const ref = db.collection("bookings").doc(req.params.id); const snap = await ref.get();
    if (!snap.exists) return res.status(404).json({ok:false,error:"Booking not found"});
    const b = snap.data();
    if (b.customerId !== session.uid) return res.status(403).json({ok:false,error:"Only the payer can request this refund"});
    if (!b.paymentId || b.paymentStatus !== "captured") return res.status(409).json({ok:false,error:"This booking has no refundable captured payment."});
    if (b.refundStatus === "FULL_REFUNDED") return res.json({ok:true,alreadyRefunded:true});
    const reason=cleanText(req.body?.reason,200)||"Customer requested refund";
    if (b.payoutStatus === "PAID_TO_STAFF") {
      await ref.set({status:"Refund Requested",refundStatus:"REFUND_REVIEW_REQUIRED",refundReason:reason,refundRequestedAt:new Date().toISOString()},{merge:true});
      return res.json({ok:true,reviewRequired:true,amount:Number(b.totalAmount||b.total||0),message:"Staff payout has already been sent, so this refund requires settlement review before the Razorpay refund is issued."});
    }
    const refund = await razorpayRequest("POST", `/payments/${encodeURIComponent(b.paymentId)}/refund`, { amount: Math.round(Number(b.totalAmount || b.total || 0) * 100), notes:{booking_id:req.params.id, reason} });
    await ref.set({
      status:"Refunded",
      refundStatus:"FULL_REFUNDED",
      refundId:refund.id,
      refundedAmount:Number(b.totalAmount||b.total||0),
      refundedAt:new Date().toISOString(),
      payoutStatus:"NOT_PAID_TO_STAFF",
      commissionStatus:"REVERSED",
      commissionReversedAmount:Number(b.commissionAmount || 0),
      netCommissionAmount:0
    },{merge:true});
    res.json({ok:true,refundId:refund.id,amount:Number(b.totalAmount||b.total||0)});
  } catch(e) {
    console.error("Booking refund error:",e?.message||e);
    res.status(502).json({ok:false,error:"Refund could not be completed. Please try again."});
  }
});

app.get("/api/bookings/:id/customer", async (req, res) => {
  if (!requireDb(res)) return;
  const session = requireSession(req, res);
  if (!session) return;
  if (!["Waiter", "Captain", "Butler", "Manager", "Chef Helper", "Chef", "Housekeeping", "Agency"].includes(session.role)) return res.status(403).json({ ok: false, error: "Not allowed" });

  try {
    const bookingSnap = await db.collection("bookings").doc(req.params.id).get();
    if (!bookingSnap.exists || bookingSnap.data().staffId !== session.uid) {
      return res.status(403).json({ ok: false, error: "Not allowed" });
    }
    const customerId = bookingSnap.data().customerId;
    const p = await getProfile(customerId);
    if (!p) return res.status(404).json({ ok: false, error: "Customer profile not found" });
    res.json({
      ok: true,
      customer: {
        id: p.id,
        name: p.name || "Customer",
        location: p.location || "",
        services: p.services || "",
        experience: p.experience || ""
      }
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: "Could not load customer profile" });
  }
});

app.use((req, res) => res.sendFile(path.join(__dirname, "index.html")));

app.listen(PORT, () => console.log(`EveFind server running on ${PORT}`));
