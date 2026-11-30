/**
 * Matrimony server: auth, UPI approval and entitlement rules.
 * Runs with Node.js built-ins only: node server.js
 *
 * Quick configuration
 * -------------------
 * Local: npm start -> creates demo accounts and sample profiles.
 * Live:  set NODE_ENV=production, ADMIN_EMAIL and ADMIN_PASSWORD, and point
 *        MATRIMONY_DATA_DIR / MATRIMONY_UPLOAD_DIR at a persistent disk.
 *        See DEPLOY.md for a short step-by-step guide.
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const IS_PRODUCTION = process.env.NODE_ENV === 'production';
// Local default is 4100 so a dev server on 3000/3001 does not get in the way.
const PORT = Number(process.env.PORT || 4100);
const HOST = process.env.HOST; // unset = listen on all interfaces
const BASE_DIR = __dirname;
const PUBLIC_DIR = path.join(BASE_DIR, 'public');
const DATA_DIR = process.env.MATRIMONY_DATA_DIR || path.join(BASE_DIR, 'data');
const UPLOAD_DIR = process.env.MATRIMONY_UPLOAD_DIR || path.join(BASE_DIR, 'uploads');
const PHOTO_DIR = path.join(UPLOAD_DIR, 'photos');
const DATA_FILE = path.join(DATA_DIR, 'store.json');

// These three values are the product rules. Change them here or via env vars.
const PRICE = Number(process.env.MATRIMONY_PRICE || 999);
const SUBSCRIPTION_DAYS = Number(process.env.MATRIMONY_SUBSCRIPTION_DAYS || 90);
const REVEAL_LIMIT = Number(process.env.MATRIMONY_REVEAL_LIMIT || 75);
const SESSION_DAYS = 7;
const MAX_BODY = 9 * 1024 * 1024;
const MAX_PHOTO_BYTES = 4 * 1024 * 1024;
const MAX_PHOTOS = 3;

// Live admin credentials come from the host. Never put them in the frontend.
const ADMIN_EMAIL = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const ADMIN_PASSWORD = String(process.env.ADMIN_PASSWORD || '');
let generatedAdminPassword = null;

for (const dir of [PUBLIC_DIR, DATA_DIR, UPLOAD_DIR, PHOTO_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

function nowIso() {
  return new Date().toISOString();
}

function plusDays(days, from = Date.now()) {
  return new Date(from + days * 24 * 60 * 60 * 1000).toISOString();
}

function newId(prefix) {
  return `${prefix}_${crypto.randomUUID().slice(0, 8)}`;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${hash}`;
}

function verifyPassword(password, stored) {
  try {
    const [scheme, salt, expected] = String(stored).split('$');
    if (scheme !== 'scrypt' || !salt || !expected) return false;
    const actual = crypto.scryptSync(String(password), salt, 64);
    const expectedBuf = Buffer.from(expected, 'hex');
    return actual.length === expectedBuf.length && crypto.timingSafeEqual(actual, expectedBuf);
  } catch {
    return false;
  }
}

function freshStore() {
  return {
    users: [],
    profiles: [],
    sessions: [],
    subscriptions: [],
    payments: [],
    reveals: [],
    audit: []
  };
}

let store = freshStore();

function saveStore() {
  const tmp = `${DATA_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store, null, 2));
  fs.renameSync(tmp, DATA_FILE);
}

function loadOrSeed() {
  if (fs.existsSync(DATA_FILE)) {
    try {
      store = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
      for (const key of Object.keys(freshStore())) {
        if (!Array.isArray(store[key])) store[key] = [];
      }
      for (const profile of store.profiles) {
        if (!Array.isArray(profile.photos)) profile.photos = [];
      }
      return;
    } catch (err) {
      console.error('Could not read data store, re-seeding:', err.message);
    }
  }
  store = freshStore();
  seed();
  saveStore();
}

function seed() {
  const created = nowIso();

  // In production the admin password is supplied by the host. If it is missing,
  // generate one and print it once so no default password ever goes live.
  let adminEmail = ADMIN_EMAIL || (IS_PRODUCTION ? 'admin@local' : 'admin@local.test');
  let adminPassword = ADMIN_PASSWORD;
  if (!adminPassword) {
    if (IS_PRODUCTION) {
      adminPassword = crypto.randomBytes(9).toString('base64url');
      generatedAdminPassword = adminPassword;
    } else {
      adminPassword = 'Admin@123';
    }
  }

  store.users.push({
    id: 'usr_admin',
    email: adminEmail,
    password_hash: hashPassword(adminPassword),
    role: 'admin',
    full_name: IS_PRODUCTION ? 'Administrator' : 'Local Admin',
    profile_completed: true,
    created_at: created
  });

  // Demo members are local-only. A live site starts with just the admin account;
  // real members join through the registration page.
  if (!IS_PRODUCTION) {
    store.users.push({
      id: 'usr_demo',
      email: 'demo@example.com',
      password_hash: hashPassword('Demo@123'),
      role: 'member',
      full_name: 'Demo Member',
      profile_completed: true,
      created_at: created
    });

    store.profiles.push({
      user_id: 'usr_demo',
      gender: 'Male',
      age: 30,
      sub_caste: 'Jain - Oswal',
      location: 'Mumbai, Maharashtra',
      education: 'B.Tech',
      occupation: 'Product Manager',
      company: 'Local Demo Pvt Ltd',
      annual_income: '₹20 - 25 LPA',
      diet: 'Jain Vegetarian',
      mother_tongue: 'Gujarati',
      marital_status: 'Never Married',
      about: 'Demo member used to test registration, payment approval, contact unlock and the 75-profile reveal limit.',
      pref_age: '25 to 33',
      pref_gender: 'Female',
      phone: '',
      email: '',
      guardian_contact: '',
      contact_verified: false,
      photos: [],
      created_at: created
    });

    const seedMembers = [
      ['Meera Jain', 'Female', 26, 'Jain - Shwetambar', 'Pune', 'CA', 'Chartered Accountant', 92],
      ['Rishabh Shah', 'Male', 29, 'Jain - Shwetambar', 'Mumbai', 'B.Tech + MBA', 'FinTech Manager', 95],
      ['Ananya Singhi', 'Female', 25, 'Jain - Terapanthi', 'Bengaluru', 'M.Sc', 'Data Scientist', 90],
      ['Siddharth Doshi', 'Male', 31, 'Jain - Oswal', 'Ahmedabad', 'B.Tech', 'Software Architect', 94],
      ['Tanvi Gandhi', 'Female', 27, 'Jain - Sthanakwasi', 'Surat', 'MD', 'Dermatologist', 91],
      ['Aarav Jain', 'Male', 28, 'Jain - Digambar', 'Jaipur', 'B.Arch', 'Architect', 89],
      ['Yashvi Parikh', 'Female', 28, 'Jain - Porwal', 'Mumbai', 'LL.B', 'Legal Counsel', 93],
      ['Bhavik Kothari', 'Male', 32, 'Jain - Shwetambar', 'Pune', 'FCA', 'Tax Partner', 88],
      ['Jhanvi Bhandari', 'Female', 26, 'Jain - Khandelwal', 'Delhi NCR', 'MBA', 'Brand Lead', 90],
      ['Moksh Chordia', 'Male', 33, 'Jain - Terapanthi', 'Bengaluru', 'B.Tech', ' Founder', 96],
      ['Nisha Chaturvedi', 'Female', 29, 'Jain - Oswal', 'Kolkata', 'B.Com', 'Finance Lead', 87],
      ['Parag MN', 'Male', 30, 'Jain - Shwetambar', 'Chennai', 'M.Tech', 'Cloud Engineer', 86]
    ];

    seedMembers.forEach((m, i) => {
      const [full_name, gender, age, sub_caste, city, education, occupation, score] = m;
      const id = `mem_${String(i + 1).padStart(2, '0')}`;
      const emailLocal = full_name.toLowerCase().replace(/[^a-z]/g, '.');
      store.users.push({
        id,
        email: `${emailLocal}@example.com`,
        password_hash: hashPassword('Member@123'),
        role: 'member',
        full_name,
        profile_completed: true,
        created_at: created
      });
      store.profiles.push({
        user_id: id,
        gender,
        age,
        sub_caste,
        location: `${city}, India`,
        education,
        occupation,
        company: 'Verified Family',
        annual_income: '₹18 - 45 LPA',
        diet: 'Jain Vegetarian',
        mother_tongue: 'Gujarati',
        marital_status: 'Never Married',
        about: `${occupation} from a respected Jain family in ${city}. Looking for a cultured, educated life partner.`,
        pref_age: '25 to 35',
        pref_gender: gender === 'Male' ? 'Female' : 'Male',
        phone: `+91 98${String(100 + i * 37)} ${String(10000 + i * 111)}`,
        email: `${emailLocal}@jainmatrimony.local`,
        guardian_contact: `Parent verified · +91 99${String(200 + i * 29)} ${String(20000 + i * 222)}`,
        contact_verified: true,
        photos: [],
        created_at: created
      });
    });
  }
}

loadOrSeed();

function sendJson(res, status, body, extraHeaders = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(payload),
    ...extraHeaders
  });
  res.end(payload);
}

function sendText(res, status, text, contentType) {
  res.writeHead(status, {
    'Content-Type': contentType || 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(text)
  });
  res.end(text);
}

function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie || '';
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  }
  return out;
}

function sessionToken(req) {
  return parseCookies(req).lps_session || '';
}

function sessionUser(req) {
  const token = sessionToken(req);
  if (!token) return null;
  const session = store.sessions.find((s) => s.token === token && Date.parse(s.expires_at) > Date.now());
  if (!session) return null;
  return store.users.find((u) => u.id === session.user_id) || null;
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  store.sessions.push({
    token,
    user_id: userId,
    created_at: nowIso(),
    expires_at: plusDays(SESSION_DAYS)
  });
  return token;
}

// A live site runs behind HTTPS (directly or through a proxy). The Secure flag
// keeps the session cookie out of plain HTTP requests.
function cookieFlags(req) {
  const forwarded = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  const secure = IS_PRODUCTION || forwarded === 'https' ? '; Secure' : '';
  return `Path=/; HttpOnly; SameSite=Lax${secure}`;
}

function setSessionCookie(req, res, token) {
  res.setHeader(
    'Set-Cookie',
    `lps_session=${encodeURIComponent(token)}; ${cookieFlags(req)}; Max-Age=${SESSION_DAYS * 24 * 60 * 60}`
  );
}

function clearSessionCookie(req, res) {
  res.setHeader('Set-Cookie', `lps_session=; ${cookieFlags(req)}; Max-Age=0`);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('Request body too large. Screenshot must be under 8 MB.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch (err) {
        reject(new Error('Invalid JSON body.'));
      }
    });
    req.on('error', reject);
  });
}

function publicUser(user) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    full_name: user.full_name,
    profile_completed: Boolean(user.profile_completed),
    created_at: user.created_at
  };
}

function profileFor(userId) {
  return store.profiles.find((p) => p.user_id === userId) || null;
}

function entitlementFor(userId) {
  const now = Date.now();
  const subscriptions = store.subscriptions
    .filter((s) => s.user_id === userId)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const sub = subscriptions[0];

  if (!sub) {
    return {
      active: false,
      reason: 'No active subscription. Submit a UPI payment proof and wait for admin approval.',
      limit: REVEAL_LIMIT,
      used: 0,
      remaining: 0,
      days_remaining: 0,
      starts_at: null,
      ends_at: null,
      subscription_id: null
    };
  }

  if (sub.status === 'active' && Date.parse(sub.ends_at) <= now) {
    sub.status = 'expired';
    saveStore();
  }

  const active = sub.status === 'active' && Date.parse(sub.ends_at) > now;
  const used = store.reveals.filter((r) => r.subscription_id === sub.id).length;
  const remaining = active ? Math.max(0, REVEAL_LIMIT - used) : 0;
  const daysRemaining = active
    ? Math.max(0, Math.ceil((Date.parse(sub.ends_at) - now) / (24 * 60 * 60 * 1000)))
    : 0;

  let reason = null;
  if (!active) {
    reason = sub.status === 'expired'
      ? 'Subscription expired. Submit a new payment proof to renew.'
      : 'No active subscription.';
  } else if (remaining === 0) {
    reason = 'All 75 profile reveals have been used for this subscription.';
  }

  return {
    active,
    reason,
    limit: REVEAL_LIMIT,
    used,
    remaining,
    days_remaining: daysRemaining,
    starts_at: sub.starts_at,
    ends_at: sub.ends_at,
    subscription_id: sub.id,
    status: sub.status
  };
}

function publicMember(user, profile) {
  return {
    id: user.id,
    full_name: user.full_name,
    gender: profile.gender || '',
    age: profile.age || '',
    sub_caste: profile.sub_caste || '',
    location: profile.location || '',
    education: profile.education || '',
    occupation: profile.occupation || '',
    company: profile.company || '',
    annual_income: profile.annual_income || '',
    diet: profile.diet || '',
    mother_tongue: profile.mother_tongue || '',
    marital_status: profile.marital_status || '',
    about: profile.about || '',
    match_score: 85 + ((user.id.charCodeAt(user.id.length - 1) || 0) % 15),
    contact_available: Boolean(profile.contact_verified),
    photos: photoList(profile)
  };
}

function photoList(profile) {
  return (profile.photos || []).map((photo) => ({
    id: photo.id,
    url: `/api/photos/${encodeURIComponent(photo.file)}`,
    uploaded_at: photo.uploaded_at
  }));
}

function audit(actorId, action, targetId, metadata = {}) {
  store.audit.push({
    id: newId('aud'),
    actor_id: actorId,
    action,
    target_id: targetId,
    metadata,
    created_at: nowIso()
  });
}

function requireMember(req, res) {
  const user = sessionUser(req);
  if (!user) {
    sendJson(res, 401, { success: false, error: 'Please log in to continue.', code: 'AUTH_REQUIRED' });
    return null;
  }
  return user;
}

function requireAdmin(req, res) {
  const user = requireMember(req, res);
  if (!user) return null;
  if (user.role !== 'admin') {
    sendJson(res, 403, { success: false, error: 'Administrator access required.', code: 'ADMIN_REQUIRED' });
    return null;
  }
  return user;
}

function requireCompletedProfile(req, res) {
  const user = requireMember(req, res);
  if (!user) return null;
  if (!user.profile_completed) {
    sendJson(res, 403, {
      success: false,
      error: 'Complete your profile before browsing member directory.',
      code: 'PROFILE_REQUIRED'
    });
    return null;
  }
  return user;
}

function validateImageData(value, maxBytes = MAX_PHOTO_BYTES) {
  const match = /^data:image\/(png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(value || ''));
  if (!match) return null;
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > maxBytes) return null;
  return { buffer, ext: match[1] === 'jpeg' ? 'jpg' : match[1] };
}

async function handleApi(req, res, url, p) {
  const method = req.method;

  if (p === '/api/health' && method === 'GET') {
    return sendJson(res, 200, {
      success: true,
      service: 'matrimony',
      mode: IS_PRODUCTION ? 'live' : 'local',
      price: PRICE,
      subscription_days: SUBSCRIPTION_DAYS,
      reveal_limit: REVEAL_LIMIT,
      users: store.users.length
    });
  }

  // The pages read this once so price and demo hints stay in sync with the server.
  if (p === '/api/config' && method === 'GET') {
    return sendJson(res, 200, {
      success: true,
      demo: !IS_PRODUCTION,
      price: PRICE,
      subscription_days: SUBSCRIPTION_DAYS,
      reveal_limit: REVEAL_LIMIT,
      max_photos: MAX_PHOTOS
    });
  }

  if (p === '/api/auth/register' && method === 'POST') {
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const fullName = String(body.full_name || '').trim();

    if (!/^\S+@\S+\.\S+$/.test(email)) {
      return sendJson(res, 400, { success: false, error: 'Enter a valid email address.' });
    }
    if (password.length < 8) {
      return sendJson(res, 400, { success: false, error: 'Password must be at least 8 characters.' });
    }
    if (store.users.some((u) => u.email === email)) {
      return sendJson(res, 409, { success: false, error: 'An account with this email already exists.' });
    }

    const user = {
      id: newId('usr'),
      email,
      password_hash: hashPassword(password),
      role: 'member',
      full_name: fullName || email.split('@')[0],
      profile_completed: false,
      created_at: nowIso()
    };
    store.users.push(user);
    const token = createSession(user.id);
    audit(user.id, 'register', user.id);
    saveStore();
    setSessionCookie(req, res, token);
    return sendJson(res, 201, { success: true, user: publicUser(user) });
  }

  if (p === '/api/auth/login' && method === 'POST') {
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const user = store.users.find((u) => u.email === email);

    if (!user || !verifyPassword(password, user.password_hash)) {
      return sendJson(res, 401, { success: false, error: 'Invalid email or password.' });
    }

    const token = createSession(user.id);
    audit(user.id, 'login', user.id);
    saveStore();
    setSessionCookie(req, res, token);
    return sendJson(res, 200, { success: true, user: publicUser(user) });
  }

  if (p === '/api/auth/logout' && method === 'POST') {
    const token = sessionToken(req);
    store.sessions = store.sessions.filter((s) => s.token !== token);
    saveStore();
    clearSessionCookie(req, res);
    return sendJson(res, 200, { success: true });
  }

  if (p === '/api/auth/me' && method === 'GET') {
    const user = requireMember(req, res);
    if (!user) return;
    return sendJson(res, 200, {
      success: true,
      user: publicUser(user),
      entitlement: entitlementFor(user.id)
    });
  }

  if (p === '/api/profile' && method === 'GET') {
    const user = requireMember(req, res);
    if (!user) return;
    const profile = profileFor(user.id);
    return sendJson(res, 200, {
      success: true,
      user: publicUser(user),
      profile: profile ? { ...profile, photos: photoList(profile) } : null,
      entitlement: entitlementFor(user.id)
    });
  }

  if (p === '/api/profile' && method === 'POST') {
    const user = requireMember(req, res);
    if (!user) return;
    const body = await readBody(req);
    const ent = entitlementFor(user.id);
    const existing = profileFor(user.id) || {};
    const canEditContact = ent.active || user.role === 'admin';

    const phone = canEditContact ? String(body.phone || existing.phone || '').trim() : String(existing.phone || '').trim();
    const email = canEditContact ? String(body.email || existing.email || '').trim() : String(existing.email || '').trim();
    const guardian = canEditContact
      ? String(body.guardian_contact || existing.guardian_contact || '').trim()
      : String(existing.guardian_contact || '').trim();

    const profile = {
      user_id: user.id,
      gender: String(body.gender || existing.gender || '').trim(),
      age: Number(body.age || existing.age || 0) || 0,
      sub_caste: String(body.sub_caste || existing.sub_caste || '').trim(),
      location: String(body.location || existing.location || '').trim(),
      education: String(body.education || existing.education || '').trim(),
      occupation: String(body.occupation || existing.occupation || '').trim(),
      company: String(body.company || existing.company || '').trim(),
      annual_income: String(body.annual_income || existing.annual_income || '').trim(),
      diet: String(body.diet || existing.diet || '').trim(),
      mother_tongue: String(body.mother_tongue || existing.mother_tongue || '').trim(),
      marital_status: String(body.marital_status || existing.marital_status || '').trim(),
      about: String(body.about || existing.about || '').trim(),
      pref_age: String(body.pref_age || existing.pref_age || '').trim(),
      pref_gender: String(body.pref_gender || existing.pref_gender || '').trim(),
      phone,
      email,
      guardian_contact: guardian,
      contact_verified: Boolean(phone && email && canEditContact),
      photos: Array.isArray(existing.photos) ? existing.photos : [],
      updated_at: nowIso(),
      created_at: existing.created_at || nowIso()
    };

    const idx = store.profiles.findIndex((x) => x.user_id === user.id);
    if (idx >= 0) store.profiles[idx] = profile;
    else store.profiles.push(profile);

    user.full_name = String(body.full_name || user.full_name || '').trim() || user.full_name;
    user.profile_completed = Boolean(profile.gender && profile.location && profile.about);
    audit(user.id, 'profile_saved', user.id, { contact_unlocked: canEditContact });
    saveStore();

    return sendJson(res, 200, {
      success: true,
      message: canEditContact
        ? 'Profile saved. Contact details are now visible to paid members.'
        : 'Profile saved. Contact fields unlock after payment approval.',
      user: publicUser(user),
      profile,
      entitlement: entitlementFor(user.id)
    });
  }

  if (p === '/api/profile/photos' && method === 'POST') {
    const user = requireMember(req, res);
    if (!user) return;
    const body = await readBody(req);
    const image = validateImageData(body.imageData);
    if (!image) {
      return sendJson(res, 400, {
        success: false,
        error: 'Upload a PNG/JPG/WEBP photo under 4 MB.'
      });
    }

    let profile = profileFor(user.id);
    if (!profile) {
      profile = { user_id: user.id, photos: [], created_at: nowIso() };
      store.profiles.push(profile);
    }
    if (!Array.isArray(profile.photos)) profile.photos = [];
    if (profile.photos.length >= MAX_PHOTOS) {
      return sendJson(res, 409, {
        success: false,
        error: `You can upload at most ${MAX_PHOTOS} photos. Remove one first.`,
        code: 'PHOTO_LIMIT'
      });
    }

    const id = newId('pho');
    const file = `${id}.${image.ext}`;
    fs.writeFileSync(path.join(PHOTO_DIR, file), image.buffer);

    profile.photos.push({
      id,
      file,
      mime: `image/${image.ext === 'jpg' ? 'jpeg' : image.ext}`,
      uploaded_at: nowIso()
    });
    profile.updated_at = nowIso();
    audit(user.id, 'photo_added', id, { count: profile.photos.length });
    saveStore();

    return sendJson(res, 201, {
      success: true,
      message: `Photo uploaded (${profile.photos.length}/${MAX_PHOTOS}).`,
      photos: photoList(profile)
    });
  }

  const removePhotoMatch = /^\/api\/profile\/photos\/([^/]+)$/.exec(p);
  if (removePhotoMatch && method === 'DELETE') {
    const user = requireMember(req, res);
    if (!user) return;
    const photoId = decodeURIComponent(removePhotoMatch[1]);
    const profile = profileFor(user.id);
    const photo = profile && (profile.photos || []).find((x) => x.id === photoId);
    if (!photo) {
      return sendJson(res, 404, { success: false, error: 'Photo not found.' });
    }

    profile.photos = profile.photos.filter((x) => x.id !== photoId);
    profile.updated_at = nowIso();
    const filePath = path.join(PHOTO_DIR, path.basename(photo.file));
    if (filePath.startsWith(PHOTO_DIR) && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    audit(user.id, 'photo_removed', photoId);
    saveStore();

    return sendJson(res, 200, {
      success: true,
      message: `Photo removed (${profile.photos.length}/${MAX_PHOTOS}).`,
      photos: photoList(profile)
    });
  }

  if (p === '/api/entitlement' && method === 'GET') {
    const user = requireMember(req, res);
    if (!user) return;
    return sendJson(res, 200, { success: true, entitlement: entitlementFor(user.id) });
  }

  if (p === '/api/members' && method === 'GET') {
    const user = requireCompletedProfile(req, res);
    if (!user) return;
    const gender = String(url.searchParams.get('gender') || '').trim().toLowerCase();
    const query = String(url.searchParams.get('query') || '').trim().toLowerCase();

    const list = store.users
      .filter((u) => u.role === 'member' && u.id !== user.id && u.profile_completed)
      .map((u) => ({ user: u, profile: profileFor(u.id) }))
      .filter(({ profile }) => profile)
      .filter(({ profile }) => !gender || String(profile.gender).toLowerCase() === gender)
      .filter(({ user: u, profile }) => {
        if (!query) return true;
        return [u.full_name, profile.sub_caste, profile.location, profile.education, profile.occupation]
          .join(' ')
          .toLowerCase()
          .includes(query);
      })
      .map(({ user: u, profile }) => publicMember(u, profile));

    return sendJson(res, 200, {
      success: true,
      count: list.length,
      data: list,
      entitlement: entitlementFor(user.id)
    });
  }

  const revealMatch = /^\/api\/members\/([^/]+)\/reveal$/.exec(p);
  if (revealMatch && method === 'POST') {
    const user = requireCompletedProfile(req, res);
    if (!user) return;
    const targetId = decodeURIComponent(revealMatch[1]);
    const target = store.users.find((u) => u.id === targetId && u.role === 'member');
    if (!target || target.id === user.id) {
      return sendJson(res, 404, { success: false, error: 'Member not found.' });
    }

    const ent = entitlementFor(user.id);
    if (!ent.active) {
      return sendJson(res, 403, {
        success: false,
        error: ent.reason || 'An active subscription is required.',
        code: 'NO_SUBSCRIPTION'
      });
    }

    const existing = store.reveals.find(
      (r) => r.subscriber_id === user.id && r.target_id === targetId && r.subscription_id === ent.subscription_id
    );

    if (!existing) {
      if (ent.remaining <= 0) {
        return sendJson(res, 403, {
          success: false,
          error: 'You have used all 75 profile reveals for this subscription.',
          code: 'LIMIT_REACHED'
        });
      }
      store.reveals.push({
        id: newId('rev'),
        subscriber_id: user.id,
        target_id: targetId,
        subscription_id: ent.subscription_id,
        revealed_at: nowIso()
      });
      audit(user.id, 'contact_revealed', targetId, { subscription_id: ent.subscription_id });
      saveStore();
    }

    const profile = profileFor(targetId) || {};
    if (!profile.contact_verified) {
      return sendJson(res, 200, {
        success: true,
        member: publicMember(target, profile),
        contact: null,
        message: 'This member has not added verified contact details yet.',
        entitlement: entitlementFor(user.id)
      });
    }

    return sendJson(res, 200, {
      success: true,
      member: publicMember(target, profile),
      contact: {
        phone: profile.phone,
        email: profile.email,
        guardian_contact: profile.guardian_contact
      },
      entitlement: entitlementFor(user.id)
    });
  }

  if (p === '/api/recent' && method === 'GET') {
    const user = requireMember(req, res);
    if (!user) return;
    const list = store.reveals
      .filter((r) => r.subscriber_id === user.id)
      .sort((a, b) => String(b.revealed_at).localeCompare(String(a.revealed_at)))
      .map((r) => {
        const target = store.users.find((u) => u.id === r.target_id);
        const profile = profileFor(r.target_id);
        if (!target || !profile) return null;
        return {
          id: target.id,
          full_name: target.full_name,
          location: profile.location,
          revealed_at: r.revealed_at,
          contact: {
            phone: profile.phone,
            email: profile.email,
            guardian_contact: profile.guardian_contact
          }
        };
      })
      .filter(Boolean);
    return sendJson(res, 200, { success: true, data: list });
  }

  if (p === '/api/payments/proof' && method === 'POST') {
    const user = requireMember(req, res);
    if (!user) return;
    const body = await readBody(req);
    const amount = Number(body.amount);
    const upiRef = String(body.upi_ref || '').trim();
    const image = validateImageData(body.imageData, 8 * 1024 * 1024);

    if (!Number.isFinite(amount) || amount <= 0) {
      return sendJson(res, 400, { success: false, error: 'Enter a valid amount.' });
    }
    if (upiRef.length < 6) {
      return sendJson(res, 400, { success: false, error: 'Enter the UPI transaction reference.' });
    }
    if (!image) {
      return sendJson(res, 400, { success: false, error: 'Upload a PNG/JPG/WEBP screenshot under 8 MB.' });
    }

    const duplicate = store.payments.find((x) => x.upi_ref.toLowerCase() === upiRef.toLowerCase());
    if (duplicate) {
      return sendJson(res, 409, { success: false, error: 'This UPI reference has already been submitted.' });
    }

    const id = newId('pay');
    const fileName = `${id}.${image.ext}`;
    const filePath = path.join(UPLOAD_DIR, fileName);
    fs.writeFileSync(filePath, image.buffer);

    const payment = {
      id,
      user_id: user.id,
      amount,
      upi_ref: upiRef,
      file: fileName,
      mime: `image/${image.ext === 'jpg' ? 'jpeg' : image.ext}`,
      status: 'pending',
      submitted_at: nowIso(),
      reviewed_at: null,
      reviewed_by: null,
      rejection_reason: null,
      subscription_id: null
    };
    store.payments.push(payment);
    audit(user.id, 'payment_submitted', id, { amount, upi_ref: upiRef });
    saveStore();

    return sendJson(res, 201, {
      success: true,
      message: 'Payment proof submitted. Admin will review it shortly.',
      payment: { id: payment.id, status: payment.status, submitted_at: payment.submitted_at }
    });
  }

  if (p === '/api/payments/mine' && method === 'GET') {
    const user = requireMember(req, res);
    if (!user) return;
    const list = store.payments
      .filter((x) => x.user_id === user.id)
      .sort((a, b) => String(b.submitted_at).localeCompare(String(a.submitted_at)))
      .map((x) => ({
        id: x.id,
        amount: x.amount,
        upi_ref: x.upi_ref,
        status: x.status,
        submitted_at: x.submitted_at,
        reviewed_at: x.reviewed_at,
        rejection_reason: x.rejection_reason
      }));
    return sendJson(res, 200, { success: true, data: list, price: PRICE });
  }

  if (p === '/api/admin/overview' && method === 'GET') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    return sendJson(res, 200, {
      success: true,
      users: store.users.length,
      members: store.users.filter((u) => u.role === 'member').length,
      pending_payments: store.payments.filter((x) => x.status === 'pending').length,
      active_subscriptions: store.subscriptions.filter((s) => s.status === 'active').length,
      total_reveals: store.reveals.length
    });
  }

  if (p === '/api/admin/payments' && method === 'GET') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const status = String(url.searchParams.get('status') || '').trim().toLowerCase();
    const list = store.payments
      .filter((x) => !status || x.status === status)
      .sort((a, b) => String(b.submitted_at).localeCompare(String(a.submitted_at)))
      .map((x) => {
        const user = store.users.find((u) => u.id === x.user_id);
        return {
          id: x.id,
          user_id: x.user_id,
          user_email: user ? user.email : x.user_id,
          user_name: user ? user.full_name : '',
          amount: x.amount,
          upi_ref: x.upi_ref,
          status: x.status,
          submitted_at: x.submitted_at,
          reviewed_at: x.reviewed_at,
          rejection_reason: x.rejection_reason,
          proof_url: `/api/admin/payments/${encodeURIComponent(x.id)}/proof`
        };
      });
    return sendJson(res, 200, { success: true, data: list });
  }

  const proofMatch = /^\/api\/admin\/payments\/([^/]+)\/proof$/.exec(p);
  if (proofMatch && method === 'GET') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const payment = store.payments.find((x) => x.id === decodeURIComponent(proofMatch[1]));
    if (!payment) return sendJson(res, 404, { success: false, error: 'Proof not found.' });
    const filePath = path.join(UPLOAD_DIR, path.basename(payment.file));
    if (!filePath.startsWith(UPLOAD_DIR) || !fs.existsSync(filePath)) {
      return sendJson(res, 404, { success: false, error: 'Proof file missing.' });
    }
    res.writeHead(200, {
      'Content-Type': payment.mime || 'image/png',
      'Cache-Control': 'no-store',
      'Content-Length': fs.statSync(filePath).size
    });
    return fs.createReadStream(filePath).pipe(res);
  }

  const approveMatch = /^\/api\/admin\/payments\/([^/]+)\/approve$/.exec(p);
  if (approveMatch && method === 'POST') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const payment = store.payments.find((x) => x.id === decodeURIComponent(approveMatch[1]));
    if (!payment) return sendJson(res, 404, { success: false, error: 'Payment proof not found.' });
    if (payment.status !== 'pending') {
      return sendJson(res, 409, { success: false, error: `Proof is already ${payment.status}.` });
    }

    const now = Date.now();
    const current = store.subscriptions
      .filter((s) => s.user_id === payment.user_id && s.status === 'active')
      .sort((a, b) => String(b.starts_at).localeCompare(String(a.starts_at)))[0];

    let startsAt = nowIso();
    let endsAt = plusDays(SUBSCRIPTION_DAYS, now);
    if (current && Date.parse(current.ends_at) > now) {
      startsAt = current.starts_at;
      endsAt = plusDays(SUBSCRIPTION_DAYS, Date.parse(current.ends_at));
      current.status = 'superseded';
    }

    const subscription = {
      id: newId('sub'),
      user_id: payment.user_id,
      starts_at: startsAt,
      ends_at: endsAt,
      reveal_limit: REVEAL_LIMIT,
      status: 'active',
      proof_id: payment.id,
      approved_by: admin.id,
      approved_at: nowIso(),
      created_at: nowIso()
    };
    store.subscriptions.push(subscription);
    payment.status = 'approved';
    payment.reviewed_at = nowIso();
    payment.reviewed_by = admin.id;
    payment.subscription_id = subscription.id;
    audit(admin.id, 'payment_approved', payment.id, {
      user_id: payment.user_id,
      ends_at: endsAt
    });
    saveStore();

    return sendJson(res, 200, {
      success: true,
      message: 'Payment approved. Subscription is active for 90 days.',
      subscription: {
        id: subscription.id,
        starts_at: subscription.starts_at,
        ends_at: subscription.ends_at
      }
    });
  }

  const rejectMatch = /^\/api\/admin\/payments\/([^/]+)\/reject$/.exec(p);
  if (rejectMatch && method === 'POST') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const body = await readBody(req);
    const payment = store.payments.find((x) => x.id === decodeURIComponent(rejectMatch[1]));
    if (!payment) return sendJson(res, 404, { success: false, error: 'Payment proof not found.' });
    if (payment.status !== 'pending') {
      return sendJson(res, 409, { success: false, error: `Proof is already ${payment.status}.` });
    }
    payment.status = 'rejected';
    payment.reviewed_at = nowIso();
    payment.reviewed_by = admin.id;
    payment.rejection_reason = String(body.reason || 'Proof could not be verified.').trim();
    audit(admin.id, 'payment_rejected', payment.id, { reason: payment.rejection_reason });
    saveStore();
    return sendJson(res, 200, { success: true, message: 'Payment proof rejected.' });
  }

  if (p === '/api/admin/users' && method === 'GET') {
    const admin = requireAdmin(req, res);
    if (!admin) return;
    const list = store.users.map((u) => {
      const profile = profileFor(u.id);
      return {
        id: u.id,
        email: u.email,
        role: u.role,
        full_name: u.full_name,
        profile_completed: Boolean(u.profile_completed),
        contact_verified: Boolean(profile && profile.contact_verified),
        entitlement: entitlementFor(u.id)
      };
    });
    return sendJson(res, 200, { success: true, data: list });
  }

  const photoMatch = /^\/api\/photos\/([^/]+)$/.exec(p);
  if (photoMatch && method === 'GET') {
    const user = requireMember(req, res);
    if (!user) return;
    const file = path.basename(decodeURIComponent(photoMatch[1]));
    const filePath = path.join(PHOTO_DIR, file);
    if (!filePath.startsWith(PHOTO_DIR) || !fs.existsSync(filePath)) {
      return sendJson(res, 404, { success: false, error: 'Photo not found.' });
    }
    const ext = path.extname(file).toLowerCase();
    const mime = ext === '.png' ? 'image/png'
      : ext === '.webp' ? 'image/webp'
      : 'image/jpeg';
    res.writeHead(200, {
      'Content-Type': mime,
      'Cache-Control': 'private, no-store',
      'Content-Length': fs.statSync(filePath).size
    });
    return fs.createReadStream(filePath).pipe(res);
  }

  return sendJson(res, 404, { success: false, error: 'API endpoint not found.' });
}

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

function sendStaticFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': CONTENT_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': 'no-cache'
  });
  fs.createReadStream(filePath).pipe(res);
}

function servePage(req, res, p) {
  const protectedPages = new Set([
    '/',
    '/dashboard.html',
    '/search.html',
    '/profile.html',
    '/payment.html',
    '/recent.html'
  ]);

  if (protectedPages.has(p)) {
    if (!sessionUser(req)) return redirect(res, '/login.html');
    const file = p === '/' ? 'dashboard.html' : p.slice(1);
    return sendStaticFile(res, path.join(PUBLIC_DIR, file));
  }

  if (p === '/admin.html') {
    const user = sessionUser(req);
    if (!user) return redirect(res, '/login.html');
    if (user.role !== 'admin') return sendText(res, 403, 'Administrator access required.', 'text/html; charset=utf-8');
    return sendStaticFile(res, path.join(PUBLIC_DIR, 'admin.html'));
  }

  const safePath = path.normalize(p).replace(/^(\.\.(\/|\\|$))+/, '');
  const filePath = path.join(PUBLIC_DIR, safePath === '/' ? 'login.html' : safePath);
  if (filePath.startsWith(PUBLIC_DIR) && fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    return sendStaticFile(res, filePath);
  }

  return sendText(res, 404, 'Not found', 'text/plain; charset=utf-8');
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const p = url.pathname;
    if (p.startsWith('/api/')) return await handleApi(req, res, url, p);
    return servePage(req, res, p);
  } catch (err) {
    console.error('Request failed:', err);
    if (!res.headersSent) {
      sendJson(res, 500, { success: false, error: err.message || 'Internal server error.' });
    } else {
      res.end();
    }
  }
});

server.listen(PORT, HOST, () => {
  const adminEmail = ADMIN_EMAIL || (IS_PRODUCTION ? 'admin@local' : 'admin@local.test');
  console.log(`\nMatrimony running at http://localhost:${PORT}`);
  console.log(`Mode:  ${IS_PRODUCTION ? 'live' : 'local demo'}`);
  console.log(`Admin: ${adminEmail}${generatedAdminPassword ? ` / ${generatedAdminPassword}` : ''}`);
  if (generatedAdminPassword) {
    console.log('       Generated password shown once — save it somewhere safe.');
  }
  if (!IS_PRODUCTION) console.log('Member: demo@example.com / Demo@123');
  console.log(`Price: ₹${PRICE} · ${SUBSCRIPTION_DAYS} days · ${REVEAL_LIMIT} profile reveals\n`);
});

function shutdown() {
  server.close(() => {
    saveStore();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 3000).unref();
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
