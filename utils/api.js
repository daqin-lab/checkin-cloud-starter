/**
 * 数据层统一入口（双模）
 * config.CLOUD_ENV_ID 有值 → 云开发；为空 → 本地存储。
 * 页面只依赖这里，不感知存储差异。
 */
const config = require('../config');
const local = require('./local');
const cloud = require('./cloud');

function adapter() {
  return config.CLOUD_ENV_ID ? cloud : local;
}

module.exports = {
  // 队伍
  ensureTeam: function () {
    return adapter().ensureTeam();
  },
  joinByCode: function (code) {
    return adapter().joinByCode(code);
  },
  getTeamId: function () {
    return adapter().getTeamId();
  },
  listTeams: function () {
    return adapter().listTeams();
  },
  listMembers: function () {
    return adapter().listMembers();
  },
  bindMember: function (memberId) {
    return adapter().bindMember(memberId);
  },
  saveMember: function (member) {
    return adapter().saveMember(member);
  },
  removeMember: function (id) {
    return adapter().removeMember(id);
  },
  listRecords: function (range) {
    return adapter().listRecords(range);
  },
  getRecord: function (id) {
    return adapter().getRecord(id);
  },
  addRecord: function (record) {
    return adapter().addRecord(record);
  },
  updateRecord: function (id, patch) {
    return adapter().updateRecord(id, patch);
  },
  removeRecord: function (id) {
    return adapter().removeRecord(id);
  },
  listGoals: function () {
    return adapter().listGoals();
  },
  saveGoal: function (goal) {
    return adapter().saveGoal(goal);
  },
  removeGoal: function (id) {
    return adapter().removeGoal(id);
  },
  listMeasurements: function (memberId) {
    return adapter().listMeasurements(memberId);
  },
  addMeasurement: function (m) {
    return adapter().addMeasurement(m);
  },
  removeMeasurement: function (id) {
    return adapter().removeMeasurement(id);
  }
};
