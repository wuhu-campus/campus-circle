// 本地入口下载信息：文件名、版本、说明集中在这里，下载页 / 我的页 / 登录页共用
//
// 构建脚本 tools/build-local-package.mjs 会把 tools/local-entry/server.mjs + public/ 打成一个 zip，
// 输出到 public/download/ 下，因此发布到 Pages 后可以直接下载。
//
// 口径：这是「本地接入校园圈」的入口——页面在本机跑、数据还是线上那一份；
// 不是把校园圈复制一份到本机另建新站。文案里不要再出现「独立实例」「数据只存本机」。

export const LOCAL_PACKAGE = {
  version: '2027-01-02e',
  fileName: 'campus-circle-local-20270102e.zip',
  sizeText: '约 1.1MB',
  node: '18 或更高',
  port: 3000,
};

// 相对页面解析（不是 import.meta.url）：模块本体可能来自 jsDelivr CDN，
// 而本地入口 zip 只在同源站点（github.io）的 download/ 下提供，不能拼到 CDN 域名上。
// 站点部署在 /campus-circle/ 这类子路径下时，按页面目录解析同样能得到正确地址。
export const LOCAL_PACKAGE_URL = new URL('./download/' + LOCAL_PACKAGE.fileName, location.href).href;

export function localPackageSizeLabel() {
  return LOCAL_PACKAGE.sizeText;
}
