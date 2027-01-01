// 应用上下文：views 通过 ctx 读取全局状态并调用 app.js 注入的方法

export const state = {
  user: null,
  stats: null,
  categories: [],
  authConfig: { demo: true, qqConfigured: false, quickAccounts: [] },
  conversations: [],
  unread: 0,
  incomingRequests: 0,
  profileCache: new Map(),
};

export const ctx = {
  state,
  navigate() {},
  refreshMe: async () => {},
  refreshCategories: async () => {},
  refreshConversations: async () => {},
  logout: async () => {},
  openComposer: () => {},
  updateNavBadges() {},
  resetProfileCache() { state.profileCache.clear(); },
};
