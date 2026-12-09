// Static hosts that refuse raw binary types (.bin, .hmesh) can ship each one as "<name>.png": the bytes packed losslessly
// into an opaque RGB PNG (first 4 bytes = length, little endian). This shim makes fetch() fall back to that copy, so the
// runtime keeps calling fetch('x.bin') unchanged. Pack with tools/bin_to_png.py.
(() => {
  if (window.__binpng) return; window.__binpng = true;
  const BIN = /\.(bin|hmesh|qrig|smesh|hcloud|hskin)(\?|$)/i;
  const raw = window.fetch.bind(window);
  async function unpack(res) {
    const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    const cv = new OffscreenCanvas(bmp.width, bmp.height); const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.drawImage(bmp, 0, 0); const px = cx.getImageData(0, 0, bmp.width, bmp.height).data;
    const rgb = new Uint8Array((px.length / 4) * 3);
    for (let i = 0, j = 0; i < px.length; i += 4, j += 3) { rgb[j] = px[i]; rgb[j + 1] = px[i + 1]; rgb[j + 2] = px[i + 2]; }
    const n = rgb[0] | (rgb[1] << 8) | (rgb[2] << 16) | (rgb[3] << 24);
    return new Response(rgb.slice(4, 4 + n).buffer, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } });
  }
  window.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input?.url;
    const res = await raw(input, init);
    if (res.ok || !url || !BIN.test(url)) return res;
    // 1) base64 text copy (byte-exact everywhere)  2) legacy PNG-packed copy
    try { const rt = await raw(url.replace(/(\.(bin|hmesh|qrig|smesh|hcloud|hskin))(\?|$)/i, '$1.b64.txt$3'), init); if (rt.ok) { const bin = atob((await rt.text()).trim()); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Response(u.buffer, { status: 200, headers: { 'Content-Type': 'application/octet-stream' } }); } } catch {}
    const alt = url.replace(/(\.(bin|hmesh|qrig|smesh|hcloud|hskin))(\?|$)/i, '$1.png$3');
    const r2 = await raw(alt, init);
    return r2.ok ? unpack(r2) : res;
  };
})();
