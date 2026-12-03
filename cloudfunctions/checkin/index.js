/**
 * 追高减脂打卡 · 云函数 checkin
 * 数据按「队伍」共享：同队成员可互相查看打卡 / 目标 / 曲线。
 * action 路由：team / member / record / goal / measurement + init
 */
const cloud = require('wx-server-sdk');

cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

// 数据按工具隔离：打卡工具全部使用 checkin_ 前缀集合，
// 其他工具在自己的云函数里用各自前缀，避免混在一起。
const TEAMS = 'checkin_teams';
const MEMBERS = 'checkin_members';
const RECORDS = 'checkin_records';
const GOALS = 'checkin_goals';
const MEASUREMENTS = 'checkin_measurements';
const MAX_NOTE = 100;
const BUSINESS_COLLECTIONS = [MEMBERS, RECORDS, GOALS, MEASUREMENTS];

// 工具拆分前使用的通用集合名，仅用于一次性迁移历史数据
const LEGACY_COLLECTIONS = [
  ['teams', TEAMS],
  ['members', MEMBERS],
  ['records', RECORDS],
  ['goals', GOALS],
  ['measurements', MEASUREMENTS]
];

// 队伍码：6 位大写字母/数字，去掉容易混淆的 0/O/1/I
const JOIN_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
let legacyMigrated = false;

function toNumber(value) {
  if (value === '' || value === null || value === undefined) return null;
  const num = Number(value);
  return isNaN(num) ? null : num;
}

function todayStr() {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

// 北京时间（UTC+8）计算年龄
function calcAge(birthday) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(birthday || '')) return '';
  const today = todayStr();
  let age = Number(today.slice(0, 4)) - Number(birthday.slice(0, 4));
  if (today.slice(5) < birthday.slice(5)) age -= 1;
  return age < 0 ? '' : age;
}

// ---------- team ----------

function sanitizeTeam(team, openid) {
  return {
    teamId: team._id,
    name: team.name || '我的队伍',
    joinCode: team.joinCode || '',
    memberCount: Array.isArray(team.memberOpenids) ? team.memberOpenids.length : 1,
    isOwner: team.ownerOpenid === openid
  };
}

function makeJoinCode() {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += JOIN_CODE_CHARS.charAt(Math.floor(Math.random() * JOIN_CODE_CHARS.length));
  }
  return code;
}

// 为老队伍补一个队伍码；已存在的码保持不变
async function ensureTeamCode(team) {
  if (team.joinCode && /^[A-Z2-9]{6}$/.test(team.joinCode)) return team.joinCode;
  for (let i = 0; i < 10; i++) {
    const code = makeJoinCode();
    const used = await db.collection(TEAMS).where({ joinCode: code }).limit(1).get();
    if (used.data.length) continue;
    await db.collection(TEAMS).doc(team._id).update({ data: { joinCode: code } });
    team.joinCode = code;
    return code;
  }
  throw new Error('队伍码生成失败，请重试');
}

// 校验调用者属于该队伍，返回队伍文档
async function requireTeam(openid, teamId) {
  if (!teamId) throw new Error('缺少队伍信息，请重新进入小程序');
  const res = await db.collection(TEAMS)
    .where({ _id: teamId, memberOpenids: openid })
    .limit(1)
    .get();
  if (!res.data.length) throw new Error('你不在该队伍中，请通过队友的邀请加入');
  return res.data[0];
}

// 把调用者历史（无 teamId）的数据归入新队伍
async function backfillTeam(teamId, openid) {
  for (let i = 0; i < BUSINESS_COLLECTIONS.length; i++) {
    try {
      await db.collection(BUSINESS_COLLECTIONS[i])
        .where({ _openid: openid, teamId: _.exists(false) })
        .update({ data: { teamId: teamId } });
    } catch (e) {
      // 单集合失败不影响整体
    }
  }
}

// 集合可能尚未创建（尤其是新加的 teams），首次调用时自愈补齐
let collectionsChecked = false;
async function ensureCollections() {
  if (collectionsChecked) return;
  try {
    await initCollections();
    collectionsChecked = true;
  } catch (e) {
    // 建集合失败时继续走正常查询，让真实错误暴露出来
  }
}

async function ensureTeam(payload, context) {
  await ensureCollections();
  const openid = context.OPENID;
  const preferred = payload && payload.teamId;

  // 严格按 OPENID 判断队伍成员，不再自动认领「有数据的队伍」
  if (preferred) {
    const res = await db.collection(TEAMS)
      .where({ _id: preferred, memberOpenids: openid })
      .limit(1)
      .get();
    if (res.data.length) {
      const team = res.data[0];
      await ensureTeamCode(team);
      return sanitizeTeam(team, openid);
    }
  }

  const mine = await db.collection(TEAMS)
    .where({ memberOpenids: openid })
    .orderBy('createdAt', 'asc')
    .limit(1)
    .get();
  if (mine.data.length) {
    const team = mine.data[0];
    await ensureTeamCode(team);
    return sanitizeTeam(team, openid);
  }

  // 没有队伍才新建，并生成队伍码供其他微信号加入
  const now = Date.now();
  let code = '';
  for (let i = 0; i < 10; i++) {
    const candidate = makeJoinCode();
    const used = await db.collection(TEAMS).where({ joinCode: candidate }).limit(1).get();
    if (!used.data.length) {
      code = candidate;
      break;
    }
  }
  if (!code) throw new Error('队伍码生成失败，请重试');
  const created = {
    name: '我的队伍',
    ownerOpenid: openid,
    memberOpenids: [openid],
    joinCode: code,
    createdAt: now
  };
  const res = await db.collection(TEAMS).add({ data: created });
  await backfillTeam(res._id, openid);
  return {
    teamId: res._id,
    name: created.name,
    joinCode: code,
    memberCount: 1,
    isOwner: true
  };
}

// 通过 6 位队伍码加入：把当前调用者的 OPENID 写入队伍成员列表
async function joinByCode(payload, context) {
  const openid = context.OPENID;
  const code = String((payload && payload.code) || '').trim().toUpperCase();
  if (!/^[A-Z2-9]{6}$/.test(code)) throw new Error('请输入 6 位队伍码');

  const res = await db.collection(TEAMS).where({ joinCode: code }).limit(1).get();
  if (!res.data.length) throw new Error('队伍码不存在或已失效');
  const team = res.data[0];
  const members = Array.isArray(team.memberOpenids) ? team.memberOpenids : [];
  if (members.indexOf(openid) === -1) {
    await db.collection(TEAMS).doc(team._id).update({
      data: { memberOpenids: _.addToSet(openid) }
    });
    team.memberOpenids = members.concat([openid]);
    await backfillTeam(team._id, openid);
  }
  return sanitizeTeam(team, openid);
}

async function listTeams(payload, context) {
  const openid = context.OPENID;
  const res = await db.collection(TEAMS)
    .where({ memberOpenids: openid })
    .orderBy('createdAt', 'asc')
    .limit(50)
    .get();
  return res.data.map(function (team) {
    return sanitizeTeam(team, openid);
  });
}

// ---------- member ----------

function normalizeMember(payload) {
  const birthday = String((payload && payload.birthday) || '').trim();
  const gender = payload && (payload.gender === 'female' || payload.gender === 'male') ? payload.gender : '';
  const data = {
    name: String((payload && payload.name) || '').trim(),
    gender: gender,
    birthday: birthday,
    age: birthday ? calcAge(birthday) : toNumber(payload && payload.age) || '',
    height: toNumber(payload && payload.height) || '',
    weight: toNumber(payload && payload.weight) || ''
  };
  if (data.height !== '' && (data.height < 50 || data.height > 250)) throw new Error('身高需在 50 ~ 250 cm 之间');
  if (data.weight !== '' && (data.weight < 2 || data.weight > 300)) throw new Error('体重需在 2 ~ 300 kg 之间');
  if (birthday && birthday > todayStr()) throw new Error('出生日期不能晚于今天');
  return data;
}

async function listMembers(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  const res = await db.collection(MEMBERS)
    .where({ teamId: payload.teamId })
    .orderBy('createdAt', 'asc')
    .limit(500)
    .get();
  const openid = context.OPENID;
  return (res.data || []).map(function (member) {
    return Object.assign({}, member, {
      isMe: !!member.boundOpenid && member.boundOpenid === openid
    });
  });
}

// 当前微信号绑定为队伍里的某位成员：打卡时会自动默认选中
async function bindMe(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  const memberId = String((payload && payload.memberId) || '');
  if (!memberId) throw new Error('请选择要绑定的成员');
  const res = await db.collection(MEMBERS)
    .where({ _id: memberId, teamId: payload.teamId })
    .limit(1)
    .get();
  if (!res.data.length) throw new Error('成员不存在或已删除');

  const openid = context.OPENID;
  // 一个微信号只对应一个成员：先清掉旧绑定
  const mine = await db.collection(MEMBERS)
    .where({ teamId: payload.teamId, boundOpenid: openid })
    .get();
  for (let i = 0; i < (mine.data || []).length; i++) {
    if (mine.data[i]._id === memberId) continue;
    await db.collection(MEMBERS).doc(mine.data[i]._id).update({
      data: { boundOpenid: _.remove() }
    });
  }
  await db.collection(MEMBERS).doc(memberId).update({
    data: { boundOpenid: openid }
  });
  return true;
}

async function saveMember(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  const now = Date.now();

  if (payload._id) {
    const existed = await db.collection(MEMBERS)
      .where({ _id: payload._id, teamId: payload.teamId })
      .limit(1)
      .get();
    if (!existed.data.length) throw new Error('成员不存在或已删除');
    // 增量更新：只覆盖本次传入的字段，其余沿用原值
    //（成长曲线保存时只传 height / weight，不带 name / gender / birthday）
    const patch = {};
    ['name', 'gender', 'birthday', 'age', 'height', 'weight'].forEach(function (key) {
      if (payload[key] !== undefined) patch[key] = payload[key];
    });
    const data = normalizeMember(Object.assign({}, existed.data[0], patch));
    if (!data.name) throw new Error('姓名不能为空');
    if (data.name.length > 10) throw new Error('姓名最多 10 个字');
    const merged = Object.assign({}, existed.data[0], data, { updatedAt: now });
    delete merged._id;
    delete merged._openid;
    delete merged.teamId;
    await db.collection(MEMBERS).doc(payload._id).update({ data: merged });
    return Object.assign({}, merged, { _id: payload._id, teamId: payload.teamId });
  }

  const data = normalizeMember(payload);
  if (!data.name) throw new Error('姓名不能为空');
  if (data.name.length > 10) throw new Error('姓名最多 10 个字');
  const created = Object.assign({}, data, {
    teamId: payload.teamId,
    _openid: context.OPENID,
    createdAt: now,
    updatedAt: now
  });
  const res = await db.collection(MEMBERS).add({ data: created });
  return Object.assign({}, created, { _id: res._id });
}

async function removeMember(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  if (!payload._id) throw new Error('缺少成员 ID');
  const res = await db.collection(MEMBERS)
    .where({ _id: payload._id, teamId: payload.teamId })
    .remove();
  if (!res.stats.removed) throw new Error('成员不存在或已删除');
  return true;
}

// ---------- record ----------

function normalizeRecord(payload) {
  const type = payload && payload.type;
  const data = {
    memberId: String((payload && payload.memberId) || ''),
    memberName: String((payload && payload.memberName) || '').slice(0, 20),
    date: String((payload && payload.date) || ''),
    ts: Number(payload && payload.ts) || 0,
    type: type,
    fasting: type === 'fat' ? !!(payload && payload.fasting) : false,
    period: !!(payload && payload.period),
    sports: Array.isArray(payload && payload.sports)
      ? payload.sports.filter(function (key) {
        return typeof key === 'string' && key.length <= 20;
      }).slice(0, 10)
      : [],
    note: String((payload && payload.note) || '').slice(0, MAX_NOTE)
  };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date)) throw new Error('打卡日期格式不正确');
  if (data.type !== 'height' && data.type !== 'fat') throw new Error('打卡类型不正确');
  if (!data.memberId) throw new Error('请选择打卡人');
  if (!data.memberName) throw new Error('打卡人信息缺失');
  return data;
}

async function listRecords(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  const where = { teamId: payload.teamId };
  if (payload.start && payload.end) {
    where.date = _.gte(payload.start).and(_.lte(payload.end));
  } else if (payload.start) {
    where.date = _.gte(payload.start);
  } else if (payload.end) {
    where.date = _.lte(payload.end);
  }
  const res = await db.collection(RECORDS)
    .where(where)
    .orderBy('ts', 'desc')
    .limit(1000)
    .get();
  return res.data;
}

async function getRecord(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  if (!payload._id) throw new Error('缺少记录 ID');
  const res = await db.collection(RECORDS)
    .where({ _id: payload._id, teamId: payload.teamId })
    .limit(1)
    .get();
  if (!res.data.length) throw new Error('记录不存在或已删除');
  return res.data[0];
}

async function addRecord(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  const data = normalizeRecord(payload);
  const created = Object.assign({}, data, {
    teamId: payload.teamId,
    _openid: context.OPENID,
    createdAt: Date.now()
  });
  const res = await db.collection(RECORDS).add({ data: created });
  return Object.assign({}, created, { _id: res._id });
}

async function updateRecord(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  if (!payload._id) throw new Error('缺少记录 ID');
  const existed = await db.collection(RECORDS)
    .where({ _id: payload._id, teamId: payload.teamId })
    .limit(1)
    .get();
  if (!existed.data.length) throw new Error('记录不存在或已删除');

  const patch = {};
  ['memberId', 'memberName', 'date', 'ts', 'type', 'fasting', 'period', 'sports', 'note'].forEach(function (key) {
    if (payload[key] !== undefined) patch[key] = payload[key];
  });
  const merged = Object.assign({}, existed.data[0], normalizeRecord(Object.assign({}, existed.data[0], patch)), {
    updatedAt: Date.now()
  });
  delete merged._id;
  delete merged._openid;
  delete merged.teamId;
  await db.collection(RECORDS).doc(payload._id).update({ data: merged });
  return Object.assign({}, merged, { _id: payload._id, teamId: payload.teamId });
}

async function removeRecord(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  if (!payload._id) throw new Error('缺少记录 ID');
  const res = await db.collection(RECORDS)
    .where({ _id: payload._id, teamId: payload.teamId })
    .remove();
  if (!res.stats.removed) throw new Error('记录不存在或已删除');
  return true;
}

// ---------- goal ----------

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
  if (!memberIds.length && goal && goal.memberId) {
    memberIds = [String(goal.memberId)];
    memberNames = [String((goal && goal.memberName) || '').slice(0, 20)];
  }
  if (!memberNames.length && memberIds.length) {
    memberNames = memberIds.map(function () { return '成员'; });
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

async function listGoals(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  const res = await db.collection(GOALS)
    .where({ teamId: payload.teamId })
    .orderBy('createdAt', 'asc')
    .limit(500)
    .get();
  return res.data;
}

async function saveGoal(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  const data = normalizeGoal(payload);
  validateGoal(data);
  const now = Date.now();

  if (payload._id) {
    const existed = await db.collection(GOALS)
      .where({ _id: payload._id, teamId: payload.teamId })
      .limit(1)
      .get();
    if (!existed.data.length) throw new Error('目标不存在或已删除');
    const merged = Object.assign({}, existed.data[0], data, { updatedAt: now });
    delete merged._id;
    delete merged._openid;
    delete merged.teamId;
    await db.collection(GOALS).doc(payload._id).update({ data: merged });
    return Object.assign({}, merged, { _id: payload._id, teamId: payload.teamId });
  }

  const created = Object.assign({}, data, {
    teamId: payload.teamId,
    _openid: context.OPENID,
    createdAt: now,
    updatedAt: now
  });
  const res = await db.collection(GOALS).add({ data: created });
  return Object.assign({}, created, { _id: res._id });
}

async function removeGoal(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  if (!payload._id) throw new Error('缺少目标 ID');
  const res = await db.collection(GOALS)
    .where({ _id: payload._id, teamId: payload.teamId })
    .remove();
  if (!res.stats.removed) throw new Error('目标不存在或已删除');
  return true;
}

// ---------- measurement ----------

function normalizeMeasurement(m) {
  const height = toNumber(m && m.height);
  const weight = toNumber(m && m.weight);
  return {
    memberId: String((m && m.memberId) || ''),
    memberName: String((m && m.memberName) || '').slice(0, 20),
    date: String((m && m.date) || ''),
    height: height === null ? null : Math.round(height * 10) / 10,
    weight: weight === null ? null : Math.round(weight * 10) / 10
  };
}

function validateMeasurement(data) {
  if (!data.memberId) throw new Error('请选择成员');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data.date)) throw new Error('测量日期格式不正确');
  if (data.height === null && data.weight === null) throw new Error('请至少填写身高或体重');
  if (data.height !== null && (data.height < 50 || data.height > 250)) throw new Error('身高需在 50 ~ 250 cm 之间');
  if (data.weight !== null && (data.weight < 2 || data.weight > 300)) throw new Error('体重需在 2 ~ 300 kg 之间');
}

async function listMeasurements(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  const where = { teamId: payload.teamId };
  if (payload.memberId) where.memberId = payload.memberId;
  const res = await db.collection(MEASUREMENTS)
    .where(where)
    .orderBy('date', 'asc')
    .limit(1000)
    .get();
  return res.data;
}

async function addMeasurement(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  const data = normalizeMeasurement(payload);
  validateMeasurement(data);
  const created = Object.assign({}, data, {
    teamId: payload.teamId,
    _openid: context.OPENID,
    createdAt: Date.now()
  });
  const res = await db.collection(MEASUREMENTS).add({ data: created });
  return Object.assign({}, created, { _id: res._id });
}

async function removeMeasurement(payload, context) {
  await requireTeam(context.OPENID, payload.teamId);
  if (!payload._id) throw new Error('缺少测量记录 ID');
  const res = await db.collection(MEASUREMENTS)
    .where({ _id: payload._id, teamId: payload.teamId })
    .remove();
  if (!res.stats.removed) throw new Error('测量记录不存在或已删除');
  return true;
}

// ---------- init ----------

// 旧集合数据搬到带前缀的新集合。按 _id 去重，可重复执行，补迁遗漏记录。
async function migrateLegacyCollections(force) {
  if (legacyMigrated && !force) return 0;
  legacyMigrated = true;
  let migrated = 0;
  for (let i = 0; i < LEGACY_COLLECTIONS.length; i++) {
    const from = LEGACY_COLLECTIONS[i][0];
    const to = LEGACY_COLLECTIONS[i][1];
    try {
      const target = await db.collection(to).limit(1000).get();
      const targetIds = {};
      (target.data || []).forEach(function (doc) {
        targetIds[doc._id] = true;
      });
      const old = await db.collection(from).limit(1000).get();
      if (!old.data || !old.data.length) continue;
      for (let j = 0; j < old.data.length; j++) {
        const doc = Object.assign({}, old.data[j]);
        const oldId = doc._id;
        delete doc._id;
        // 用旧 _id 作为新文档 _id，重复执行时不会写重
        doc._id = oldId;
        if (targetIds[oldId]) continue;
        await db.collection(to).add({ data: doc });
        migrated++;
      }
    } catch (e) {
      // 旧集合不存在或迁移失败都忽略，不影响新工具正常使用
    }
  }
  return migrated;
}

async function initCollections() {
  const names = [TEAMS].concat(BUSINESS_COLLECTIONS);
  const created = [];
  for (let i = 0; i < names.length; i++) {
    try {
      await db.createCollection(names[i]);
      created.push(names[i]);
    } catch (e) {
      // 集合已存在时忽略
    }
  }
  const migrated = await migrateLegacyCollections(true);
  return { created: created, existed: names.length - created.length, migrated: migrated };
}

// 清空带前缀的新集合后从旧集合重新迁移（用于修复重复数据）
async function resetAndMigrate(payload) {
  if (!payload || payload.confirm !== 'RESET') throw new Error('请传入 confirm: RESET 确认重置');
  const probe = await db.collection('members').limit(1).get();
  if (!probe.data || !probe.data.length) throw new Error('旧 members 集合没有数据，拒绝清空新集合');

  const names = [TEAMS].concat(BUSINESS_COLLECTIONS);
  const removed = {};
  for (let i = 0; i < names.length; i++) {
    let count = 0;
    for (let k = 0; k < 20; k++) {
      const res = await db.collection(names[i])
        .where({ _id: _.exists(true) })
        .limit(1000)
        .remove();
      const n = (res.stats && res.stats.removed) || 0;
      count += n;
      if (n < 1000) break;
    }
    removed[names[i]] = count;
  }
  legacyMigrated = false;
  await initCollections();
  return { removed: removed };
}

// 新集合内部去重：业务字段完全相同只保留一条（迁移产生的副本 _id 不同）
function docSignature(doc) {
  return Object.keys(doc)
    .filter(function (key) {
      return key !== '_id';
    })
    .sort()
    .map(function (key) {
      return key + '=' + JSON.stringify(doc[key]);
    })
    .join('&');
}

async function dataDedupe(payload) {
  if (!payload || payload.confirm !== 'DEDUPE') throw new Error('请传入 confirm: DEDUPE 确认去重');
  const allNames = [TEAMS].concat(BUSINESS_COLLECTIONS);
  // 默认处理全部；数据量多时传 collection 一次处理一个，避免云函数 3 秒超时
  const names = payload.collection ? [payload.collection] : allNames;
  names.forEach(function (name) {
    if (allNames.indexOf(name) === -1) throw new Error('未知集合：' + name);
  });

  const result = {};
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    const all = await db.collection(name).limit(1000).get();
    const groups = {};
    (all.data || []).forEach(function (doc) {
      const key = docSignature(doc);
      (groups[key] || (groups[key] = [])).push(doc);
    });
    let removed = 0;
    const keys = Object.keys(groups);
    for (let g = 0; g < keys.length; g++) {
      const docs = groups[keys[g]];
      for (let j = 1; j < docs.length; j++) {
        try {
          await db.collection(name).doc(docs[j]._id).remove();
          removed++;
        } catch (e) {
          // 忽略单条删除失败，继续处理其余重复项
        }
      }
    }
    result[name] = { total: (all.data || []).length, removed: removed };
  }
  return result;
}

// 按姓名把打卡 / 测量 / 目标里的 memberId 重新指向当前成员 _id
//（迁移 / 去重后 memberId 可能还是旧 _id，导致颜色映射和按成员筛选失效）
async function dataRepairMemberIds(payload, context) {
  if (!payload || payload.confirm !== 'REPAIR_MEMBERS') {
    throw new Error('请传入 confirm: REPAIR_MEMBERS 确认修复');
  }
  const teamId = payload.teamId;
  if (!teamId) throw new Error('缺少 teamId');

  const membersRes = await db.collection(MEMBERS)
    .where({ teamId: teamId })
    .limit(1000)
    .get();
  const byName = {};
  (membersRes.data || []).forEach(function (member) {
    if (member.name) byName[member.name] = member._id;
  });

  const result = { members: (membersRes.data || []).length, records: 0, measurements: 0, goals: 0 };
  const records = await db.collection(RECORDS).where({ teamId: teamId }).limit(1000).get();
  for (let i = 0; i < (records.data || []).length; i++) {
    const doc = records.data[i];
    const id = byName[doc.memberName];
    if (!id || doc.memberId === id) continue;
    await db.collection(RECORDS).doc(doc._id).update({ data: { memberId: id } });
    result.records++;
  }

  const measurements = await db.collection(MEASUREMENTS).where({ teamId: teamId }).limit(1000).get();
  for (let j = 0; j < (measurements.data || []).length; j++) {
    const doc = measurements.data[j];
    const id = byName[doc.memberName];
    if (!id || doc.memberId === id) continue;
    await db.collection(MEASUREMENTS).doc(doc._id).update({ data: { memberId: id } });
    result.measurements++;
  }

  const goals = await db.collection(GOALS).where({ teamId: teamId }).limit(1000).get();
  for (let k = 0; k < (goals.data || []).length; k++) {
    const doc = goals.data[k];
    const names = Array.isArray(doc.memberNames) ? doc.memberNames : [];
    const ids = names.map(function (name) {
      return byName[name];
    }).filter(Boolean);
    if (!ids.length) continue;
    const old = Array.isArray(doc.memberIds) ? doc.memberIds : [];
    if (ids.length === old.length && ids.every(function (id, index) {
      return id === old[index];
    })) continue;
    await db.collection(GOALS).doc(doc._id).update({ data: { memberIds: ids } });
    result.goals++;
  }
  return result;
}

// ---------- 路由 ----------

const routes = {
  'team.ensure': ensureTeam,
  'team.joinByCode': joinByCode,
  'team.list': listTeams,
  'member.list': listMembers,
  'member.bindMe': bindMe,
  'member.save': saveMember,
  'member.remove': removeMember,
  'record.list': listRecords,
  'record.get': getRecord,
  'record.add': addRecord,
  'record.update': updateRecord,
  'record.remove': removeRecord,
  'goal.list': listGoals,
  'goal.save': saveGoal,
  'goal.remove': removeGoal,
  'measurement.list': listMeasurements,
  'measurement.add': addMeasurement,
  'measurement.remove': removeMeasurement,
  'init': initCollections,
  'data.resetAndMigrate': resetAndMigrate,
  'data.dedupe': dataDedupe,
  'data.repairMemberIds': dataRepairMemberIds
};

exports.main = async function (event, context) {
  const wxContext = cloud.getWXContext();
  const handler = routes[event && event.action];
  if (!handler) {
    return { ok: false, message: '未知操作：' + (event && event.action) };
  }
  try {
    const data = await handler((event && event.data) || {}, wxContext);
    return { ok: true, data: data };
  } catch (e) {
    return { ok: false, message: (e && e.message) || '服务异常' };
  }
};
