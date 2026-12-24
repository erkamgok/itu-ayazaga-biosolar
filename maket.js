/* Bina maketi (ortofotosuz): bina paketi veri.json'daki nDSM (0,5 m) + çatı / düz yüzey / engel / bitki katmanlarından
   LOD2 benzeri temiz model kurar.
   - Her düz çatı yüzeyi (bağlı bileşen) kendi medyan yüksekliğinde DÜZ bir düzlem olur → "akmış doku" yok.
   - Dış cephe ızgaradan değil gerçek çatı poligonundan yükselir; kat yüksekliğine göre pencere dokusu taşır.
   - Komşu yapılar beyaz maket, ağaçlar yeşil kütle; paneller eğim/yön verisiyle çatı düzlemine oturur.
   Bağımlılık: three.js r147 + OrbitControls, ../site/uc_ortak.js (blokGeo, tacGeo, gunesYonu). */
async function maketKur(kap, v, ops = {}) {
  const W = v.harita.w, H = v.harita.h, nx = v.yuk.nx, ny = v.yuk.ny, cs = W / nx, csy = H / ny;
  const ham = atob(v.yuk.veri), nd = new Float32Array(nx * ny);
  for (let k = 0; k < nd.length; k++) nd[k] = ham.charCodeAt(k) * 0.2;

  // ---- SVG katmanlarını (evenodd) 0,5 m ızgaraya tara
  const tara = d => { const c = document.createElement("canvas"); c.width = nx; c.height = ny; const x = c.getContext("2d");
    x.scale(nx / W, ny / H); if (d) x.fill(new Path2D(d), "evenodd");
    const p = x.getImageData(0, 0, nx, ny).data, m = new Uint8Array(nx * ny); for (let k = 0; k < m.length; k++) m[k] = p[k * 4 + 3] > 127; return m; };
  const K = v.harita.katman, cati0 = tara(K.cati), eng = tara(K.engeller), bit0 = tara(K.bitki);
  // ortofoto yalnız sınıflandırma için (yeşillik/parlaklık); maket dokusunda kullanılmaz
  const rgb = await (async () => { try { const im = new Image(); im.src = ops.orto || `../site/bina/${v.env_id}/orto.jpg`; await im.decode();
    const c = document.createElement("canvas"); c.width = nx; c.height = ny; const x = c.getContext("2d"); x.drawImage(im, 0, 0, nx, ny); return x.getImageData(0, 0, nx, ny).data; } catch (e) { return null; } })();
  // OSM bina izi (denetim/osm_cakis.py ile pakete oturtuldu); yalnız kapsama ≥ 0,85 ve IoU ≥ 0,5 ise kullanılır
  const osmK = await (async () => { try { const t = (window.__osmIz ||= await fetch(ops.osm || "veri/osm_izleri.json").then(r => r.json()))[v.env_id];
    return t && t.kapsama >= 0.85 && t.iou >= 0.5 ? tara(t.yol) : null; } catch (e) { return null; } })();
  // seçili binanın kendi izi (bitişik binalardan ayırmak için): maskeye girecek kadar güvenilir olmasa da IoU ≥ 0,4 yeterli
  const ayir = (() => { const t = window.__osmIz?.[v.env_id]; return t && t.iou >= 0.4 && t.kapsama >= 0.5 ? tara(t.yol) : null; })();
  const {b: cati, dolgu, dolH, veg} = binaMaskesi(nd, cati0, bit0, rgb, nx, ny, 2.5, osmK);
  // dolgu ve 1 m çevresi yükseklik vermez (boşluğun kenarı DSM'de eğimli iner → alçak segment boşluğu çukur gibi doldurur)
  let dk = dolgu; for (let t = 0; t < 2; t++) { const o = Uint8Array.from(dk); for (let k = 0; k < o.length; k++) if (!dk[k]) { const i = (k / nx) | 0, j = k % nx;
    o[k] = (i > 0 && dk[k - nx]) || (i < ny - 1 && dk[k + nx]) || (j > 0 && dk[k - 1]) || (j < nx - 1 && dk[k + 1]) ? 1 : 0; } dk = o; }
  const bit = new Uint8Array(nx * ny); for (let k = 0; k < bit.length; k++) bit[k] = bit0[k] || dk[k];

  // bağlı bileşenler (4-komşu) → her bileşene tek yükseklik (yüzde q'lik değer)
  const bilesen = (m, q, enAz = 1) => { const etiket = new Int32Array(nx * ny).fill(-1), h = []; let n = 0;
    for (let s = 0; s < m.length; s++) { if (!m[s] || etiket[s] >= 0) continue;
      const yig = [s], uye = []; etiket[s] = n;
      while (yig.length) { const k = yig.pop(); uye.push(k); const i = (k / nx) | 0, j = k % nx;
        for (const [a, b] of [[i - 1, j], [i + 1, j], [i, j - 1], [i, j + 1]]) { if (a < 0 || b < 0 || a >= ny || b >= nx) continue;
          const t = a * nx + b; if (m[t] && etiket[t] < 0) { etiket[t] = n; yig.push(t); } } }
      const d = uye.map(k => nd[k]).sort((a, b) => a - b); h.push(uye.length >= enAz ? d[Math.min(d.length - 1, Math.floor(d.length * q))] : NaN); n++; }
    return [etiket, h]; };
  // ---- bina ızgarası v2 (denetim: 11_Web_Yayin/denetim/YOL_PLANI.md)
  // Eski yöntem engel bileşenine tek p80 veriyordu → kenar şeritleri komşu yüksek bloğun boyuna çıkıp kalınlıksız "kanat" oluyordu.
  // Yeni: güvenilir çekirdek (çatı, 1 hücre içeri, ağaç dışı) → 5×5 medyan → bölge büyütme (komşu farkı < 0,35 m) → segment medyanı;
  // kenar / ağaç / küçük segment hücreleri en yakın geçerli segmentin yüksekliğini alır.
  const N4 = k => { const i = (k / nx) | 0, j = k % nx, r = []; if (i > 0) r.push(k - nx); if (i < ny - 1) r.push(k + nx); if (j > 0) r.push(k - 1); if (j < nx - 1) r.push(k + 1); return r; };
  const cek = new Uint8Array(nx * ny);
  for (let k = 0; k < cek.length; k++) cek[k] = cati[k] && !bit[k] && N4(k).every(t => cati[t]);
  const m5 = new Float32Array(nx * ny).fill(NaN);
  for (let k = 0; k < m5.length; k++) { if (!cek[k]) continue; const i = (k / nx) | 0, j = k % nx, d = [];
    for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const ii = i + a, jj = j + b; if (ii >= 0 && jj >= 0 && ii < ny && jj < nx && cek[ii * nx + jj]) d.push(nd[ii * nx + jj]); }
    d.sort((x, y) => x - y); m5[k] = d[d.length >> 1]; }
  const seg = new Int32Array(nx * ny).fill(-1), sh = []; let ns = 0;
  for (let s = 0; s < seg.length; s++) { if (!cek[s] || seg[s] >= 0) continue;
    const yig = [s], uye = []; seg[s] = ns;
    while (yig.length) { const k = yig.pop(); uye.push(k); for (const t of N4(k)) if (cek[t] && seg[t] < 0 && Math.abs(m5[t] - m5[k]) < 0.35) { seg[t] = ns; yig.push(t); } }
    const d = uye.map(k => m5[k]).sort((a, b) => a - b); sh.push(uye.length >= 16 ? d[d.length >> 1] : NaN); ns++; }
  // kalınlık şartı: segmentin içine Ø2,5 m disk sığmalı (≥ 4 hücre) — ince şerit segment yükseklik veremez
  const disk = r => { const o = []; for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) if (a * a + b * b <= r * r) o.push([a, b]); return o; };
  const D2 = disk(2), D3 = disk(3), kalSay = new Int32Array(ns);
  for (let k = 0; k < seg.length; k++) { const s = seg[k]; if (s < 0) continue; const i = (k / nx) | 0, j = k % nx;
    if (D2.every(([a, b]) => { const ii = i + a, jj = j + b; return ii >= 0 && jj >= 0 && ii < ny && jj < nx && seg[ii * nx + jj] === s; })) kalSay[s]++; }
  for (let s = 0; s < ns; s++) if (kalSay[s] < 4) sh[s] = NaN;
  const Gb = new Float32Array(nx * ny).fill(NaN), kuyruk = [];
  for (let k = 0; k < Gb.length; k++) if (seg[k] >= 0 && sh[seg[k]] > 1.5) { Gb[k] = Math.round(sh[seg[k]] / 0.1) * 0.1; kuyruk.push(k); }
  for (let q = 0; q < kuyruk.length; q++) { const k = kuyruk[q]; for (const t of N4(k)) if (cati[t] && isNaN(Gb[t])) { Gb[t] = Gb[k]; kuyruk.push(t); } }
  // teknik hacimler: engel bileşeni, segmentinden 0,8–4 m yüksek, açma (3×3) sonrası ≥ 6 hücre → kutu; ince şerit asla yükselmez
  const [ee, he] = bilesen(eng, 0.5, 6);
  const kalin = k => { const i = (k / nx) | 0, j = k % nx; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= ny || jj >= nx || !eng[ii * nx + jj]) return false; } return true; };
  const govde = new Uint8Array(nx * ny); for (let k = 0; k < govde.length; k++) if (eng[k] && kalin(k)) { const i = (k / nx) | 0, j = k % nx;
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) govde[(i + a) * nx + j + b] = 1; }
  for (let k = 0; k < Gb.length; k++) { if (!govde[k] || !cati[k] || isNaN(Gb[k])) continue; const fark = he[ee[k]] - Gb[k];
    if (fark > 0.8 && fark < 4) Gb[k] = Math.round(he[ee[k]] / 0.1) * 0.1; }
  for (let k = 0; k < Gb.length; k++) if (cati[k] && isNaN(Gb[k])) Gb[k] = 3;
  for (let k = 0; k < Gb.length; k++) if (dolH[k] > 1.5) Gb[k] = Math.round(dolH[k] / 0.1) * 0.1;   // DSM boşluğu: çevreleyen çatının yüksekliği
  // ince sırt temizliği: Ø3,5 m diske sığmayan ve çevresinden > 1 m yüksek her şey gri açma değerine iner (dışarısı yok sayılır)
  const acma = (src, f, bas) => { const o = new Float32Array(nx * ny).fill(bas);
    for (let k = 0; k < o.length; k++) { if (!cati[k]) continue; const i = (k / nx) | 0, j = k % nx; let m = bas;
      for (const [a, b] of D3) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= ny || jj >= nx) continue; const t = ii * nx + jj; if (cati[t]) m = f(m, src[t]); }
      o[k] = m; } return o; };
  const dil = acma(acma(Gb, Math.min, Infinity), Math.max, -Infinity);
  for (let k = 0; k < Gb.length; k++) if (cati[k] && Gb[k] - dil[k] > 1) Gb[k] = dil[k];
  // çevre: çatı dışı, bitki dışı, ≥2,5 m → beyaz maket bloğu (bileşen medyanı, küçük gürültü atılır)
  const cev = new Uint8Array(nx * ny); for (let k = 0; k < cev.length; k++) cev[k] = !cati[k] && !veg[k] && nd[k] >= 2.5;
  const [ec, hc] = bilesen(cev, 0.5, 80), Gc = new Float32Array(nx * ny).fill(NaN);
  for (let k = 0; k < Gc.length; k++) if (cev[k] && hc[ec[k]] > 0) Gc[k] = Math.round(hc[ec[k]] / 0.5) * 0.5;
  // ağaç tacı: bitki hücrelerinde nDSM 2 kez 5×5 kutu bulanıklaştırılır (diken diken gürültü yerine yumuşak taç)
  let ag0 = new Float32Array(nx * ny).fill(NaN); for (let k = 0; k < ag0.length; k++) if (veg[k] && !cati[k] && nd[k] > 2) ag0[k] = nd[k];
  for (let tur = 0; tur < 2; tur++) { const o = new Float32Array(nx * ny).fill(NaN);
    for (let i = 0; i < ny; i++) for (let j = 0; j < nx; j++) { if (isNaN(ag0[i * nx + j])) continue; let t = 0, n = 0;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) { const ii = i + a, jj = j + b; if (ii < 0 || jj < 0 || ii >= ny || jj >= nx) continue; const q = ag0[ii * nx + jj]; if (!isNaN(q)) { t += q; n++; } }
      o[i * nx + j] = n >= 6 ? t / n : NaN; } ag0 = o; }
  const TU = ag0, TA = new Float32Array(nx * ny); for (let k = 0; k < TU.length; k++) TA[k] = TU[k] * 0.4;

  // ---- three.js sahne
  const P = (X, Y, h) => [X, h, -Y], x0 = -W / 2, y1 = H / 2, sifir = () => 0, uvYok = () => [0, 0];
  const R = new THREE.WebGLRenderer({antialias: true, alpha: true, powerPreference: "high-performance"});
  R.setPixelRatio(Math.min(devicePixelRatio, 1.5)); R.outputEncoding = THREE.sRGBEncoding;
  R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.shadowMap.autoUpdate = false;
  kap.appendChild(R.domElement);
  const S = new THREE.Scene(), C = new THREE.PerspectiveCamera(32, 1, 1, 3000), D = Math.hypot(W, H);
  C.position.set(D * 0.55, D * 0.62, D * 0.85);
  const ekle = (g, m, golge = true) => { const o = new THREE.Mesh(g, m); o.castShadow = golge; o.receiveShadow = true; S.add(o); return o; };

  // pencere dokusu: 3,2 m aks × 3,6 m kat; beton + cam bant
  const pd = (() => { const c = document.createElement("canvas"); c.width = 128; c.height = 144; const x = c.getContext("2d");
    x.fillStyle = "#f1eee8"; x.fillRect(0, 0, 128, 144);
    x.fillStyle = "#6f8496"; x.fillRect(14, 26, 100, 70);            // cam
    x.fillStyle = "#8fa3b4"; x.fillRect(14, 26, 100, 14);            // camın üst yansıması
    x.fillStyle = "#d9d4cb"; x.fillRect(10, 96, 108, 5);             // denizlik
    x.fillStyle = "#e4e0d9"; x.fillRect(0, 140, 128, 4);             // döşeme çizgisi
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.encoding = THREE.sRGBEncoding; t.anisotropy = 4; return t; })();
  const M = {cati: new THREE.MeshLambertMaterial({color: 0xe6e2da}), ic: new THREE.MeshLambertMaterial({color: 0xdcd7cd}),
    cephe: new THREE.MeshLambertMaterial({map: pd}), cev: new THREE.MeshLambertMaterial({color: 0xf1efea}),
    komsu: new THREE.MeshLambertMaterial({color: 0xb9b4ab}), komsuIc: new THREE.MeshLambertMaterial({color: 0xaaa59c}),
    komsuCephe: new THREE.MeshLambertMaterial({map: pd, color: 0xa8a49c}),
    agac: new THREE.MeshLambertMaterial({color: 0x8fb97a}), zemin: new THREE.MeshLambertMaterial({color: 0xd9d4c9}),
    taban: new THREE.MeshLambertMaterial({color: 0xd8d2c6})};

  // çatı + iç basamak duvarları (bina), çevre blokları, ağaçlar
  // bitişik binalar: çatı maskesi seçili binanın izinin dışına taşıyorsa o kısım gri tonda (sınır okunur)
  const icte = k => !ayir || ayir[k];
  const Gi = Gb.map((h, k) => icte(k) ? h : NaN), Go = Gb.map((h, k) => icte(k) ? NaN : h);
  // iki ızgaranın birleştiği yerde basamak duvarı: kenarın iki yanındaki (birleşik) çatı yüksekliğinin küçüğüne iner; çatı dışı kenarda duvar yok (cephe ayrı)
  const gAt = (X, Y) => { const j = Math.floor((X - x0) / cs), i = Math.floor((y1 - Y) / csy); return i >= 0 && j >= 0 && i < ny && j < nx ? Gb[i * nx + j] : NaN; };
  const sinirZ = (X, Y) => { let m = Infinity, nan = false; for (const [a, b] of [[0.1, 0], [-0.1, 0], [0, 0.1], [0, -0.1]]) { const g = gAt(X + a, Y + b); if (isNaN(g)) nan = true; else m = Math.min(m, g); } return nan ? Infinity : m; };
  const [bU, bD] = blokGeo(Gi, nx, ny, cs, x0, y1, sinirZ, uvYok, P, !!ayir); ekle(bU, M.cati); ekle(bD, M.ic);
  if (ayir) { const [oU, oD] = blokGeo(Go, nx, ny, cs, x0, y1, sinirZ, uvYok, P, true); ekle(oU, M.komsu); ekle(oD, M.komsuIc); }
  const [cU, cD] = blokGeo(Gc, nx, ny, cs, x0, y1, sifir, uvYok, P, true); ekle(cU, M.cev); ekle(cD, M.cev);
  const tg = tacGeo(TU, TA, nx, ny, cs, x0, y1, uvYok, P); ekle(tg, M.agac);

  // dış cephe: çatı poligonundan, 1 m parçalarla; üst = içerideki çatı yüksekliği. UV: u = cephe boyunca m / 3,2, v = h / 3,6
  // cephe halkaları: bina maskesinin hücre kenarı konturu → Douglas-Peucker (0,6 m) ile sadeleşir (avlu iç cepheleri dahil, avluya taşan poligon yok)
  const halkalar = maskeKontur(cati, nx, ny).map(h => sadelestir(h.map(([j, i]) => [x0 + j * cs, y1 - i * csy]), 0.6)).filter(h => h.length >= 4);
  const GbAt = (X, Y) => { const j = Math.floor((X - x0) / cs), i = Math.floor((y1 - Y) / csy); return i >= 0 && j >= 0 && i < ny && j < nx ? Gb[i * nx + j] : NaN; };
  const icAt = (X, Y) => { const j = Math.floor((X - x0) / cs), i = Math.floor((y1 - Y) / csy); return i >= 0 && j >= 0 && i < ny && j < nx && icte(i * nx + j); };
  { const wp = [], wu = [], kp = [], ku = [];
    halkalar.forEach(h => { let s0 = 0; if (h.length > 1 && (h[0][0] !== h[h.length - 1][0] || h[0][1] !== h[h.length - 1][1])) h.push(h[0]);
      for (let k = 0; k < h.length - 1; k++) { let [Ax, Ay] = h[k], [Bx, By] = h[k + 1]; const L = Math.hypot(Bx - Ax, By - Ay); if (L < 0.05) continue;
        const tx = (Bx - Ax) / L, ty = (By - Ay) / L; let nX = ty, nY = -tx;
        if (!isNaN(GbAt((Ax + Bx) / 2 + nX * 0.6, (Ay + By) / 2 + nY * 0.6))) { nX = -nX; nY = -nY; }
        const n = Math.max(1, Math.ceil(L / 1.0));
        for (let s = 0; s < n; s++) { const a = [Ax + tx * L * s / n, Ay + ty * L * s / n], b = [Ax + tx * L * (s + 1) / n, Ay + ty * L * (s + 1) / n];
          const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; let ust = GbAt(mx - nX * 0.4, my - nY * 0.4); if (isNaN(ust)) ust = GbAt(mx - nX * 0.9, my - nY * 0.9);
          const ua = (s0 + L * s / n) / 3.2, ub = (s0 + L * (s + 1) / n) / 3.2; if (isNaN(ust)) continue;
          const ic = icAt(mx - nX * 0.4, my - nY * 0.4) || icAt(mx - nX * 0.9, my - nY * 0.9), hp = ic ? wp : kp, hu = ic ? wu : ku;
          [[a, 0, ua], [b, 0, ub], [b, ust, ub], [a, 0, ua], [b, ust, ub], [a, ust, ua]].forEach(([p, z, u]) => { hp.push(...P(p[0], p[1], z)); hu.push(u, z / 3.6); }); }
        s0 += L; } });
    [[wp, wu, M.cephe], [kp, ku, M.komsuCephe]].forEach(([pp, uu, mt]) => { if (!pp.length) return;
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pp, 3)); g.setAttribute("uv", new THREE.Float32BufferAttribute(uu, 2));
      g.computeVertexNormals(); const o = ekle(g, mt); o.material.side = THREE.DoubleSide; }); }
  // seçili binanın sınırı: izin konturu, çatı yüksekliğinin hemen üstünde turuncu çizgi
  if (ayir) { const lp = [];
    maskeKontur(ayir, nx, ny).map(h => sadelestir(h.map(([j, i]) => [x0 + j * cs, y1 - i * csy]), 0.4)).filter(h => h.length >= 4).forEach(h => {
      for (let k = 0; k < h.length; k++) { const a = h[k], b = h[(k + 1) % h.length], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.5));
        for (let s = 0; s < n; s++) { const p = [a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n], q = [a[0] + (b[0] - a[0]) * (s + 1) / n, a[1] + (b[1] - a[1]) * (s + 1) / n];
          const yu = (X, Y) => { let m = NaN; for (const [dx, dy] of [[0, 0], [0.6, 0], [-0.6, 0], [0, 0.6], [0, -0.6]]) { const g = GbAt(X + dx, Y + dy); if (!isNaN(g)) m = isNaN(m) ? g : Math.max(m, g); } return isNaN(m) ? 0 : m; };
          lp.push(...P(p[0], p[1], yu(p[0], p[1]) + 0.35), ...P(q[0], q[1], yu(q[0], q[1]) + 0.35)); } } });
    const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
    S.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({color: 0xd9561a}))); }

  // zemin + maket kaidesi
  const zg = new THREE.PlaneGeometry(W, H); zg.rotateX(-Math.PI / 2); ekle(zg, M.zemin, false);
  const kd = new THREE.Mesh(new THREE.BoxGeometry(W + 4, 4, H + 4), M.taban); kd.position.y = -2.05; kd.receiveShadow = true; S.add(kd);

  // paneller: köşe XY veriden; yükseklik temizlenmiş çatıdan; eğim/yön veriden; 7 cm kalınlık + koyu çerçeve
  const PNL = v.pn || [], NP = PNL.length, renkler = (ops.renk || [[0, "#d9561a"], [1050, "#f2a11c"], [1125, "#62a8ff"], [1175, "#1f5be0"]]);
  const verimRenk = q => { let c = renkler[0][1]; renkler.forEach(([a, r]) => { if (q >= a) c = r; }); return new THREE.Color(c); };
  const pp = new Float32Array(NP * 20 * 3), pc = new Float32Array(NP * 20 * 3), ix = [], vk = PNL.map(q => verimRenk(q[8])), GRI = new THREE.Color("#4a505c"), KEN = new THREE.Color("#1d2431");
  PNL.forEach((q, i) => { let mx = 0, my = 0; for (let j = 0; j < 4; j++) { mx += q[2 * j] / 4; my += q[2 * j + 1] / 4; }
    const cz = GbAt(mx - W / 2, H / 2 - my), z0 = (isNaN(cz) ? 3 : cz) + (q[9] ? 0.15 : 0.32), be = Math.tan(q[10] * Math.PI / 180), ux = Math.sin(q[11] * Math.PI / 180), uy = Math.cos(q[11] * Math.PI / 180), T = [], B = [];
    for (let j = 0; j < 4; j++) { const X = q[2 * j], Y = q[2 * j + 1], zt = z0 - be * ((X - mx) * ux + (-(Y - my)) * uy); T.push([X - W / 2, zt, Y - H / 2]); B.push([X - W / 2, zt - 0.07, Y - H / 2]); }
    const V = [...T, T[0], T[1], B[1], B[0], T[1], T[2], B[2], B[1], T[2], T[3], B[3], B[2], T[3], T[0], B[0], B[3]], o = i * 20;
    V.forEach((p, j) => pp.set(p, (o + j) * 3)); ix.push(o, o + 1, o + 2, o, o + 2, o + 3);
    for (let f = 0; f < 4; f++) { const k = o + 4 + f * 4; ix.push(k, k + 1, k + 2, k, k + 2, k + 3); }
    for (let j = 4; j < 20; j++) pc.set([KEN.r, KEN.g, KEN.b], (o + j) * 3); });
  const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(pp, 3)); pg.setAttribute("color", new THREE.BufferAttribute(pc, 3)); pg.setIndex(ix); pg.computeVertexNormals();
  const panel = ekle(pg, new THREE.MeshStandardMaterial({vertexColors: true, roughness: 0.35, metalness: 0.3, side: THREE.DoubleSide}));
  const boya = golgede => { const g = new Set(golgede || []); for (let i = 0; i < NP; i++) { const c = g.has(i) ? GRI : vk[i]; for (let j = 0; j < 4; j++) pc.set([c.r, c.g, c.b], (i * 20 + j) * 3); } pg.attributes.color.needsUpdate = true; };
  boya();

  // ışık
  S.add(new THREE.HemisphereLight(0xe9f0ff, 0x9c9383, 0.42));
  const gun = new THREE.DirectionalLight(0xfff1dc, 0.95); gun.castShadow = true; gun.shadow.mapSize.set(2048, 2048);
  Object.assign(gun.shadow.camera, {left: -D * 0.6, right: D * 0.6, top: D * 0.6, bottom: -D * 0.6, near: 1, far: D * 4}); gun.shadow.bias = -0.0008; gun.shadow.normalBias = 0.45;
  S.add(gun, gun.target);

  // ---- akıcı kontrol: sönümlü döndürme/kaydırma, imlecin altına yumuşak yakınlaşma, isteğe bağlı yavaş tur
  const OC = new THREE.OrbitControls(C, R.domElement); OC.enableDamping = true; OC.dampingFactor = 0.075; OC.rotateSpeed = 0.55;
  OC.maxPolarAngle = 1.45; OC.minDistance = 20; OC.maxDistance = D * 2.2; OC.target.set(0, 6, 0); OC.autoRotate = !!ops.tur; OC.autoRotateSpeed = 1.2; OC.enableZoom = false;
  const ray = new THREE.Raycaster(), fare = new THREE.Vector2(), duzlem = new THREE.Plane(new THREE.Vector3(0, 1, 0), -4), nokta = new THREE.Vector3();
  let zoom = null, kir = performance.now() + 2500, olu = false, gizli = false;
  // mobil: maket kendiliğinden döner, parmak yalnız sayfayı kaydırır; dönerken her açıda kadraja sığar
  if (ops.sigdir) { OC.enabled = false; OC.maxDistance = D * 4; OC.target.y = -D * 0.08; R.domElement.style.pointerEvents = "none"; R.domElement.style.touchAction = "auto"; }
  R.domElement.addEventListener("wheel", e => { e.preventDefault(); const d = C.position.distanceTo(OC.target), cur = zoom ? zoom.d : d;
    const nd2 = Math.max(OC.minDistance, Math.min(OC.maxDistance, cur * Math.pow(1.0018, e.deltaY * (e.deltaMode === 1 ? 33 : 1))));
    const r = R.domElement.getBoundingClientRect(); fare.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(fare, C);
    zoom = {d: nd2, p: ray.ray.intersectPlane(duzlem, nokta) ? nokta.clone() : OC.target.clone()}; kir = performance.now() + 1200; }, {passive: false});
  ["pointerdown", "pointermove"].forEach(o => R.domElement.addEventListener(o, e => { if (o === "pointerdown" || e.buttons) { kir = performance.now() + 1200; OC.autoRotate = false; } }));
  OC.addEventListener("change", () => { kir = Math.max(kir, performance.now() + 300); });

  function boyut() { const w = kap.clientWidth, h = kap.clientHeight; if (!w || !h) return; R.setSize(w, h); C.aspect = w / h; C.updateProjectionMatrix();
    if (ops.sigdir) C.position.sub(OC.target).setLength(D * Math.max(1.25, 2.02 / C.aspect)).add(OC.target); kir = performance.now() + 300; }
  addEventListener("resize", boyut); boyut();
  let son = performance.now();
  (function dongu(t) { if (olu) return; requestAnimationFrame(dongu); if (gizli) { son = t; return; } const dt = Math.min(0.1, (t - son) / 1000); son = t;
    if (zoom) { const d = C.position.distanceTo(OC.target), d2 = d + (zoom.d - d) * (1 - Math.exp(-dt * 14)), s = d2 / d;
      OC.target.sub(zoom.p).multiplyScalar(s).add(zoom.p); C.position.sub(zoom.p).multiplyScalar(s).add(zoom.p); if (Math.abs(zoom.d - d2) < d2 * 0.002) zoom = null; }
    OC.update(); if (!OC.autoRotate && !zoom && t > kir) return; R.render(S, C); })(performance.now());

  const api = {
    gun(el, az, golgede) { const acik = el > 1; boya(acik ? golgede : Array.from({length: NP}, (_, i) => i));
      gun.position.copy(gunesYonu(Math.max(el, 2), az)).multiplyScalar(D * 1.6); gun.intensity = acik ? 0.95 : 0;
      R.shadowMap.needsUpdate = true; kir = performance.now() + 300; },
    panel(g) { panel.visible = g; kir = performance.now() + 300; }, tur(a) { OC.autoRotate = a; }, goster(a) { gizli = !a; kir = performance.now() + 300; }, boyut,
    sil() { olu = true; removeEventListener("resize", boyut); OC.dispose(); R.dispose(); R.forceContextLoss(); R.domElement.remove(); },
    istatistik: () => ({ucgen: R.info.render.triangles, cagri: R.info.render.calls}),
    // denetim: verilen açıdan (derece) anlık görüntü — kalite kontrol betikleri için
    cek(az = 210, yuk = 50, uz = D * 1.1) { const a = az * Math.PI / 180, e = yuk * Math.PI / 180; OC.target.set(0, 4, 0);
      C.position.set(Math.sin(a) * Math.cos(e) * uz, Math.sin(e) * uz + 4, Math.cos(a) * Math.cos(e) * uz); C.lookAt(OC.target); OC.update(); R.render(S, C); return R.domElement.toDataURL("image/jpeg", 0.88); }};
  api.gun(55, 160); return api;
}


/* ---- bina maskesi (Python eşi: 11_Web_Yayin/denetim/maket_qa.py → bina_maskesi; eşikler orada ölçümle gerekçelendirildi)
   'çatı sınırı (DSM)' avlu/meydan/bahçeyi kapsayabiliyor; bitki katmanı yeşil boyalı çatıları bitki sayıp bazı ağaçları kaçırıyor. */
function binaMaskesi(nd, cati0, bit, rgb, nx, ny, esik = 2.5, osm = null) {
  const N = nx * ny, cati = Uint8Array.from(cati0);
  const exg = new Float32Array(N), par = new Float32Array(N);
  for (let k = 0; k < N; k++) { if (!rgb) break; const r = rgb[k * 4], g = rgb[k * 4 + 1], b = rgb[k * 4 + 2], t = Math.max(r + g + b, 1); exg[k] = (2 * g - r - b) / t; par[k] = t / 3; }
  // pürüzlülük: |nDSM − 3×3 medyan| 7×7 ortalaması
  const sap = new Float32Array(N), w9 = new Float32Array(9);
  for (let i = 0; i < ny; i++) for (let j = 0; j < nx; j++) { let n = 0;
    for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) { const ii = Math.min(ny - 1, Math.max(0, i + a)), jj = Math.min(nx - 1, Math.max(0, j + c)); w9[n++] = nd[ii * nx + jj]; }
    w9.sort(); sap[i * nx + j] = Math.abs(nd[i * nx + j] - w9[4]); }
  const kutu = (src, r) => { const I = new Float64Array((nx + 1) * (ny + 1)), o = new Float32Array(N);
    for (let i = 0; i < ny; i++) for (let j = 0; j < nx; j++) I[(i + 1) * (nx + 1) + j + 1] = src[i * nx + j] + I[i * (nx + 1) + j + 1] + I[(i + 1) * (nx + 1) + j] - I[i * (nx + 1) + j];
    for (let i = 0; i < ny; i++) for (let j = 0; j < nx; j++) { const a = Math.max(0, i - r), b = Math.min(ny, i + r + 1), c = Math.max(0, j - r), d = Math.min(nx, j + r + 1);
      o[i * nx + j] = (I[b * (nx + 1) + d] - I[a * (nx + 1) + d] - I[b * (nx + 1) + c] + I[a * (nx + 1) + c]) / ((b - a) * (d - c)); } return o; };
  const R = kutu(sap, 3);
  const D2 = []; for (let a = -2; a <= 2; a++) for (let c = -2; c <= 2; c++) if (a * a + c * c <= 4) D2.push([a, c]);
  const morf = (m, asinma) => { const o = new Uint8Array(N); for (let i = 0; i < ny; i++) for (let j = 0; j < nx; j++) { let v = asinma ? 1 : 0;
      for (const [a, c] of D2) { const ii = i + a, jj = j + c, q = (ii < 0 || jj < 0 || ii >= ny || jj >= nx) ? 0 : m[ii * nx + jj]; if (asinma ? !q : q) { v = asinma ? 0 : 1; break; } }
      o[i * nx + j] = v; } return o; };
  const ac = m => morf(morf(m, true), false);
  const genis = (m, n) => { let o = m; for (let t = 0; t < n; t++) { const p = new Uint8Array(N); for (let k = 0; k < N; k++) { if (o[k]) { p[k] = 1; continue; } const i = (k / nx) | 0, j = k % nx;
      p[k] = (i > 0 && o[k - nx]) || (i < ny - 1 && o[k + nx]) || (j > 0 && o[k - 1]) || (j < nx - 1 && o[k + 1]) ? 1 : 0; } o = p; } return o; };
  const etiketle = m => { const e = new Int32Array(N).fill(-1), uyeler = []; for (let s = 0; s < N; s++) { if (!m[s] || e[s] >= 0) continue;
      const yig = [s], u = []; e[s] = uyeler.length; while (yig.length) { const k = yig.pop(); u.push(k); const i = (k / nx) | 0, j = k % nx;
        for (const t of [i > 0 ? k - nx : -1, i < ny - 1 ? k + nx : -1, j > 0 ? k - 1 : -1, j < nx - 1 ? k + 1 : -1]) if (t >= 0 && m[t] && e[t] < 0) { e[t] = e[s]; yig.push(t); } }
      uyeler.push(u); } return [e, uyeler]; };
  const med = a => { const s = Float32Array.from(a).sort(); return s.length ? s[s.length >> 1] : NaN; };
  const yuzde = (a, q) => { const s = Float32Array.from(a).sort(); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };
  // bileşenin n hücrelik (4-komşu) halkası — yalnız sınır kutusunda çalışır
  const halkaOf = (u, n, maske) => { let i0 = ny, i1 = 0, j0 = nx, j1 = 0; u.forEach(k => { const i = (k / nx) | 0, j = k % nx; if (i < i0) i0 = i; if (i > i1) i1 = i; if (j < j0) j0 = j; if (j > j1) j1 = j; });
    i0 = Math.max(0, i0 - n); i1 = Math.min(ny - 1, i1 + n); j0 = Math.max(0, j0 - n); j1 = Math.min(nx - 1, j1 + n); const w = j1 - j0 + 1, hh = i1 - i0 + 1;
    let o = new Uint8Array(w * hh); const ic = new Uint8Array(w * hh); u.forEach(k => { const q = (((k / nx) | 0) - i0) * w + (k % nx) - j0; o[q] = 1; ic[q] = 1; });
    for (let t = 0; t < n; t++) { const p = Uint8Array.from(o); for (let i = 0; i < hh; i++) for (let j = 0; j < w; j++) { const q = i * w + j; if (o[q]) continue;
      if ((i > 0 && o[q - w]) || (i < hh - 1 && o[q + w]) || (j > 0 && o[q - 1]) || (j < w - 1 && o[q + 1])) p[q] = 1; } o = p; }
    const h = []; for (let i = 0; i < hh; i++) for (let j = 0; j < w; j++) { const q = i * w + j, k = (i + i0) * nx + j + j0; if (o[q] && !ic[q] && (!maske || maske[k])) h.push(k); } return h; };
  // 0) çatı poligonunun düz, çevreyle aynı yükseklikteki kapalı iç delikleri geri katılır
  { const dis = new Uint8Array(N); for (let k = 0; k < N; k++) dis[k] = !cati[k]; const [e, U] = etiketle(dis);
    const kenar = new Set(); for (let j = 0; j < nx; j++) { kenar.add(e[j]); kenar.add(e[(ny - 1) * nx + j]); } for (let i = 0; i < ny; i++) { kenar.add(e[i * nx]); kenar.add(e[i * nx + nx - 1]); }
    U.forEach((u, id) => { if (kenar.has(id) || u.length > N / 4) return; const h = halkaOf(u, 2, cati); if (!h.length) return; const hm = med(u.map(k => nd[k]));
      if (med(u.map(k => R[k])) <= 0.08 && hm >= esik && Math.abs(hm - med(h.map(k => nd[k]))) < 1.5) u.forEach(k => cati[k] = 1); }); }
  // 1) bitki = (pürüzlü leke ∧ (bitki katmanı ∨ ExG > 0,05)) ∪ ExG > 0,14
  const kaba = new Uint8Array(N); for (let k = 0; k < N; k++) kaba[k] = R[k] > 0.09; const kabaA = ac(kaba);
  const veg = new Uint8Array(N); for (let k = 0; k < N; k++) veg[k] = (kabaA[k] && (bit[k] || exg[k] > 0.05)) || exg[k] > 0.14;
  // 2) bina = çatı ∩ nDSM ≥ 2,5 − bitki
  let b = new Uint8Array(N); for (let k = 0; k < N; k++) b[k] = cati[k] && nd[k] >= esik && !veg[k];
  // 3) çatı üstü bitki/donatı lekesi: 2 m halkasının > %60'ı bina ise bina
  { const m = new Uint8Array(N); for (let k = 0; k < N; k++) m[k] = cati[k] && veg[k] && nd[k] >= esik; const [, U] = etiketle(m);
    U.forEach(u => { if (u.length > 20000) return; const h = halkaOf(u, 4); if (h.length && h.filter(k => b[k]).length / h.length > 0.6) u.forEach(k => b[k] = 1); }); }
  // 4) çatı sınırına değmeyen kapalı boşluk: yeşilsiz, parlak, nDSM düzensiz (p90 ≥ 4 m) → DSM boşluğu (dolgu)
  const dolgu = new Uint8Array(N), dolH = new Float32Array(N).fill(NaN);
  // dolgu lekesinin yüksekliği: 2 m halkasındaki bina hücrelerinin üst yarısının medyanı (yanındaki alçak ek binadan değil, çevreleyen çatıdan)
  const dolYuk = u => { const hb = halkaOf(u, 4).filter(k => b[k]).map(k => nd[k]).sort((x, y) => x - y); return hb.length ? med(hb.slice(hb.length >> 1)) : NaN; };
  if (rgb) { const pm = med(Array.from({length: N}, (_, k) => k).filter(k => b[k]).map(k => par[k]));
    const disG = genis(Uint8Array.from(cati, c => !c), 1), m = new Uint8Array(N); for (let k = 0; k < N; k++) m[k] = cati[k] && !b[k]; const [, U] = etiketle(m);
    U.forEach(u => { if (u.some(k => disG[k])) return; if (u.filter(k => exg[k] > 0.08).length / u.length < 0.1 && med(u.map(k => par[k])) >= 0.7 * pm && yuzde(u.map(k => nd[k]), 0.9) >= 4) { const h = dolYuk(u); u.forEach(k => { b[k] = 1; dolgu[k] = 1; dolH[k] = h; }); } }); }
  // 4b) OSM izinin 1 m içindeki bina dışı leke: halkasının ≥ %90'ı bina, rengi halkadaki çatıdan < 25 farklı, doku düzgün (std < 20) → DSM boşluğu
  if (osm && rgb) { let ic = osm; for (let t = 0; t < 2; t++) { const d = genis(Uint8Array.from(ic, x => !x), 1); ic = Uint8Array.from(ic, (x, k) => x && !d[k]); }
    const m = new Uint8Array(N); for (let k = 0; k < N; k++) m[k] = ic[k] && !b[k]; const [, U] = etiketle(m);
    const renk = (u, c) => med(u.map(k => rgb[k * 4 + c]));
    U.forEach(u => { if (u.length < 20) return; const h = halkaOf(u, 4), hb = h.filter(k => b[k]); if (hb.length < 0.9 * h.length) return;
      const fark = Math.hypot(...[0, 1, 2].map(c => renk(u, c) - renk(hb, c)));
      const sd = [0, 1, 2].map(c => { const a = u.map(k => rgb[k * 4 + c]), o = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - o) ** 2, 0) / a.length); }).reduce((x, y) => x + y) / 3;
      if (fark < 25 && sd < 20) { const h = dolYuk(u); u.forEach(k => { b[k] = 1; dolgu[k] = 1; dolH[k] = h; }); } }); }
  // 5) Ø2,5 m açma, < 10 m² parça atılır
  b = ac(b); { const [, U] = etiketle(b); U.forEach(u => { if (u.length < 40) u.forEach(k => b[k] = 0); }); }
  for (let k = 0; k < N; k++) dolgu[k] = dolgu[k] && b[k];
  // kenar (DSM'de eğimli inen 1 m şerit) de aynı yüksekliği alır
  for (let t = 0; t < 2; t++) { const o = Float32Array.from(dolH); for (let k = 0; k < N; k++) { if (!b[k] || !isNaN(dolH[k])) continue; const i = (k / nx) | 0, j = k % nx;
    for (const q of [i > 0 ? k - nx : -1, i < ny - 1 ? k + nx : -1, j > 0 ? k - 1 : -1, j < nx - 1 ? k + 1 : -1]) if (q >= 0 && !isNaN(dolH[q])) { o[k] = dolH[q]; break; } } dolH.set(o); }
  for (let k = 0; k < N; k++) if (!b[k]) dolH[k] = NaN;
  return {b, dolgu, dolH, veg};
}

/* maskenin hücre kenarı konturu: halkalar [ [j,i], ... ] (ızgara köşe koordinatı) */
function maskeKontur(m, nx, ny) {
  // her köşeden çıkan kenarlar LİSTE olarak tutulur: köşeden değen iki hücrede aynı noktadan iki kenar çıkar, hiçbiri kaybolmaz
  const A = (i, j) => i >= 0 && j >= 0 && i < ny && j < nx && m[i * nx + j];
  const kenar = new Map(); let say = 0;
  const ekle = (a, b) => { const k = a[0] + "," + a[1]; (kenar.get(k) || kenar.set(k, []).get(k)).push(b); say++; };
  for (let i = 0; i < ny; i++) for (let j = 0; j < nx; j++) { if (!A(i, j)) continue;     // dolu hücre solda kalacak yönde
    if (!A(i - 1, j)) ekle([j + 1, i], [j, i]); if (!A(i + 1, j)) ekle([j, i + 1], [j + 1, i + 1]);
    if (!A(i, j - 1)) ekle([j, i], [j, i + 1]); if (!A(i, j + 1)) ekle([j + 1, i + 1], [j + 1, i]); }
  const al = key => { const l = kenar.get(key); if (!l) return null; const q = l.pop(); if (!l.length) kenar.delete(key); say--; return q; };
  const halkalar = [];
  while (say > 0) { const k0 = kenar.keys().next().value, bas = k0.split(",").map(Number), h = [bas]; let p = al(k0);
    while (p) { h.push(p); if (p[0] === bas[0] && p[1] === bas[1]) break; p = al(p[0] + "," + p[1]); }
    halkalar.push(h); }
  return halkalar;
}
/* kapalı halka Douglas-Peucker */
function sadelestir(h, tol) {
  if (h.length < 5) return h;
  const dp = (p, a, b, o) => { let dm = 0, im = -1; const [ax, ay] = p[a], [bx, by] = p[b], L = Math.hypot(bx - ax, by - ay) || 1e-9;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((bx - ax) * (ay - p[i][1]) - (ax - p[i][0]) * (by - ay)) / L; if (d > dm) { dm = d; im = i; } }
    if (dm > tol) { dp(p, a, im, o); dp(p, im, b, o); } else o.push(p[b]); };
  const k = h.length - 1, orta = k >> 1, o = [h[0]]; dp(h, 0, orta, o); dp(h, orta, k, o); return o;
}
