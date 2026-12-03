const api = require('../../../utils/api');
const dateUtil = require('../../../utils/date');
const config = require('../../../config');

function ageLabelOf(member) {
  if (member.birthday) return dateUtil.formatAge(member.birthday);
  if (member.age) return member.age + ' 岁';
  return '';
}

function bmiOf(member) {
  const height = Number(member.height);
  const weight = Number(member.weight);
  if (!height || !weight) return null;
  const meters = height / 100;
  return Math.round((weight / (meters * meters)) * 10) / 10;
}

function bmiLabel(bmi) {
  if (bmi === null) return '';
  if (bmi < 18.5) return '偏瘦';
  if (bmi < 24) return '正常';
  if (bmi < 28) return '偏胖';
  return '肥胖';
}

Page({
  data: {
    loading: true,
    error: '',
    members: [],
    total: 0,
    teamName: '我的队伍',
    teamMembers: 1,
    joinCode: '',
    codeInput: '',
    joining: false
  },

  onShow() {
    const that = this;
    // 先确保队伍就绪，再拉成员，避免首屏缺 teamId
    this.loadTeam().then(function () {
      that.loadMembers();
    });
  },

  loadTeam() {
    const that = this;
    return api.ensureTeam().then(function (team) {
      that.setData({
        teamName: (team && team.name) || '我的队伍',
        teamMembers: (team && team.memberCount) || 1,
        joinCode: (team && team.joinCode) || ''
      });
    }).catch(function () {
      // 队伍信息失败不阻塞成员列表
    });
  },

  onPullDownRefresh() {
    this.loadMembers(true);
  },

  loadMembers(fromPull) {
    const that = this;
    if (!fromPull) this.setData({ loading: true, error: '' });
    return api.listMembers().then(function (list) {
      const members = (list || []).map(function (item) {
        const bmi = bmiOf(item);
        const ageLabel = ageLabelOf(item);
        const genderLabel = item.gender === 'female' ? '女' : (item.gender === 'male' ? '男' : '');
        return Object.assign({}, item, {
          initial: (item.name || '?').charAt(0),
          genderLabel: genderLabel,
          ageLabel: ageLabel,
          bmi: bmi,
          bmiLabel: bmiLabel(bmi),
          meta: [genderLabel, ageLabel, item.height ? item.height + ' cm' : '', item.weight ? item.weight + ' kg' : '']
            .filter(function (text) {
              return !!text;
            })
            .join(' · ')
        });
      });
      that.setData({
        members: members,
        total: members.length,
        loading: false,
        error: ''
      });
      if (fromPull) wx.stopPullDownRefresh();
    }).catch(function (err) {
      that.setData({
        loading: false,
        error: (err && err.message) || '加载失败，请重试'
      });
      if (fromPull) wx.stopPullDownRefresh();
    });
  },

  onCodeInput(event) {
    this.setData({
      codeInput: String((event && event.detail && event.detail.value) || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6)
    });
  },

  onCopyCode() {
    const code = this.data.joinCode;
    if (!code) return;
    wx.setClipboardData({
      data: code,
      success: function () {
        wx.showToast({ title: '队伍码已复制', icon: 'none' });
      }
    });
  },

  onJoinByCode() {
    const that = this;
    const code = this.data.codeInput.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) {
      wx.showToast({ title: '请输入 6 位队伍码', icon: 'none' });
      return;
    }
    if (this.data.joining) return;
    this.setData({ joining: true });
    api.joinByCode(code).then(function (team) {
      that.setData({ joining: false, codeInput: '' });
      wx.showToast({ title: '已加入「' + ((team && team.name) || '队伍') + '」', icon: 'none' });
      return that.loadTeam().then(function () {
        return that.loadMembers();
      }).then(function () {
        setTimeout(function () {
          that.promptBindMe();
        }, 400);
      });
    }).catch(function (err) {
      that.setData({ joining: false });
      wx.showToast({ title: (err && err.message) || '加入失败', icon: 'none' });
    });
  },

  promptBindMe() {
    const that = this;
    const members = this.data.members || [];
    if (!members.length) return;
    const itemList = members.map(function (item, index) {
      return (index + 1) + '. ' + item.name + (item.isMe ? '（我）' : '');
    });
    if (itemList.length > 6) itemList.length = 6;
    wx.showActionSheet({
      itemList: itemList,
      success: function (res) {
        that.bindTo(members[res.tapIndex]);
      },
      fail: function () {}
    });
  },

  bindTo(member) {
    const that = this;
    if (!member || !member._id) return;
    api.bindMember(member._id).then(function () {
      wx.showToast({ title: '已将「' + member.name + '」设为我', icon: 'none' });
      return that.loadMembers();
    }).catch(function (err) {
      wx.showToast({ title: (err && err.message) || '绑定失败', icon: 'none' });
    });
  },

  onBindMeTap() {
    this.promptBindMe();
  },

  onAddTap() {
    wx.navigateTo({ url: '/pages/checkin/member-edit/member-edit' });
  },

  onMemberTap(event) {
    const id = event.currentTarget.dataset.id;
    wx.navigateTo({ url: '/pages/checkin/member-edit/member-edit?id=' + id });
  },

  onCurveTap(event) {
    const id = event.currentTarget.dataset.id;
    wx.navigateTo({ url: '/pages/checkin/growth/growth?id=' + id });
  },

  onMemberLongPress(event) {
    const id = event.currentTarget.dataset.id;
    const name = event.currentTarget.dataset.name;
    const that = this;
    wx.showModal({
      title: '删除成员',
      content: '确定将「' + name + '」从队伍中移除？已有打卡记录会保留。',
      confirmText: '删除',
      confirmColor: '#e5493a',
      success: function (res) {
        if (!res.confirm) return;
        api.removeMember(id).then(function () {
          wx.showToast({ title: '已删除', icon: 'success' });
          that.loadMembers();
        }).catch(function (err) {
          wx.showToast({ title: (err && err.message) || '删除失败', icon: 'none' });
        });
      }
    });
  },

  onRetry() {
    this.loadMembers();
  }
});
