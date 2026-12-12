// One way to ship binaries to static hosts that refuse or re-encode them: "<name>.b64.txt", base64 text made by
// tools/bin_to_b64.py. window.fetchB64(url) decodes one to bytes. The fetch() shim falls back to "<file>.b64.txt" when a
// raw binary (.bin, .hmesh, ...) is missing, so the runtime keeps calling fetch('x.bin') unchanged.
// Load it as a classic script before stream.js (stream_view.html and index.html both do).
(() => {
  if (window.fetchB64) return;
  const BIN = /\.(bin|hmesh|qrig|smesh|hcloud|hskin)(\?|$)/i;
  const raw = window.fetch.bind(window);
  window.fetchB64 = async (url, init) => {
    const r = await raw(url, init); if (!r.ok) throw new Error(url + ' ' + r.status);
    const s = atob((await r.text()).trim()); const u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  };
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input?.url;
    const res = await raw(input, init);
    if (res.ok || !url || !BIN.test(url)) return res;
    try {
      const u = await window.fetchB64(url.replace(BIN, (m, ext, tail) => `.${ext}.b64.txt${tail}`), init);
      return new Response(u.buffer, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } });
    } catch { return res; }
  };
})();
