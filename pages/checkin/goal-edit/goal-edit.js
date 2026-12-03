const api = require('../../../utils/api');
const dateUtil = require('../../../utils/date');

Page({
  data: {
    id: '',
    isEdit: false,
    loading: false,
    saving: false,
    loadingMembers: true,
    memberChips: [],
    membersEmpty: false,
    selectedCount: 0,
    form: {
      title: '',
      targetDate: '',
      reward: ''
    },
    dateLabel: '',
    errors: {}
  },

  onLoad(options) {
    const id = options && options.id ? options.id : '';
    this.achieved = false;
    this.setData({
      id: id,
      isEdit: !!id,
      maxToday: dateUtil.todayStr()
    });
    if (id) wx.setNavigationBarTitle({ title: '编辑目标' });

    const that = this;
    this.loadMembers().then(function () {
      if (id) that.loadGoal(id);
    });
  },

  loadMembers() {
    const that = this;
    return api.listMembers().then(function (list) {
      const chips = (list || []).map(function (item) {
        return {
          _id: item._id,
          name: item.name || '',
          initial: (item.name || '?').charAt(0),
          selected: false
        };
      });
      that.setData({
        memberChips: chips,
        membersEmpty: chips.length === 0,
        loadingMembers: false
      });
    }).catch(function (err) {
      that.setData({ loadingMembers: false });
      wx.showToast({ title: (err && err.message) || '成员加载失败', icon: 'none' });
    });
  },

  loadGoal(id) {
    const that = this;
    this.setData({ loading: true });
    api.listGoals().then(function (list) {
      const target = (list || []).filter(function (item) {
        return item._id === id;
      })[0];
      if (!target) {
        wx.showToast({ title: '目标不存在', icon: 'none' });
        that.setData({ loading: false });
        return;
      }
      that.achieved = !!target.achieved;

      const memberIds = Array.isArray(target.memberIds) && target.memberIds.length
        ? target.memberIds
        : (target.memberId ? [target.memberId] : []);
      const patch = {
        loading: false,
        form: {
          title: target.title || '',
          targetDate: target.targetDate || '',
          reward: target.reward || ''
        },
        dateLabel: dateUtil.longLabel(target.targetDate)
      };
      const chips = that.data.memberChips.map(function (chip) {
        return Object.assign({}, chip, {
          selected: memberIds.indexOf(chip._id) > -1
        });
      });
      patch.memberChips = chips;
      patch.selectedCount = chips.filter(function (chip) {
        return chip.selected;
      }).length;
      that.setData(patch);
    }).catch(function (err) {
      that.setData({ loading: false });
      wx.showToast({ title: (err && err.message) || '加载失败', icon: 'none' });
    });
  },

  onMemberTap(event) {
    const index = event.currentTarget.dataset.index;
    const chip = this.data.memberChips[index];
    if (!chip) return;
    const patch = {};
    patch['memberChips[' + index + '].selected'] = !chip.selected;
    patch.errors = {};
    this.setData(patch);
    this.setData({
      selectedCount: this.data.memberChips.filter(function (item) {
        return item.selected;
      }).length
    });
  },

  onTitleInput(event) {
    this.setData({ 'form.title': event.detail.value, 'errors.title': '' });
  },

  onDateChange(event) {
    const date = event.detail.value;
    this.setData({
      'form.targetDate': date,
      dateLabel: dateUtil.longLabel(date),
      'errors.targetDate': ''
    });
  },

  onRewardInput(event) {
    this.setData({ 'form.reward': event.detail.value });
  },

  onGoMembers() {
    wx.switchTab({ url: '/pages/checkin/members/members' });
  },

  getSelected() {
    const ids = [];
    const names = [];
    this.data.memberChips.forEach(function (chip) {
      if (chip.selected) {
        ids.push(chip._id);
        names.push(chip.name);
      }
    });
    return { ids: ids, names: names };
  },

  validate() {
    const form = this.data.form;
    const errors = {};
    const selected = this.getSelected();

    if (!selected.ids.length) errors.memberId = '请至少选择一位目标成员';

    const title = (form.title || '').trim();
    if (!title) errors.title = '请填写目标内容';
    else if (title.length > 60) errors.title = '目标内容最多 60 字';

    if (!form.targetDate) errors.targetDate = '请选择目标日期';

    this.setData({ errors: errors });
    return Object.keys(errors).length === 0;
  },

  onSave() {
    if (this.data.saving) return;
    if (!this.validate()) {
      wx.showToast({ title: '请检查填写内容', icon: 'none' });
      return;
    }

    const selected = this.getSelected();
    const goal = {
      memberIds: selected.ids,
      memberNames: selected.names,
      title: (this.data.form.title || '').trim(),
      targetDate: this.data.form.targetDate,
      reward: (this.data.form.reward || '').trim(),
      achieved: this.achieved
    };
    if (this.data.id) goal._id = this.data.id;

    const that = this;
    this.setData({ saving: true });
    api.saveGoal(goal).then(function () {
      wx.showToast({ title: '已保存', icon: 'success' });
      setTimeout(function () {
        wx.navigateBack();
      }, 500);
    }).catch(function (err) {
      that.setData({ saving: false });
      wx.showToast({ title: (err && err.message) || '保存失败', icon: 'none' });
    });
  },

  onDelete() {
    const that = this;
    wx.showModal({
      title: '删除目标',
      content: '确定删除这个目标？',
      confirmText: '删除',
      confirmColor: '#e5493a',
      success: function (res) {
        if (!res.confirm) return;
        api.removeGoal(that.data.id).then(function () {
          wx.showToast({ title: '已删除', icon: 'success' });
          setTimeout(function () {
            wx.navigateBack();
          }, 500);
        }).catch(function (err) {
          wx.showToast({ title: (err && err.message) || '删除失败', icon: 'none' });
        });
      }
    });
  }
});
