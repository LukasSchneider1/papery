// Document model shared by server and browser.
// A document is a map of elements; each element is a bag of fields. Every change is an op that sets
// some fields of one element. Each field is last-writer-wins by a hybrid logical clock, so applying the
// same ops in any order on any device ends in the same state. Deleting is just `set: { del: true }`.

export const ID = /^[A-Za-z0-9_-]{1,64}$/;
// Clock: base-36 wall time (9 chars) . base-36 counter (4 chars) . client id. Fixed width, so a plain
// string compare orders clocks correctly, and the client id breaks ties between devices.
const CLOCK = /^[0-9a-z]{9}\.[0-9a-z]{4}\.[A-Za-z0-9_-]{1,64}$/;
const BAD_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function emptyState() {
  return { seq: 0, clients: {}, els: {} };
}

export function makeClock(client, now = Date.now) {
  let ms = 0, count = 0;
  const stamp = () => `${ms.toString(36).padStart(9, '0')}.${count.toString(36).padStart(4, '0')}.${client}`;
  return {
    next() {
      const t = now();
      if (t > ms) { ms = t; count = 0; } else count++;
      // The counter has 4 base-36 digits; past that, borrow the next millisecond so the stamp keeps its width.
      if (count >= 36 ** 4) { ms++; count = 0; }
      return stamp();
    },
    // After seeing a remote clock, our next stamp must sort after it, even if our wall clock is behind.
    observe(remote) {
      if (!CLOCK.test(remote)) return;
      const [rms, rcount] = remote.split('.');
      const r = parseInt(rms, 36), c = parseInt(rcount, 36);
      if (r > ms || (r === ms && c > count)) { ms = r; count = c; }
    },
  };
}

// Returns an error string, or null when the op is well formed. The server runs this on everything it receives.
export const FIELD_MAX = 4 << 20, FIELDS_MAX = 64; // per field (as JSON), and fields per element
// `sizes`: check each field's size (not needed when the whole batch is smaller than FIELD_MAX).
export function checkOp(op, sizes = true) {
  if (!op || typeof op !== 'object' || Array.isArray(op)) return 'op must be an object';
  if (typeof op.c !== 'string' || !ID.test(op.c) || BAD_KEYS.has(op.c)) return 'bad client id';
  if (!Number.isSafeInteger(op.n) || op.n < 1) return 'bad op number';
  if (typeof op.t !== 'string' || !CLOCK.test(op.t)) return 'bad clock';
  if (typeof op.el !== 'string' || !ID.test(op.el) || BAD_KEYS.has(op.el)) return 'bad element id';
  if (!op.set || typeof op.set !== 'object' || Array.isArray(op.set)) return 'set must be an object';
  const keys = Object.keys(op.set);
  if (!keys.length || keys.length > 64) return 'set needs 1-64 fields';
  for (const k of keys) if (BAD_KEYS.has(k) || !ID.test(k)) return `bad field name ${k.slice(0, 40)}`;
  // A field is sent, stored and serialized as one piece: big ones would stall the server for everyone.
  if (sizes) for (const k of keys) if ((JSON.stringify(op.set[k]) ?? '').length > FIELD_MAX) return `field ${k} is too big`;
  return null;
}

// Applies one op. Returns false when this client's op number was already seen (a retry), so callers
// can drop duplicates without storing them twice. This relies on each client's ops arriving in the order
// it made them, which the client's outgoing queue and the server's log both keep.
// Object.hasOwn everywhere: ids like "constructor" or "toString" are valid and must not hit Object.prototype.
export function applyOp(state, op) {
  const own = (o, k) => Object.hasOwn(o, k);
  if (own(state.clients, op.c) && op.n <= state.clients[op.c]) return false;
  state.clients[op.c] = op.n;
  const el = own(state.els, op.el) ? state.els[op.el] : (state.els[op.el] = { f: {}, t: {} });
  for (const [k, v] of Object.entries(op.set)) {
    if (!own(el.t, k) || op.t > el.t[k]) { el.f[k] = v; el.t[k] = op.t; }
  }
  return true;
}

// Folds state `from` into `into`, as if every op behind `from` had been applied to `into`. Works because each
// state holds a prefix of every client's ops and fields are last-writer-wins. Returns true when `into` changed.
export function mergeState(into, from) {
  const own = (o, k) => Object.hasOwn(o, k);
  let changed = false;
  for (const [c, n] of Object.entries(from.clients)) {
    if (!own(into.clients, c) || n > into.clients[c]) { into.clients[c] = n; changed = true; }
  }
  for (const [id, src] of Object.entries(from.els)) {
    const el = own(into.els, id) ? into.els[id] : (into.els[id] = { f: {}, t: {} });
    for (const [k, t] of Object.entries(src.t)) {
      if (!own(el.t, k) || t > el.t[k]) { el.f[k] = src.f[k]; el.t[k] = t; changed = true; }
    }
  }
  return changed;
}

// Plain view of the live elements: { id: fields }.
export function elements(state, { deleted = false } = {}) {
  const out = {};
  for (const [id, el] of Object.entries(state.els)) if (deleted || !el.f.del) out[id] = el.f;
  return out;
}

// Sortable position strings for ordering pages and other lists. between(a, b) returns a string that
// sorts strictly between a and b (either may be '' for "start"/"end"), so inserting never renumbers others.
const DIGITS = '0123456789abcdefghijklmnopqrstuvwxyz';
const POS = /^[0-9a-z]*[1-9a-z]$/; // keys this function makes never end in '0' (nothing would fit before 'x0')
export function between(a = '', b = '') {
  if ((a && !POS.test(a)) || (b && !POS.test(b))) throw new Error(`between: bad key ${a} / ${b}`);
  if (b && a >= b) throw new Error('between: a must sort before b');
  let out = '';
  for (let i = 0; ; i++) {
    const lo = i < a.length ? DIGITS.indexOf(a[i]) : 0;
    const hi = b && i < b.length ? DIGITS.indexOf(b[i]) : DIGITS.length;
    if (hi - lo > 1) return out + DIGITS[(lo + hi) >> 1];
    out += DIGITS[lo];
    // Once we've stepped below b's digit, everything after is free up to the top.
    if (hi > lo) b = '';
  }
}

export function newId(bytes = 12) {
  const a = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
