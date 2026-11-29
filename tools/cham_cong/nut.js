/* Nut "Cham cong · Lich quay" o goc trang so (29/11/2026) — moi nguoi deu thay (may cham cong cua nha mo tu day). */
(function () {
  function them() {
    if (document.getElementById('nutChamCong')) return;
    var a = document.createElement('a');
    a.id = 'nutChamCong'; a.href = '/cham-cong/'; a.textContent = '🕘 Chấm công · Lịch quay';
    a.style.cssText = 'position:fixed;right:16px;bottom:66px;z-index:9999;background:#1f5f45;color:#fff;padding:10px 16px;border-radius:999px;font:600 14px system-ui,sans-serif;text-decoration:none;box-shadow:0 4px 14px rgba(0,0,0,.25)';
    document.body.appendChild(a);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', them); else them();
})();
