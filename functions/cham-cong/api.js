// CHAM CONG BANG KHUON MAT + DANG KY LICH QUAY TEAM QUAY (29/11/2026, chu du an: «code 1 bang cham cong ... nhan vien phai tu chup
// bang 3 may cua nha, de nhan dien cham cong tu dong» + «ko can dang nhap mail cung cham cong duoc, chi can chup anh len dung khuon mat
// la tu cham cong» + «lam 1 bang de dang ky lich quay nua»).
// Chay tren Cloudflare Pages Functions, SAU Cloudflare Access (may cham cong dang nhap so 1 lan). Van tu xac thuc lai JWT cua Access.
// Nhan dien: trinh duyet tinh "van tay mat" 128 so (face-api), MAY CHU so voi van tay mau cua tung nhan vien (quan tri chup mau) => biet ai.
// Chi nhan cham cong tu MAY DA DUYET (ma may luu trong trinh duyet; quan tri duyet trong trang). Anh cham cong luu R2 lam bang chung.
// Luu o R2 qua binding CHEN (cung bucket chen text/anh):
//   cc/du_lieu.json         {nv:[{id,ten,ns,mat:[[128]],an}], may:{<ma>:{ten,t,duyet,by}}, cham:{<ngay>:{<nv>:[{t,may,k,d}]}},
//                            sua:{<ngay>:{<nv>:so cong}}, lich:{<ngay>:{<nv>:{v,by,t}}}}
//   cc/anh/<ngay>/<nv>_<t>.jpg     anh cham cong        cc/mau/<nv>_<t>.jpg   anh mau khuon mat
// Bucket co luat tu xoa sau 30 ngay => du_lieu.json duoc GHI LAI (lam moi) moi lan doc neu da cu hon 5 ngay.
const TEAM = 'raspy-band-ce97';
const ADMIN_MD = 'lambuibg@gmail.com';
const K_DL = 'cc/du_lieu.json';
const NGUONG = 0.5;                 // khoang cach van tay mat: < 0.5 moi nhan la cung nguoi (face-api thuong dung 0.6 — de chat hon)
const CACH_BIET = 0.04;             // nguoi gan nhat phai cach nguoi thu hai it nhat chung nay, tranh nham 2 nguoi giong nhau
const TOI_DA_MAU = 6, TOI_DA_NV = 40, TOI_DA_MAY = 6, TOI_DA_CHAM_NGAY = 8, TOI_DA_BYTE = 3 * 1024 * 1024;
const RE_NGAY = /^\d{4}-\d{2}-\d{2}$/, RE_THANG = /^\d{4}-\d{2}$/, RE_MAY = /^9\d{18}$/, RE_NV = /^n[a-z0-9]{4,12}$/;

const json = (o, st = 200) => new Response(JSON.stringify(o), { status: st, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const b64u = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
let _certs = null, _certsLuc = 0;

async function xacThuc(request) {
  const jwt = request.headers.get('Cf-Access-Jwt-Assertion') || '';
  const p = jwt.split('.');
  if (p.length !== 3) return null;
  try {
    const head = JSON.parse(new TextDecoder().decode(b64u(p[0])));
    if (!_certs || Date.now() - _certsLuc > 3600e3) {
      _certs = await (await fetch('https://' + TEAM + '.cloudflareaccess.com/cdn-cgi/access/certs')).json(); _certsLuc = Date.now();
    }
    const jwk = (_certs.keys || []).find((k) => k.kid === head.kid);
    if (!jwk || head.alg !== 'RS256') return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64u(p[2]), new TextEncoder().encode(p[0] + '.' + p[1]));
    if (!ok) return null;
    const d = JSON.parse(new TextDecoder().decode(b64u(p[1])));
    if (!d.exp || d.exp * 1000 < Date.now() || d.iss !== 'https://' + TEAM + '.cloudflareaccess.com') return null;
    return String(d.email || '').toLowerCase() || null;
  } catch (e) { return null; }
}

// ngay / gio theo gio Viet Nam (UTC+7)
const vn = (t) => new Date(t + 7 * 3600e3).toISOString();
const ngayVN = (t) => vn(t).slice(0, 10);

const rong = () => ({ nv: [], may: {}, cham: {}, sua: {}, lich: {} });
async function doc(env) {
  const o = await env.CHEN.get(K_DL);
  if (!o) return { d: rong(), etag: null, cu: false };
  let d; try { d = await o.json(); } catch (e) { d = rong(); }
  for (const k of ['may', 'cham', 'sua', 'lich']) if (!d[k] || typeof d[k] !== 'object') d[k] = {};
  if (!Array.isArray(d.nv)) d.nv = [];
  return { d, etag: o.etag, cu: Date.now() - o.uploaded.getTime() > 5 * 86400e3 };
}
async function ghi(env, d, etag) {
  const opt = { httpMetadata: { contentType: 'application/json' } };
  if (etag) opt.onlyIf = { etagMatches: etag };
  return await env.CHEN.put(K_DL, JSON.stringify(d), opt);      // null = co nguoi ghi truoc (etag doi)
}
// doc - sua - ghi, thu lai neu 2 may cung ghi mot luc
async function sua(env, fn) {
  for (let i = 0; i < 6; i++) {
    const { d, etag } = await doc(env);
    const kq = await fn(d);
    if (kq && kq.loi) return kq;
    if (await ghi(env, d, etag)) return kq || { ok: true };
    await new Promise((r) => setTimeout(r, 120 + Math.random() * 300));
  }
  return { loi: 'Đang có nhiều máy ghi cùng lúc, thử lại' };
}

const kc = (a, b) => { let s = 0; for (let i = 0; i < 128; i++) { const x = a[i] - b[i]; s += x * x; } return Math.sqrt(s); };
const vanTay = (v) => Array.isArray(v) && v.length === 128 && v.every((x) => typeof x === 'number' && isFinite(x) && Math.abs(x) < 2);
const tron = (v) => v.map((x) => Math.round(x * 1e5) / 1e5);
function nhanDien(d, v) {
  const ds = d.nv.filter((n) => !n.an && n.mat && n.mat.length).map((n) => ({ n, k: Math.min(...n.mat.map((m) => kc(m, v))) })).sort((a, b) => a.k - b.k);
  if (!ds.length) return { loi: 'Chưa có nhân viên nào có ảnh mẫu khuôn mặt — quản lý vào mục «Nhân viên & khuôn mặt» chụp mẫu trước' };
  const [a, b] = ds;
  if (a.k >= NGUONG) return { loi: 'Không nhận ra khuôn mặt (giống nhất: ' + a.n.ten + ', độ lệch ' + a.k.toFixed(2) + '). Đứng gần, đủ sáng, nhìn thẳng rồi chụp lại.', k: a.k };
  if (b && b.k - a.k < CACH_BIET) return { loi: 'Chưa chắc là ' + a.n.ten + ' hay ' + b.n.ten + ' — chụp lại rõ mặt hơn.', k: a.k };
  return { nv: a.n, k: a.k };
}

const congNgay = (d, ngay, id) => {
  const s = (d.sua[ngay] || {})[id];
  if (s != null) return s;
  return ((d.cham[ngay] || {})[id] || []).length ? 1 : 0;
};

// du lieu tra ve trang: 1 thang, KHONG kem van tay mat
function bangThang(d, thang, admin) {
  const loc = (o) => Object.fromEntries(Object.entries(o).filter(([k]) => k.startsWith(thang)));
  const cham = {};
  for (const [ngay, m] of Object.entries(loc(d.cham))) {
    cham[ngay] = {};
    for (const [id, ds] of Object.entries(m)) cham[ngay][id] = ds.map((x) => ({ t: x.t, may: (d.may[x.may] || {}).ten || x.may.slice(-4), k: x.k, d: x.d }));
  }
  return {
    nv: d.nv.map((n) => ({ id: n.id, ten: n.ten, ns: n.ns || '', an: !!n.an, so_mau: (n.mat || []).length, anh_mau: n.anh_mau || '' })),
    may: admin ? Object.entries(d.may).map(([ma, m]) => ({ ma, ten: m.ten, duyet: !!m.duyet, t: m.t })) : undefined,
    cham, sua: loc(d.sua), lich: loc(d.lich),
  };
}

export async function onRequest({ request, env }) {
  const email = await xacThuc(request);
  if (!email) return json({ loi: 'Chưa đăng nhập sổ' }, 401);
  if (!env.CHEN) return json({ loi: 'Chưa gắn kho R2 (binding CHEN) cho Pages' }, 503);
  const admins = (env.ADMIN_EMAILS || ADMIN_MD).toLowerCase().split(',').map((x) => x.trim()).filter(Boolean);
  const qlGoc = admins.includes(email);                                              // quan ly goc (khong bo duoc)
  let admin = qlGoc;
  if (!admin) { const { d } = await doc(env); admin = Array.isArray(d.ql) && d.ql.includes(email); }   // 29/11: mail quan ly them (dien thoai dang nhap mail khac)
  const u = new URL(request.url), q = u.searchParams;
  try {
    if (request.method === 'GET') {
      const k = q.get('anh');
      if (k) {
        if (!/^cc\/(anh\/\d{4}-\d{2}-\d{2}|mau)\/n[a-z0-9]{4,12}_\d{13}\.jpg$/.test(k)) return json({ loi: 'Khoá ảnh sai' }, 400);
        const o = await env.CHEN.get(k);
        if (!o) return json({ loi: 'Ảnh không còn (kho tự xoá ảnh sau 30 ngày)' }, 404);
        return new Response(o.body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400' } });
      }
      const { d, etag, cu } = await doc(env);
      if (cu && etag) await ghi(env, d, etag);                                       // lam moi truoc khi kho tu xoa 30 ngay
      const thang = RE_THANG.test(q.get('thang') || '') ? q.get('thang') : ngayVN(Date.now()).slice(0, 7);
      const ma = q.get('may') || '';
      const m = d.may[ma];
      return json({ email, admin, goc: qlGoc, ql: qlGoc ? (d.ql || []) : undefined, hom_nay: ngayVN(Date.now()), thang, may_nay: RE_MAY.test(ma) ? { ma, co: !!m, duyet: !!(m && m.duyet), ten: m ? m.ten : '' } : null, ...bangThang(d, thang, admin) });
    }

    const goc = request.headers.get('Origin');
    if (!goc || new URL(goc).host !== u.host) return json({ loi: 'Sai nguồn gốc yêu cầu' }, 403);
    if (request.method !== 'POST') return json({ loi: 'Phương thức không hỗ trợ' }, 405);
    const kieu = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();

    // ---- CHAM CONG: body = anh jpg, van tay mat o header X-Mat (JSON 128 so), ma may o ?may= ----
    if (kieu === 'image/jpeg') {
      const ma = q.get('may') || '', lam = q.get('lam') || 'cham';
      let v; try { v = JSON.parse(request.headers.get('X-Mat') || ''); } catch (e) { v = null; }
      if (!vanTay(v)) return json({ loi: 'Không đọc được khuôn mặt trong ảnh' }, 400);
      const buf = await request.arrayBuffer();
      if (!buf.byteLength || buf.byteLength > TOI_DA_BYTE) return json({ loi: 'Ảnh rỗng hoặc quá lớn' }, 413);
      const t = Date.now();

      if (lam === 'mau') {                                                       // chup / tai anh mau cho 1 nhan vien — 29/11 dai ca: MAIL NAO XEM DUOC SO CUNG TAI ANH MAU DUOC
        const id = q.get('nv') || '';
        const kq = await sua(env, (d) => {
          const n = d.nv.find((x) => x.id === id);
          if (!n) return { loi: 'Không thấy nhân viên' };
          n.mat = (n.mat || []).concat([tron(v)]).slice(-TOI_DA_MAU);
          n.anh_mau = 'cc/mau/' + id + '_' + t + '.jpg';
          return { ok: true, so_mau: n.mat.length, ten: n.ten };
        });
        if (kq.ok) await env.CHEN.put('cc/mau/' + id + '_' + t + '.jpg', buf, { httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { by: email } });
        return json(kq, kq.loi ? 400 : 200);
      }

      if (!RE_MAY.test(ma)) return json({ loi: 'Thiếu mã máy' }, 400);
      const ngay = ngayVN(t);
      let ten = '', k = '';
      const kq = await sua(env, (d) => {
        const m = d.may[ma];
        if (!m || !m.duyet) return { loi: 'Máy này CHƯA được duyệt làm máy chấm công. Chỉ chấm được trên máy của nhà.' };
        const nd = nhanDien(d, v);
        if (nd.loi) return nd;
        const ds = ((d.cham[ngay] = d.cham[ngay] || {})[nd.nv.id] = d.cham[ngay][nd.nv.id] || []);
        if (ds.length >= TOI_DA_CHAM_NGAY) return { loi: nd.nv.ten + ' đã chấm ' + ds.length + ' lần hôm nay rồi' };
        k = 'cc/anh/' + ngay + '/' + nd.nv.id + '_' + t + '.jpg';
        ds.push({ t, may: ma, k, d: Math.round(nd.k * 1000) / 1000 });
        ten = nd.nv.ten;
        return { ok: true, ten, gio: vn(t).slice(11, 16), lan: ds.length, do_lech: Math.round(nd.k * 100) / 100 };
      });
      if (kq.ok) await env.CHEN.put(k, buf, { httpMetadata: { contentType: 'image/jpeg' }, customMetadata: { by: email, may: ma } });
      return json(kq, kq.loi ? 400 : 200);
    }

    if (kieu !== 'application/json') return json({ loi: 'Dữ liệu không hợp lệ' }, 415);
    const b = await request.json();
    const lam = String(b.lam || '');

    if (lam === 'may_xin') {                                                     // may nha xin lam may cham cong (cho quan tri duyet)
      const ma = String(b.may || '');
      if (!RE_MAY.test(ma)) return json({ loi: 'Mã máy sai' }, 400);
      const kq = await sua(env, (d) => {
        if (d.may[ma]) return { ok: true, duyet: !!d.may[ma].duyet };
        if (Object.keys(d.may).length >= TOI_DA_MAY * 3) return { loi: 'Quá nhiều máy xin' };
        d.may[ma] = { ten: String(b.ten || '').slice(0, 30) || 'Máy ' + ma.slice(-4), t: Date.now(), duyet: admin && !!b.duyet_luon, by: email };
        return { ok: true, duyet: d.may[ma].duyet };
      });
      return json(kq, kq.loi ? 400 : 200);
    }

    if (lam === 'lich') {                                                        // dang ky lich quay: bam o ngay cua 1 nhan vien
      const ngay = String(b.ngay || ''), id = String(b.nv || '');
      if (!RE_NGAY.test(ngay) || !RE_NV.test(id)) return json({ loi: 'Thiếu ngày / nhân viên' }, 400);
      if (!admin && ngay < ngayVN(Date.now())) return json({ loi: 'Ngày đã qua — chỉ quản lý sửa được' }, 403);
      const kq = await sua(env, (d) => {
        if (!d.nv.find((x) => x.id === id && !x.an)) return { loi: 'Không thấy nhân viên' };
        const m = (d.lich[ngay] = d.lich[ngay] || {});
        if (b.v) m[id] = { v: 1, by: email, t: Date.now() }; else delete m[id];
        if (!Object.keys(m).length) delete d.lich[ngay];
        return { ok: true };
      });
      return json(kq, kq.loi ? 400 : 200);
    }

    if (!admin) return json({ loi: 'Chỉ quản lý mới làm được việc này' }, 403);

    if (lam === 'ql_sua') {                                                         // chi quan ly goc them / bo mail quan ly
      if (!qlGoc) return json({ loi: 'Chỉ quản lý gốc mới thêm / bỏ mail quản lý' }, 403);
      const m = String(b.email || '').trim().toLowerCase();
      if (!/^[^\s@]{1,64}@[^\s@]{1,100}\.[a-z]{2,}$/.test(m)) return json({ loi: 'Mail không đúng' }, 400);
      const kq = await sua(env, (d) => {
        const ds = new Set(Array.isArray(d.ql) ? d.ql : []);
        if (b.bo) ds.delete(m); else { if (ds.size >= 10) return { loi: 'Tối đa 10 mail quản lý' }; ds.add(m); }
        d.ql = [...ds];
        return { ok: true };
      });
      return json(kq, kq.loi ? 400 : 200);
    }

    if (lam === 'nv_them') {
      const ten = String(b.ten || '').trim().slice(0, 40), ns = String(b.ns || '').trim().slice(0, 10);
      if (!ten) return json({ loi: 'Thiếu tên' }, 400);
      const kq = await sua(env, (d) => {
        if (d.nv.length >= TOI_DA_NV) return { loi: 'Quá nhiều nhân viên' };
        const id = 'n' + Array.from(crypto.getRandomValues(new Uint8Array(4)), (x) => x.toString(36).padStart(2, '0')).join('').slice(0, 8);
        d.nv.push({ id, ten, ns, mat: [], an: false });
        return { ok: true, id };
      });
      return json(kq, kq.loi ? 400 : 200);
    }
    if (lam === 'nv_sua') {
      const id = String(b.nv || '');
      const kq = await sua(env, (d) => {
        const n = d.nv.find((x) => x.id === id);
        if (!n) return { loi: 'Không thấy nhân viên' };
        if (b.ten != null) n.ten = String(b.ten).trim().slice(0, 40) || n.ten;
        if (b.ns != null) n.ns = String(b.ns).trim().slice(0, 10);
        if (b.an != null) n.an = !!b.an;                                         // an = nghi viec (giu lich su cu)
        if (b.xoa_mau) { n.mat = []; n.anh_mau = ''; }
        if (b.len != null) {                                                     // doi thu tu
          const i = d.nv.indexOf(n), j = i + (b.len ? -1 : 1);
          if (j >= 0 && j < d.nv.length) { d.nv[i] = d.nv[j]; d.nv[j] = n; }
        }
        return { ok: true };
      });
      return json(kq, kq.loi ? 400 : 200);
    }
    if (lam === 'may_duyet') {
      const ma = String(b.may || '');
      const kq = await sua(env, (d) => {
        if (!d.may[ma]) return { loi: 'Không thấy máy' };
        if (b.bo) { delete d.may[ma]; return { ok: true }; }
        if (b.ten) d.may[ma].ten = String(b.ten).slice(0, 30);
        if (b.duyet != null) {
          if (b.duyet && !d.may[ma].duyet && Object.values(d.may).filter((m) => m.duyet).length >= TOI_DA_MAY) return { loi: 'Đã đủ ' + TOI_DA_MAY + ' máy chấm công' };
          d.may[ma].duyet = !!b.duyet;
        }
        return { ok: true };
      });
      return json(kq, kq.loi ? 400 : 200);
    }
    if (lam === 'sua_cong') {                                                    // quan tri sua tay so cong 1 o (null = tu dong theo anh)
      const ngay = String(b.ngay || ''), id = String(b.nv || '');
      if (!RE_NGAY.test(ngay) || !RE_NV.test(id)) return json({ loi: 'Thiếu ngày / nhân viên' }, 400);
      const v = b.v == null ? null : +b.v;
      if (v != null && ![0, 0.5, 1].includes(v)) return json({ loi: 'Công chỉ 0, ½ hoặc 1' }, 400);
      const kq = await sua(env, (d) => {
        const m = (d.sua[ngay] = d.sua[ngay] || {});
        if (v == null) delete m[id]; else m[id] = v;
        if (!Object.keys(m).length) delete d.sua[ngay];
        return { ok: true, cong: congNgay(d, ngay, id) };
      });
      return json(kq, kq.loi ? 400 : 200);
    }
    return json({ loi: 'Việc không rõ' }, 400);
  } catch (e) { return json({ loi: String((e && e.message) || e) }, 500); }
}
