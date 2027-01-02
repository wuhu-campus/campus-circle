// 本地端下载信息：文件名、版本、说明集中在这里，页面与登录页共用
//
// 构建脚本 tools/build-local-package.mjs 会把 public/ + server.js + lib/ 打成一个 zip，
// 输出到 public/download/ 下，因此发布到 Pages 后可以直接下载。

export const LOCAL_PACKAGE = {
  version: '2027-01-02',
  fileName: 'campus-circle-local-20270102.zip',
  sizeText: '约 1.2MB',
  node: '20 或更高',
  port: 3000,
};

// 相对页面解析（不是 import.meta.url）：模块本体可能来自 jsDelivr CDN，
// 而本地端 zip 只在同源站点（github.io）的 download/ 下提供，不能拼到 CDN 域名上。
// 站点部署在 /campus-circle/ 这类子路径下时，按页面目录解析同样能得到正确地址。
export const LOCAL_PACKAGE_URL = new URL('./download/' + LOCAL_PACKAGE.fileName, location.href).href;

export function localPackageSizeLabel() {
  return LOCAL_PACKAGE.sizeText;
}
