/**
 * End-to-end local check. Run: node smoke-test.js
 * Starts the server on port 3100 with an isolated data directory.
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');

const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const TEMP = fs.mkdtempSync(path.join(os.tmpdir(), 'matrimony-smoke-'));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function request(route, { method = 'GET', body, cookie } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  const res = await fetch(`${BASE}${route}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
    redirect: 'manual'
  });
  const setCookie = res.headers.get('set-cookie');
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { json = text; }
  return {
    status: res.status,
    json,
    cookie: setCookie ? setCookie.split(';')[0] : cookie
  };
}

async function waitForHealth() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await request('/api/health');
      if (res.status === 200) return;
    } catch {}
    await wait(150);
  }
  throw new Error('Server did not become healthy.');
}

async function main() {
  const child = spawn(process.execPath, [path.join(__dirname, 'server.js')], {
    env: {
      ...process.env,
      NODE_ENV: 'local',
      PORT: String(PORT),
      MATRIMONY_DATA_DIR: path.join(TEMP, 'data'),
      MATRIMONY_UPLOAD_DIR: path.join(TEMP, 'uploads')
    },
    stdio: 'ignore'
  });

  try {
    await waitForHealth();

    const config = await request('/api/config');
    assert.equal(config.status, 200, 'public config available');
    assert.equal(config.json.demo, true, 'local mode exposes demo hint');
    assert.equal(config.json.price, 999, 'price comes from server config');
    assert.equal(config.json.max_photos, 3, 'photo limit comes from server config');

    const memberLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'demo@example.com', password: 'Demo@123' }
    });
    assert.equal(memberLogin.status, 200, 'member login');
    const memberCookie = memberLogin.cookie;

    const before = await request('/api/entitlement', { cookie: memberCookie });
    assert.equal(before.json.entitlement.active, false, 'demo starts with no plan');

    const blocked = await request('/api/members/mem_01/reveal', {
      method: 'POST',
      cookie: memberCookie
    });
    assert.equal(blocked.status, 403, 'reveal blocked without plan');
    assert.equal(blocked.json.code, 'NO_SUBSCRIPTION', 'correct block reason');

    const list = await request('/api/members?gender=Female', { cookie: memberCookie });
    assert.equal(list.status, 200, 'member list');
    assert.ok(list.json.data.length > 0, 'seeded members exist');
    assert.ok(!Object.keys(list.json.data[0]).some((k) => ['phone', 'email', 'guardian_contact'].includes(k)),
      'list response contains no contact fields');

    for (let i = 1; i <= 3; i++) {
      const uploaded = await request('/api/profile/photos', {
        method: 'POST',
        cookie: memberCookie,
        body: { imageData: PNG }
      });
      assert.equal(uploaded.status, 201, `photo ${i} uploaded`);
      assert.equal(uploaded.json.photos.length, i, `photo count is ${i}`);
    }

    const fourthPhoto = await request('/api/profile/photos', {
      method: 'POST',
      cookie: memberCookie,
      body: { imageData: PNG }
    });
    assert.equal(fourthPhoto.status, 409, 'fourth photo rejected');
    assert.equal(fourthPhoto.json.code, 'PHOTO_LIMIT', 'photo limit reason');

    const uploadedProfile = await request('/api/profile', { cookie: memberCookie });
    const firstPhoto = uploadedProfile.json.profile.photos[0];
    assert.ok(firstPhoto.url.startsWith('/api/photos/'), 'photo URL exposed on own profile');

    const privatePhoto = await request(firstPhoto.url, { cookie: memberCookie });
    assert.equal(privatePhoto.status, 200, 'signed-in member can view photo');
    const publicPhoto = await request(firstPhoto.url);
    assert.equal(publicPhoto.status, 401, 'photo requires sign-in');

    const otherLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'meera.jain@example.com', password: 'Member@123' }
    });
    assert.equal(otherLogin.status, 200, 'second member login');
    const membersWithPhotos = await request('/api/members', { cookie: otherLogin.cookie });
    const demoInList = membersWithPhotos.json.data.find((m) => m.id === 'usr_demo');
    assert.equal(demoInList.photos.length, 3, 'other members can see demo photos in search');

    const removedPhoto = await request(`/api/profile/photos/${firstPhoto.id}`, {
      method: 'DELETE',
      cookie: memberCookie
    });
    assert.equal(removedPhoto.status, 200, 'photo removed');
    assert.equal(removedPhoto.json.photos.length, 2, 'two photos remain');

    const submitted = await request('/api/payments/proof', {
      method: 'POST',
      cookie: memberCookie,
      body: { amount: 999, upi_ref: `SMOKE-${Date.now()}`, imageData: PNG }
    });
    assert.equal(submitted.status, 201, 'proof submitted');

    const adminLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@local.test', password: 'Admin@123' }
    });
    assert.equal(adminLogin.status, 200, 'admin login');
    const adminCookie = adminLogin.cookie;

    const pending = await request('/api/admin/payments?status=pending', { cookie: adminCookie });
    const proof = pending.json.data.find((p) => p.user_email === 'demo@example.com');
    assert.ok(proof, 'admin sees pending proof');

    const approved = await request(`/api/admin/payments/${proof.id}/approve`, {
      method: 'POST',
      cookie: adminCookie
    });
    assert.equal(approved.status, 200, 'proof approved');

    const after = await request('/api/entitlement', { cookie: memberCookie });
    assert.equal(after.json.entitlement.active, true, 'subscription active after approval');
    assert.equal(after.json.entitlement.remaining, 75, '75 reveals available');
    assert.equal(after.json.entitlement.days_remaining, 90, '90 days granted from approval');

    const profile = await request('/api/profile', {
      method: 'POST',
      cookie: memberCookie,
      body: {
        gender: 'Male',
        age: 30,
        location: 'Mumbai',
        about: 'Smoke test member profile with enough text.',
        phone: '+91 90000 00001',
        email: 'smoke@example.com',
        guardian_contact: 'Parent verified'
      }
    });
    assert.equal(profile.status, 200, 'profile saved');
    assert.equal(profile.json.profile.contact_verified, true, 'contact unlocked after payment');

    const revealed = await request('/api/members/mem_01/reveal', {
      method: 'POST',
      cookie: memberCookie
    });
    assert.equal(revealed.status, 200, 'contact revealed');
    assert.match(revealed.json.contact.phone, /\+91/, 'phone returned');
    assert.equal(revealed.json.entitlement.used, 1, 'one reveal used');

    const repeat = await request('/api/members/mem_01/reveal', {
      method: 'POST',
      cookie: memberCookie
    });
    assert.equal(repeat.json.entitlement.used, 1, 'repeat reveal does not consume quota');

    console.log('\n✅ Smoke test passed: auth, photos (max 3), paywall, admin approval, 90-day plan, contact unlock and 75-quota logic all work.\n');
  } finally {
    // Wait for the child to finish its graceful shutdown before removing its data.
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise((resolve) => child.once('exit', resolve));
      child.kill();
      await Promise.race([exited, wait(2000)]);
    }
    fs.rmSync(TEMP, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('\n❌ Smoke test failed:', err.message, '\n');
  process.exitCode = 1;
});
