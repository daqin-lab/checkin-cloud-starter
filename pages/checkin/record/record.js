const api = require('../../../utils/api');
const dateUtil = require('../../../utils/date');
const config = require('../../../config');

const TYPE_DESC = {
  height: '拉伸 · 跳跃 · 早睡',
  fat: '有氧 · 控卡 · 断食'
};

// 当前打卡人是否为女生（只有女生显示「例假期」）
function isFemaleOf(members, memberId) {
  const target = (members || []).filter(function (item) {
    return item._id === memberId;
  })[0];
  return !!target && target.gender === 'female';
}

Page({
  data: {
    loadingMembers: true,
    members: [],
    membersEmpty: false,
    memberId: '',
    date: '',
    maxDate: '',
    typeOptions: [],
    activeType: 'height',
    fasting: false,
    isFemale: false,
    period: false,
    sports: [],
    note: '',
    noteLength: 0,
    saving: false
  },

  onLoad(options) {
    const editId = (options && options.id) || '';
    const date = options && options.date ? options.date : dateUtil.todayStr();
    const typeOptions = config.CHECKIN_TYPES.map(function (item) {
      return Object.assign({}, item, { desc: TYPE_DESC[item.key] || '' });
    });
    const sports = config.SPORTS.map(function (item) {
      return Object.assign({}, item, { active: false });
    });

    this.editId = editId;
    this.setData({
      date: date,
      maxDate: dateUtil.todayStr(),
      typeOptions: typeOptions,
      sports: sports
    });

    if (editId) {
      wx.setNavigationBarTitle({ title: '编辑打卡' });
      this.loadRecord(editId);
    }
    this.loadMembers();
  },

  // 编辑模式：按 id 回填表单
  loadRecord(id) {
    const that = this;
    api.getRecord(id).then(function (record) {
      const sports = that.data.sports.map(function (item) {
        return Object.assign({}, item, {
          active: Array.isArray(record.sports) && record.sports.indexOf(item.key) >= 0
        });
      });
      that.setData({
        memberId: record.memberId,
        date: record.date,
        activeType: record.type === 'fat' ? 'fat' : 'height',
        fasting: !!record.fasting,
        isFemale: isFemaleOf(that.data.members, record.memberId),
        period: !!record.period,
        sports: sports,
        note: record.note || '',
        noteLength: (record.note || '').length
      });
    }).catch(function (err) {
      wx.showToast({ title: (err && err.message) || '记录加载失败', icon: 'none' });
      setTimeout(function () {
        wx.navigateBack();
      }, 800);
    });
  },

  loadMembers() {
    const that = this;
    return api.listMembers().then(function (list) {
      const members = (list || []).map(function (item) {
        return Object.assign({}, item, {
          initial: (item.name || '?').charAt(0)
        });
      });
      const current = that.data.memberId;
      const exists = members.some(function (item) {
        return item._id === current;
      });
      const me = members.filter(function (item) {
        return item.isMe;
      })[0];
      // 编辑模式保留原打卡人；新增时优先当前微信号绑定的成员
      const nextMemberId = that.editId
        ? current
        : (exists ? current : (me ? me._id : (members.length ? members[0]._id : '')));
      that.setData({
        members: members,
        membersEmpty: members.length === 0,
        loadingMembers: false,
        memberId: nextMemberId,
        isFemale: isFemaleOf(members, nextMemberId),
        period: isFemaleOf(members, nextMemberId) ? that.data.period : false
      });
    }).catch(function (err) {
      that.setData({ loadingMembers: false });
      wx.showToast({ title: (err && err.message) || '成员加载失败', icon: 'none' });
    });
  },

  onMemberTap(event) {
    const id = event.currentTarget.dataset.id;
    const female = isFemaleOf(this.data.members, id);
    this.setData({
      memberId: id,
      isFemale: female,
      period: female ? this.data.period : false
    });
  },

  onDateChange(event) {
    this.setData({ date: event.detail.value });
  },

  onTypeTap(event) {
    const key = event.currentTarget.dataset.key;
    if (key === this.data.activeType) return;
    this.setData({
      activeType: key,
      fasting: key === 'fat' ? this.data.fasting : false
    });
  },

  onFastingChange(event) {
    this.setData({ fasting: event.detail.value });
  },

  onPeriodChange(event) {
    this.setData({ period: event.detail.value });
  },

  onSportTap(event) {
    const index = event.currentTarget.dataset.index;
    const item = this.data.sports[index];
    if (!item) return;
    const patch = {};
    patch['sports[' + index + '].active'] = !item.active;
    this.setData(patch);
  },

  onNoteInput(event) {
    const value = event.detail.value;
    this.setData({ note: value, noteLength: value.length });
  },

  onGoMembers() {
    wx.switchTab({ url: '/pages/checkin/members/members' });
  },

  onSave() {
    if (this.data.saving) return;

    let member = null;
    for (let i = 0; i < this.data.members.length; i++) {
      if (this.data.members[i]._id === this.data.memberId) {
        member = this.data.members[i];
        break;
      }
    }

    if (!member) {
      wx.showToast({ title: '请选择打卡人', icon: 'none' });
      return;
    }

    const sports = this.data.sports.filter(function (item) {
      return item.active;
    }).map(function (item) {
      return item.key;
    });

    const record = {
      memberId: member._id,
      memberName: member.name,
      date: this.data.date,
      ts: dateUtil.toTimestamp(this.data.date, '00:00'),
      type: this.data.activeType,
      fasting: this.data.activeType === 'fat' ? this.data.fasting : false,
      period: this.data.isFemale ? this.data.period : false,
      sports: sports,
      note: (this.data.note || '').trim()
    };

    const that = this;
    const isEdit = !!this.editId;
    this.setData({ saving: true });
    const request = isEdit
      ? api.updateRecord(this.editId, record)
      : api.addRecord(record);
    request.then(function () {
      wx.showToast({ title: isEdit ? '已保存' : '打卡成功', icon: 'success' });
      setTimeout(function () {
        wx.navigateBack();
      }, 600);
    }).catch(function (err) {
      that.setData({ saving: false });
      wx.showToast({ title: (err && err.message) || '保存失败', icon: 'none' });
    });
  }
});
