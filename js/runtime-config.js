// 部署期运行时配置（云端模式）。必须在 js/app.js 之前以普通脚本加载。
// 本文件只放「公开」信息：Supabase 项目地址与 publishable key（等同前端公开密钥），
// 绝不要放 service/secret key。
//
// 本地开发（node server.js）不需要本文件：删掉 index.html 里那行 script 或让本文件把
// 这些字段留空，config.js 会自动退回同源 + 本地 /ws。
// 本机 / 局域网访问（node server.js）保持同源 API 与本地 /ws，不切到云端；
// 只有部署到公网静态托管时才启用云端配置。
(function () {
  var host = String(location.hostname || '').toLowerCase();
  var isLocalHost = !host || host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1'
    || /^10\./.test(host) || /^192\.168\./.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  if (isLocalHost) return;
  window.CAMPUS_CONFIG = {
    // Edge Function 基址（函数内已自带 /api 前缀路由）
    apiBase: 'https://jgplogdkqglnntiwixio.supabase.co/functions/v1/campus-api',
    // Realtime 用：REST/WS 基址与公开密钥
    supabaseUrl: 'https://jgplogdkqglnntiwixio.supabase.co',
    publishableKey: 'sb_publishable_e7qoJQzr1INTg6hAmLIDxg_oeC1u6BK',
    // 云端不用手写 WS，留空即可（app.js 检测到 supabaseUrl+publishableKey 就走 Realtime）
    wsBase: '',
  };
})();
