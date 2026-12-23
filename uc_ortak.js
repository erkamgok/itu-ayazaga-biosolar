// Ortak 3B yardımcıları (index.html bina 3B'si ve kampus3b.html birleşik kampüs 3B'si kullanır).
// Global betik: three.js yüklendikten SONRA çağrılan fonksiyonlar THREE kullanır.
const THREE_URL = "https://cdn.jsdelivr.net/npm/three@0.147.0/build/three.min.js";
const ORBIT_URL = "https://cdn.jsdelivr.net/npm/three@0.147.0/examples/js/controls/OrbitControls.js";
const GUNLER_3B = [["21 Mart", "2026-03-21", "#16a34a"], ["21 Haziran", "2026-06-21", "#e11d48"], ["21 Eylül", "2026-09-21", "#d97706"], ["21 Aralık", "2026-12-21", "#2563eb"]];
const betik = u => new Promise((ok, red) => {
  const v = document.querySelector(`script[src="${u}"]`);
  if (v) return v.dataset.ok ? ok() : (v.addEventListener("load", ok), v.addEventListener("error", red));
  const s = document.createElement("script"); s.src = u; s.onload = () => { s.dataset.ok = 1; ok(); };
  s.onerror = () => { s.remove(); red(new Error("yüklenemedi: " + u)); }; document.head.appendChild(s);
});
function gunesKonumu(tMs, enlem, boylam) {      // gunes.py ile aynı NOAA formülü; tMs: UTC milisaniye
  const r = Math.PI / 180, n = (tMs - Date.UTC(2000, 0, 1, 12)) / 864e5;
  const L = (280.460 + 0.9856474 * n) % 360 * r, g = (357.528 + 0.9856003 * n) % 360 * r;
  const lam = L + 1.915 * r * Math.sin(g) + 0.020 * r * Math.sin(2 * g), eps = (23.439 - 4e-7 * n) * r;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)), dec = Math.asin(Math.sin(eps) * Math.sin(lam));
  const gmst = (18.697374558 + 24.06570982441908 * n) % 24, ha = (gmst + boylam / 15) * 15 * r - ra, lat = enlem * r;
  const el = Math.asin(Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(ha));
  const az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(lat) - Math.sin(lat) * Math.cos(ha));
  return [el / r, ((az / r) % 360 + 360) % 360];
}
const gunesYonu = (el, az) => { const r = Math.PI / 180;
  return new THREE.Vector3(Math.sin(az * r) * Math.cos(el * r), Math.sin(el * r), -Math.cos(az * r) * Math.cos(el * r)); };
function etiketSprite(metin, renk, boy) {
  const c = document.createElement("canvas"), x = c.getContext("2d"); x.font = "bold 44px system-ui";
  c.width = Math.ceil(x.measureText(metin).width) + 40; c.height = 72;
  x.font = "bold 44px system-ui"; x.textAlign = "center"; x.textBaseline = "middle";
  x.lineWidth = 9; x.strokeStyle = "rgba(255,255,255,.92)"; x.strokeText(metin, c.width / 2, 38); x.fillStyle = renk; x.fillText(metin, c.width / 2, 38);
  const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({map: t, depthTest: false, transparent: true}));
  s.scale.set(boy * c.width / c.height, boy, 1); s.renderOrder = 20; return s;
}
// Izgaradan dikey duvarlı blok: her hücre düz bir üst yüz, komşusu daha alçaksa (ya da yoksa) aradaki dik duvar.
// Dış cephe, ızgara yerine doğrudan çatı sınırı poligonundan yükseltilir (döndürülmüş binada testere dişi olmasın).
function cepheGeo(halkalar, icAt, zeminAt, P, parca = 1.0) {
  const wp = [], wn = [];
  halkalar.forEach(h => { for (let k = 0; k < h.length - 1; k++) {
    let [Ax, Ay] = h[k], [Bx, By] = h[k + 1];
    const L = Math.hypot(Bx - Ax, By - Ay); if (L < 0.05) continue;
    let tx = (Bx - Ax) / L, ty = (By - Ay) / L, nX = ty, nY = -tx;               // sağ normal
    const mx = (Ax + Bx) / 2, my = (Ay + By) / 2;
    if (!isNaN(icAt(mx + nX * 0.4, my + nY * 0.4))) { nX = -nX; nY = -nY; }    // normal dışa baksın
    if ((Bx - Ax) * -nY + (By - Ay) * nX < 0) { [Ax, Ay, Bx, By] = [Bx, By, Ax, Ay]; tx = -tx; ty = -ty; }   // dışarıdan bakınca A solda
    const n = Math.max(1, Math.ceil(L / parca));
    for (let s = 0; s < n; s++) {
      const a = [Ax + tx * L * s / n, Ay + ty * L * s / n], b = [Ax + tx * L * (s + 1) / n, Ay + ty * L * (s + 1) / n];
      const cx_ = (a[0] + b[0]) / 2, cy_ = (a[1] + b[1]) / 2;
      let ust = icAt(cx_ - nX * 0.35, cy_ - nY * 0.35); if (isNaN(ust)) ust = icAt(cx_ - nX * 0.8, cy_ - nY * 0.8);
      if (isNaN(ust)) continue;
      const alt = zeminAt(cx_ + nX * 0.6, cy_ + nY * 0.6); if (alt >= ust) continue;
      [[a, alt], [b, alt], [b, ust], [a, alt], [b, ust], [a, ust]].forEach(([p, z]) => { wp.push(...P(p[0], p[1], z)); wn.push(nX, 0, -nY); });
    }
  } });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(wp, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(wn, 3));
  return g;
}
// Ağaç tacı DSM'den: üst yüz DSM yüksekliği (köşe = komşu taç hücrelerinin ortalaması, yumuşak), alt yüz ağacın
// taban yüksekliği (taç altından ışık geçer), kenarda yan yüz. Doku: ortofoto.
// pencere = [i0, i1, j0, j1]: yalnız bu satır/sütun aralığı üretilir (parçalı çizim); komşuluk tüm ızgaradan okunur, parça sınırında yapay duvar oluşmaz.
function tacGeo(ust, alt, nx, ny, res, gx0, gy1, uv, P, pencere) {
  const [i0, i1, j0, j1] = pencere ? [pencere[0], Math.min(ny, pencere[1]), pencere[2], Math.min(nx, pencere[3])] : [0, ny, 0, nx];
  // indeksli: üst yüz köşeleri komşu hücrelerle paylaşılır (köşe başına ışık hesabı 4-6 kat azalır)
  const pos = [], uvs = [], idx = [], kmap = new Map(), kxy = [];
  const v = (a, i, j) => (i < 0 || j < 0 || i >= ny || j >= nx) ? NaN : a[i * nx + j];
  const kose = (i, j) => { let s = 0, n = 0;
    for (const [a, b] of [[i - 1, j - 1], [i - 1, j], [i, j - 1], [i, j]]) { const h = v(ust, a, b); if (!isNaN(h)) { s += h; n++; } }
    return s / n; };
  const vtx = (X, Y, h) => { pos.push(...P(X, Y, h)); uvs.push(...uv(X, Y)); kxy.push(X, Y); return pos.length / 3 - 1; };
  const kv = (i, j) => { const k = i * (nx + 1) + j; let r = kmap.get(k); if (r === undefined) { r = vtx(gx0 + j * res, gy1 - i * res, kose(i, j)); kmap.set(k, r); } return r; };
  for (let i = i0; i < i1; i++) for (let j = j0; j < j1; j++) {
    if (isNaN(v(ust, i, j))) continue;
    const b = v(alt, i, j), KB = kv(i, j), KD = kv(i, j + 1), GB = kv(i + 1, j), GD = kv(i + 1, j + 1);
    idx.push(GB, GD, KD, GB, KD, KB);                                                    // üst
    // alt yüz çizilmez: kamera ufkun altına inemez, malzeme çift yüzlü
    for (const [n, A, B] of [[v(ust, i, j + 1), GD, KD], [v(ust, i, j - 1), KB, GB], [v(ust, i - 1, j), KD, KB], [v(ust, i + 1, j), GB, GD]])
      if (isNaN(n)) { const a0 = vtx(kxy[A * 2], kxy[A * 2 + 1], b), b0 = vtx(kxy[B * 2], kxy[B * 2 + 1], b);   // yan: taban köşeleri ayrı
        idx.push(a0, b0, B, a0, B, A); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
  g.computeVertexNormals(); return g;
}
function blokGeo(grid, nx, ny, res, gx0, gy1, zeminAt, uv, P, disDuvar = true, pencere) {
  const [i0, i1, j0, j1] = pencere ? [pencere[0], Math.min(ny, pencere[1]), pencere[2], Math.min(nx, pencere[3])] : [0, ny, 0, nx];
  const tp = [], tu = [], wp = [], wn = [];
  const v = (i, j) => (i < 0 || j < 0 || i >= ny || j >= nx) ? NaN : grid[i * nx + j];
  const ust = (Xa, Xb, Ya, Yb, h) => [[Xa, Ya], [Xb, Ya], [Xb, Yb], [Xa, Ya], [Xb, Yb], [Xa, Yb]].forEach(([X, Y]) => { tp.push(...P(X, Y, h)); tu.push(...uv(X, Y)); });
  const duvar = (A, B, zb, h, d) => [[A, zb], [B, zb], [B, h], [A, zb], [B, h], [A, h]].forEach(([p, z]) => { wp.push(...P(p[0], p[1], z)); wn.push(d[0], 0, -d[1]); });
  for (let i = i0; i < i1; i++) {
    const Yb = gy1 - i * res, Ya = Yb - res;
    for (let j = j0; j < j1;) {           // üst yüz: aynı yükseklikteki ardışık hücreler tek dörtgen
      const h = v(i, j); if (isNaN(h)) { j++; continue; }
      let k = j + 1; while (k < j1 && v(i, k) === h) k++;
      ust(gx0 + j * res, gx0 + k * res, Ya, Yb, h); j = k;
    }
    for (let j = j0; j < j1; j++) {
      const h = v(i, j); if (isNaN(h)) continue;
      const Xa = gx0 + j * res, Xb = Xa + res;
      for (const [n, A, B, d] of [[v(i, j + 1), [Xb, Ya], [Xb, Yb], [1, 0]], [v(i, j - 1), [Xa, Yb], [Xa, Ya], [-1, 0]],
                                  [v(i - 1, j), [Xb, Yb], [Xa, Yb], [0, 1]], [v(i + 1, j), [Xa, Ya], [Xb, Ya], [0, -1]]]) {
        if (isNaN(n) && !disDuvar) continue;
        const zb = isNaN(n) ? zeminAt((A[0] + B[0]) / 2, (A[1] + B[1]) / 2) : n;
        if (zb < h - (isNaN(n) ? 0.01 : 0.5)) duvar(A, B, zb, h, d);   // çatı içinde <0,5 m DSM gürültü basamağına duvar örülmez
      }
    }
  }
  const ustG = new THREE.BufferGeometry(), duvG = new THREE.BufferGeometry();
  ustG.setAttribute("position", new THREE.Float32BufferAttribute(tp, 3)); ustG.setAttribute("uv", new THREE.Float32BufferAttribute(tu, 2));
  ustG.setAttribute("normal", new THREE.Float32BufferAttribute(new Float32Array(tp.length).map((_, k) => k % 3 === 1 ? 1 : 0), 3));
  duvG.setAttribute("position", new THREE.Float32BufferAttribute(wp, 3)); duvG.setAttribute("normal", new THREE.Float32BufferAttribute(wn, 3));
  return [ustG, duvG];
}
