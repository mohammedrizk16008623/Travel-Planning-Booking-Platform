/**
 * A logged-in user of the running backend, talking to the same HTTP API the
 * frontend uses (cookies included). Every seeded booking, payment, itinerary
 * and post goes through here, so it obeys the backend's own rules.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');

class ApiError extends Error {
  constructor(method, url, status, body) {
    const detail = body && typeof body === 'object' ? JSON.stringify(body.message ?? body) : String(body);
    super(`${method} ${url} -> ${status}: ${detail}`);
    this.status = status;
    this.body = body;
  }
}

class Session {
  constructor(apiUrl, label) {
    this.apiUrl = apiUrl;
    this.label = label;
    this.cookies = new Map();
  }

  static async login(apiUrl, email, password) {
    const session = new Session(apiUrl, email);
    session.user = await session.post('/api/auth/login', { email, password });
    return session;
  }

  cookieHeader() {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  remember(response) {
    for (const raw of response.headers.getSetCookie?.() ?? []) {
      const [pair] = raw.split(';');
      const eq = pair.indexOf('=');
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      if (!value || /expires=Thu, 01 Jan 1970/i.test(raw)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
  }

  async request(method, url, { json, form, expect } = {}) {
    const headers = { cookie: this.cookieHeader() };
    let body;
    if (json !== undefined) {
      headers['content-type'] = 'application/json';
      body = JSON.stringify(json);
    } else if (form) {
      body = form;
    }
    const response = await fetch(this.apiUrl + url, { method, headers, body, redirect: 'manual' });
    this.remember(response);
    const text = await response.text();
    let parsed = text;
    try { parsed = text ? JSON.parse(text) : null; } catch { /* plain text */ }
    const ok = expect ? [].concat(expect).includes(response.status) : response.ok;
    if (!ok) throw new ApiError(method, url, response.status, parsed);
    return parsed;
  }

  get(url, opts) { return this.request('GET', url, opts); }
  post(url, json, opts = {}) { return this.request('POST', url, { ...opts, json }); }
  patch(url, json, opts = {}) { return this.request('PATCH', url, { ...opts, json }); }
  put(url, json, opts = {}) { return this.request('PUT', url, { ...opts, json }); }
  del(url, opts) { return this.request('DELETE', url, opts); }

  /** Multipart upload of one file from disk under `field`. */
  upload(url, field, filePath, method = 'POST') {
    const form = new FormData();
    const type = filePath.endsWith('.png') ? 'image/png' : filePath.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg';
    form.append(field, new Blob([fs.readFileSync(filePath)], { type }), path.basename(filePath));
    return this.request(method, url, { form });
  }
}

module.exports = { Session, ApiError };
