import net from 'node:net';

// PAPERY_TRUST_PROXY: off; "true" (headers from any peer count: only the proxy may reach the port); or the
// proxy's addresses, e.g. "192.168.1.2" or "10.0.0.0/8, fd00::/8" (headers count only from those).
function proxies(raw = '') {
  raw = raw.trim();
  if (!raw || /^(0|false|no|off)$/i.test(raw)) return false;
  if (/^(1|true|yes|on)$/i.test(raw)) return true;
  const list = new net.BlockList();
  for (const part of raw.split(/[\s,]+/).filter(Boolean)) {
    const [addr, bits, more] = part.split('/'), type = net.isIPv6(addr) ? 'ipv6' : net.isIPv4(addr) ? 'ipv4' : null;
    const max = type === 'ipv6' ? 128 : 32;
    if (!type || more !== undefined || (bits !== undefined && !(/^\d+$/.test(bits) && +bits <= max))) {
      throw new Error(`PAPERY_TRUST_PROXY must be true, false or proxy addresses like 192.168.1.2 or 10.0.0.0/8, got "${raw}"`);
    }
    if (bits === undefined) list.addAddress(addr, type); else list.addSubnet(addr, +bits, type);
  }
  return list;
}

// Settings come from environment variables (set in docker-compose.yml). Bad values stop the start with a clear message.
export function readConfig(env = process.env) {
  const num = (key, def, min, max) => {
    if (env[key] === undefined || env[key] === '') return def;
    const n = Number(env[key]);
    if (!Number.isFinite(n) || n < min || n > max) throw new Error(`${key} must be a number from ${min} to ${max}, got "${env[key]}"`);
    return n;
  };

  // "/" or "" → served at the root; "/papery/" → "/papery". Only plain path segments are allowed.
  const raw = (env.PAPERY_BASE_PATH || '/').trim();
  const base = ('/' + raw.replace(/^\/+|\/+$/g, '')).replace(/^\/$/, '');
  if (base && !/^(\/[A-Za-z0-9._~-]+)+$/.test(base)) throw new Error(`PAPERY_BASE_PATH must look like /papery, got "${raw}"`);

  return {
    port: num('PORT', 8080, 1, 65535),
    data: env.PAPERY_DATA || '/data',
    base,
    trustProxy: proxies(env.PAPERY_TRUST_PROXY),
    maxUploadMB: num('PAPERY_MAX_UPLOAD_MB', 100, 1, 4096),
    quotaMB: num('PAPERY_QUOTA_MB', 10240, 0, 1 << 30), // per account; 0 = no limit
    sessionDays: num('PAPERY_SESSION_DAYS', 30, 1, 3650),
    pdfDelay: num('PAPERY_PDF_DELAY', 30, 0, 86400), // seconds after the last change before a notebook's PDF is rebuilt; 0 = no PDF folder
  };
}
