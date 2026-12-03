/**
 * 微信云开发数据层
 * 所有读写经云函数 checkin 路由，按「队伍」共享。
 * 当前队伍 ID 存本地缓存，每次调用自动带上。
 */
const TEAM_KEY = 'checkin_team_id_v1';

function getTeamId() {
  try {
    return wx.getStorageSync(TEAM_KEY) || '';
  } catch (e) {
    return '';
  }
}

function setTeamId(id) {
  try {
    wx.setStorageSync(TEAM_KEY, id || '');
  } catch (e) {
    // 忽略缓存失败
  }
}

function rawCall(action, data) {
  const payload = Object.assign({}, data || {});
  if (!payload.teamId) payload.teamId = getTeamId();
  return wx.cloud.callFunction({
    name: 'checkin',
    data: {
      action: action,
      data: payload
    }
  }).then(function (res) {
    const r = res && res.result;
    if (!r || r.ok !== true) {
      throw new Error((r && r.message) || '请求失败，请重试');
    }
    return r.data;
  });
}

// 队伍相关接口本身不需要先有 teamId
const TEAM_ACTIONS = {
  'team.ensure': true,
  'team.joinByCode': true,
  'team.list': true,
  'init': true
};

// 并发去重：避免首屏多处同时 ensureTeam 导致重复建队
let teamPromise = null;

function ensureTeam() {
  if (teamPromise) return teamPromise;
  teamPromise = rawCall('team.ensure').then(function (team) {
    if (team && team.teamId) setTeamId(team.teamId);
    return team;
  }).catch(function (err) {
    teamPromise = null;
    throw err;
  });
  return teamPromise;
}

// 业务请求自动等待队伍就绪，避免 teamId 为空时服务端报「缺少队伍信息」
function call(action, data) {
  const payload = Object.assign({}, data || {});
  if (TEAM_ACTIONS[action] || payload.teamId) return rawCall(action, payload);
  return ensureTeam().then(function () {
    if (!payload.teamId) payload.teamId = getTeamId();
    return rawCall(action, payload);
  });
}

module.exports = {
  getTeamId: getTeamId,
  setTeamId: setTeamId,

  // 队伍
  ensureTeam: function () {
    return ensureTeam();
  },
  joinByCode: function (code) {
    // 立即占位：扫码加入未完成时，业务请求会等待它，而不是提前建出空队伍
    teamPromise = rawCall('team.joinByCode', { code: code }).then(function (team) {
      if (team && team.teamId) setTeamId(team.teamId);
      return team;
    }).catch(function (err) {
      teamPromise = null;
      throw err;
    });
    return teamPromise;
  },
  listTeams: function () {
    return rawCall('team.list');
  },

  // 成员
  listMembers: function () {
    return call('member.list');
  },
  bindMember: function (memberId) {
    return call('member.bindMe', { memberId: memberId });
  },
  saveMember: function (member) {
    return call('member.save', member);
  },
  removeMember: function (id) {
    return call('member.remove', { _id: id });
  },

  // 打卡记录
  listRecords: function (range) {
    return call('record.list', {
      start: range && range.start,
      end: range && range.end
    });
  },
  getRecord: function (id) {
    return call('record.get', { _id: id });
  },
  addRecord: function (record) {
    return call('record.add', record);
  },
  updateRecord: function (id, patch) {
    return call('record.update', Object.assign({}, patch, { _id: id }));
  },
  removeRecord: function (id) {
    return call('record.remove', { _id: id });
  },

  // 目标
  listGoals: function () {
    return call('goal.list');
  },
  saveGoal: function (goal) {
    return call('goal.save', goal);
  },
  removeGoal: function (id) {
    return call('goal.remove', { _id: id });
  },

  // 身高体重测量
  listMeasurements: function (memberId) {
    return call('measurement.list', { memberId: memberId });
  },
  addMeasurement: function (m) {
    return call('measurement.add', m);
  },
  removeMeasurement: function (id) {
    return call('measurement.remove', { _id: id });
  }
};
