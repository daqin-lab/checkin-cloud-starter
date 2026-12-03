/**
 * 本地存储数据层（未配置云环境时使用）
 * 与云端数据层保持完全一致的异步接口，页面无需感知差异。
 */
const MEMBERS_KEY = 'checkin_members_v1';
const RECORDS_KEY = 'checkin_records_v1';
const GOALS_KEY = 'checkin_goals_v1';
const MEASUREMENTS_KEY = 'checkin_measurements_v1';

function readList(key) {
  try {
    const raw = wx.getStorageSync(key);
    return Array.isArray(raw) ? raw : [];
  } catch (e) {
    return [];
  }
}

function writeList(key, list) {
  try {
    wx.setStorageSync(key, list);
  } catch (e) {
    throw new Error('本地存储写入失败');
  }
}

function makeId(prefix) {
  return prefix + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
}

function sortByTsDesc(list) {
  return list.slice().sort(function (a, b) {
    return (b.ts || 0) - (a.ts || 0);
  });
}

function listMembers() {
  return Promise.resolve(readList(MEMBERS_KEY));
}

function saveMember(member) {
  const list = readList(MEMBERS_KEY);
  const now = Date.now();

  if (member && member._id) {
    const index = list.findIndex(function (item) {
      return item._id === member._id;
    });
    if (index < 0) return Promise.reject(new Error('成员不存在或已删除'));
    const merged = Object.assign({}, list[index], member, { updatedAt: now });
    list[index] = merged;
    writeList(MEMBERS_KEY, list);
    return Promise.resolve(merged);
  }

  const created = Object.assign({}, member, {
    _id: makeId('m_'),
    createdAt: now,
    updatedAt: now
  });
  list.push(created);
  writeList(MEMBERS_KEY, list);
  return Promise.resolve(created);
}

function removeMember(id) {
  const list = readList(MEMBERS_KEY);
  const next = list.filter(function (item) {
    return item._id !== id;
  });
  writeList(MEMBERS_KEY, next);
  return Promise.resolve(true);
}

// 查询区间内（含首尾）的所有打卡记录
function listRecords(range) {
  const start = range && range.start;
  const end = range && range.end;
  const list = readList(RECORDS_KEY).filter(function (item) {
    if (start && item.date < start) return false;
    if (end && item.date > end) return false;
    return true;
  });
  return Promise.resolve(sortByTsDesc(list));
}

function addRecord(record) {
  const list = readList(RECORDS_KEY);
  const created = Object.assign({}, record, {
    _id: makeId('r_'),
    createdAt: Date.now()
  });
  list.push(created);
  writeList(RECORDS_KEY, list);
  return Promise.resolve(created);
}

function getRecord(id) {
  const found = readList(RECORDS_KEY).find(function (item) {
    return item._id === id;
  });
  return found
    ? Promise.resolve(found)
    : Promise.reject(new Error('记录不存在或已删除'));
}

// 更新打卡记录：只合并传入字段，保留 _id / createdAt
function updateRecord(id, patch) {
  const list = readList(RECORDS_KEY);
  const index = list.findIndex(function (item) {
    return item._id === id;
  });
  if (index < 0) return Promise.reject(new Error('记录不存在或已删除'));
  const merged = Object.assign({}, list[index], patch, {
    _id: list[index]._id,
    createdAt: list[index].createdAt,
    updatedAt: Date.now()
  });
  list[index] = merged;
  writeList(RECORDS_KEY, list);
  return Promise.resolve(merged);
}

function removeRecord(id) {
  const list = readList(RECORDS_KEY);
  writeList(RECORDS_KEY, list.filter(function (item) {
    return item._id !== id;
  }));
  return Promise.resolve(true);
}

function listGoals() {
  return Promise.resolve(readList(GOALS_KEY));
}

function normalizeGoal(goal) {
  const now = Date.now();
  let memberIds = Array.isArray(goal && goal.memberIds)
    ? goal.memberIds.map(String).filter(Boolean).slice(0, 20)
    : [];
  let memberNames = Array.isArray(goal && goal.memberNames)
    ? goal.memberNames.map(function (name) {
      return String(name || '').slice(0, 20);
    }).filter(Boolean).slice(0, 20)
    : [];

  // 兼容旧的单成员目标
  if (!memberIds.length && goal && goal.memberId) {
    memberIds = [String(goal.memberId)];
    memberNames = [String((goal && goal.memberName) || '').slice(0, 20)];
  }
  if (!memberNames.length && memberIds.length) {
    memberNames = memberIds.map(function () {
      return '成员';
    });
  }

  return {
    memberIds: memberIds,
    memberNames: memberNames,
    memberId: memberIds[0] || '',
    memberName: memberNames[0] || '',
    title: String((goal && goal.title) || '').trim().slice(0, 60),
    targetDate: String((goal && goal.targetDate) || ''),
    reward: String((goal && goal.reward) || '').trim().slice(0, 60),
    achieved: !!(goal && goal.achieved),
    achievedAt: goal && goal.achieved ? (Number(goal.achievedAt) || now) : 0
  };
}

function validateGoal(data) {
  if (!data.memberIds.length || !data.memberNames.length) throw new Error('请选择目标成员');
  if (!data.title) throw new Error('请填写目标内容');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.targetDate)) throw new Error('目标日期格式不正确');
}

function saveGoal(goal) {
  const data = normalizeGoal(goal);
  validateGoal(data);
  const list = readList(GOALS_KEY);
  const now = Date.now();

  if (goal && goal._id) {
    const index = list.findIndex(function (item) {
      return item._id === goal._id;
    });
    if (index < 0) return Promise.reject(new Error('目标不存在或已删除'));
    const merged = Object.assign({}, list[index], data, { updatedAt: now });
    list[index] = merged;
    writeList(GOALS_KEY, list);
    return Promise.resolve(merged);
  }

  const created = Object.assign({}, data, {
    _id: makeId('g_'),
    createdAt: now,
    updatedAt: now
  });
  list.push(created);
  writeList(GOALS_KEY, list);
  return Promise.resolve(created);
}

function removeGoal(id) {
  const list = readList(GOALS_KEY);
  writeList(GOALS_KEY, list.filter(function (item) {
    return item._id !== id;
  }));
  return Promise.resolve(true);
}

// ---------- 身高体重测量记录（成长曲线数据源） ----------

function listMeasurements(memberId) {
  const list = readList(MEASUREMENTS_KEY).filter(function (item) {
    return !memberId || item.memberId === memberId;
  });
  // 曲线绘制按日期正序
  list.sort(function (a, b) {
    return a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0);
  });
  return Promise.resolve(list);
}

function normalizeMeasurement(m) {
  const height = Number(m && m.height);
  const weight = Number(m && m.weight);
  return {
    memberId: String((m && m.memberId) || ''),
    memberName: String((m && m.memberName) || '').slice(0, 20),
    date: String((m && m.date) || ''),
    height: isNaN(height) ? null : Math.round(height * 10) / 10,
    weight: isNaN(weight) ? null : Math.round(weight * 10) / 10
  };
}

function validateMeasurement(data) {
  if (!data.memberId) throw new Error('请选择成员');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date)) throw new Error('测量日期格式不正确');
  if (data.height === null && data.weight === null) throw new Error('请至少填写身高或体重');
  if (data.height !== null && (data.height < 50 || data.height > 250)) throw new Error('身高需在 50 ~ 250 cm 之间');
  if (data.weight !== null && (data.weight < 2 || data.weight > 300)) throw new Error('体重需在 2 ~ 300 kg 之间');
}

function addMeasurement(m) {
  const data = normalizeMeasurement(m);
  validateMeasurement(data);
  const list = readList(MEASUREMENTS_KEY);
  const created = Object.assign({}, data, {
    _id: makeId('ms_'),
    createdAt: Date.now()
  });
  list.push(created);
  writeList(MEASUREMENTS_KEY, list);
  return Promise.resolve(created);
}

function removeMeasurement(id) {
  const list = readList(MEASUREMENTS_KEY);
  writeList(MEASUREMENTS_KEY, list.filter(function (item) {
    return item._id !== id;
  }));
  return Promise.resolve(true);
}

// ---------- 队伍（本地模式仅单人，接口占位） ----------

function ensureTeam() {
  return Promise.resolve({
    teamId: 'local',
    name: '我的队伍',
    memberCount: 1,
    isOwner: true,
    local: true
  });
}

function joinByCode() {
  return Promise.reject(new Error('本地存储模式不支持队伍码，请先配置云开发环境'));
}

function bindMember() {
  return Promise.reject(new Error('本地存储模式不支持成员身份绑定'));
}

function getTeamId() {
  return 'local';
}

function listTeams() {
  return Promise.resolve([{ teamId: 'local', name: '我的队伍', memberCount: 1, isOwner: true, local: true }]);
}

module.exports = {
  listMembers: listMembers,
  saveMember: saveMember,
  removeMember: removeMember,
  listRecords: listRecords,
  getRecord: getRecord,
  addRecord: addRecord,
  updateRecord: updateRecord,
  removeRecord: removeRecord,
  listGoals: listGoals,
  saveGoal: saveGoal,
  removeGoal: removeGoal,
  listMeasurements: listMeasurements,
  addMeasurement: addMeasurement,
  removeMeasurement: removeMeasurement,
  ensureTeam: ensureTeam,
  joinByCode: joinByCode,
  bindMember: bindMember,
  getTeamId: getTeamId,
  listTeams: listTeams
};
