// Talks to the Papery server. URLs are relative, so the app works under any PAPERY_BASE_PATH.
export async function api(path, { method = 'GET', body } = {}) {
  const res = await fetch(`api/${path}`, {
    method,
    credentials: 'same-origin',
    // The server refuses writes without this header (CSRF guard).
    headers: { 'X-Papery': '1', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status, data });
  return data;
}

// Uploads a file as an asset of a document; the server answers with its content-addressed name.
export async function upload(docId, blob) {
  const res = await fetch(`api/docs/${encodeURIComponent(docId)}/assets`, {
    method: 'POST', credentials: 'same-origin', headers: { 'X-Papery': '1', 'Content-Type': blob.type }, body: blob,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || `HTTP ${res.status}`), { status: res.status });
  return data.name;
}
