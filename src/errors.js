/* ============================================================================
   全局错误捕获（自检探针要用）
   ============================================================================ */
window.__errors = [];
window.__logErr = function (m) { window.__errors.push(String(m)); };
window.onerror = function (m, s, l, c) { window.__logErr('onerror: ' + m + ' @' + l + ':' + c); };
window.addEventListener('unhandledrejection', function (e) { window.__logErr('reject: ' + e.reason); });
