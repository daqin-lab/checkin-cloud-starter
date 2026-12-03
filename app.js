const config = require('./config');
const api = require('./utils/api');

App({
  globalData: {
    appName: '追高减脂打卡'
  },

  onLaunch() {
    if (config.CLOUD_ENV_ID && wx.cloud) {
      wx.cloud.init({
        env: config.CLOUD_ENV_ID,
        traceUser: true
      });
      // 提前确保队伍就绪，避免首屏请求缺 teamId
      this.teamReady = api.ensureTeam().catch(function () {
        return null;
      });
    } else {
      this.teamReady = Promise.resolve(null);
    }
  }
});
