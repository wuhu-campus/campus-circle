// 本地端下载信息：文件名、版本、说明集中在这里，页面与登录页共用
//
// 构建脚本 tools/build-local-package.mjs 会把 public/ + server.js + lib/ 打成一个 zip，
// 输出到 public/download/ 下，因此发布到 Pages 后可以直接下载。

export const LOCAL_PACKAGE = {
  version: '2027-01-01',
  fileName: 'campus-circle-local-20270101.zip',
  sizeText: '约 1.0MB',
  node: '20 或更高',
  port: 3000,
};

// 相对本模块解析，站点部署在 /campus-circle/ 这类子路径下也能拿到正确地址
export const LOCAL_PACKAGE_URL = new URL('../download/' + LOCAL_PACKAGE.fileName, import.meta.url).href;

export function localPackageSizeLabel() {
  return LOCAL_PACKAGE.sizeText;
}
