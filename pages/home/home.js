/**
 * 首页：追高减脂打卡（工具箱精简版）
 * 仅保留打卡工具入口，其余亲子工具已从此示例仓库移除。
 */
Page({
  data: {
    year: new Date().getFullYear()
  },

  onShow() {
    wx.setNavigationBarTitle({ title: '追高减脂打卡' });
  },

  onEnter() {
    // 打卡日历是 tabBar 页面，只能用 switchTab
    wx.switchTab({ url: '/pages/checkin/calendar/calendar' });
  },

  onShareAppMessage() {
    return {
      title: '追高减脂打卡 · 一起记录成长',
      path: '/pages/home/home'
    };
  }
});
