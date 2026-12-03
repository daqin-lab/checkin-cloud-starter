const api = require('../../../utils/api');
const dateUtil = require('../../../utils/date');

function memberNamesOf(goal) {
  if (Array.isArray(goal.memberNames) && goal.memberNames.length) {
    return goal.memberNames;
  }
  if (goal.memberName) return [goal.memberName];
  return ['成员'];
}

function decorateGoal(goal) {
  const days = dateUtil.daysUntil(goal.targetDate);
  let countdown;
  if (goal.achieved) {
    countdown = '已达成';
  } else if (days > 0) {
    countdown = '还剩 ' + days + ' 天';
  } else if (days === 0) {
    countdown = '今天到期';
  } else {
    countdown = '已过期 ' + -days + ' 天';
  }

  const names = memberNamesOf(goal);
  return Object.assign({}, goal, {
    initial: (names[0] || '?').charAt(0),
    memberLabel: names.join('、'),
    memberCount: names.length,
    countdown: countdown,
    dateLabel: dateUtil.longLabel(goal.targetDate),
    isDone: !!goal.achieved,
    isOverdue: !goal.achieved && days < 0
  });
}

function sortGoals(list) {
  return list.slice().sort(function (a, b) {
    const doneA = !!a.achieved;
    const doneB = !!b.achieved;
    if (doneA !== doneB) return doneA ? 1 : -1;
    if (a.targetDate === b.targetDate) return 0;
    return a.targetDate < b.targetDate ? -1 : 1;
  });
}

Page({
  data: {
    loading: true,
    error: '',
    goals: [],
    total: 0,
    doneCount: 0
  },

  onShow() {
    const that = this;
    api.ensureTeam().catch(function () {
      return null;
    }).then(function () {
      that.loadGoals();
    });
  },

  onPullDownRefresh() {
    this.loadGoals(true);
  },

  loadGoals(fromPull) {
    const that = this;
    if (!fromPull) this.setData({ loading: true, error: '' });
    return api.listGoals().then(function (list) {
      const goals = sortGoals(list || []).map(decorateGoal);
      const doneCount = goals.filter(function (item) {
        return item.isDone;
      }).length;
      that.setData({
        goals: goals,
        total: goals.length,
        doneCount: doneCount,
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

  onAddTap() {
    wx.navigateTo({ url: '/pages/checkin/goal-edit/goal-edit' });
  },

  onGoalTap(event) {
    const id = event.currentTarget.dataset.id;
    wx.navigateTo({ url: '/pages/checkin/goal-edit/goal-edit?id=' + id });
  },

  onGoalLongPress(event) {
    const id = event.currentTarget.dataset.id;
    const goal = this.data.goals.filter(function (item) {
      return item._id === id;
    })[0];
    if (!goal) return;

    const that = this;
    const items = [goal.isDone ? '标记为未达成' : '庆祝一下，标记为已达成', '删除目标'];
    wx.showActionSheet({
      itemList: items,
      success: function (res) {
        if (res.tapIndex === 0) {
          that.toggleAchieved(goal, !goal.isDone);
        } else if (res.tapIndex === 1) {
          that.confirmRemove(goal);
        }
      }
    });
  },

  toggleAchieved(goal, achieved) {
    const that = this;
    api.saveGoal({
      _id: goal._id,
      memberIds: Array.isArray(goal.memberIds) ? goal.memberIds : [],
      memberNames: memberNamesOf(goal),
      title: goal.title,
      targetDate: goal.targetDate,
      reward: goal.reward,
      achieved: achieved
    }).then(function () {
      if (achieved) {
        wx.showToast({ title: '🎉 目标达成！', icon: 'none' });
      } else {
        wx.showToast({ title: '已改回未达成', icon: 'none' });
      }
      that.loadGoals();
    }).catch(function (err) {
      wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' });
    });
  },

  confirmRemove(goal) {
    const that = this;
    wx.showModal({
      title: '删除目标',
      content: '确定删除「' + (goal.title || '') + '」？',
      confirmText: '删除',
      confirmColor: '#e5493a',
      success: function (res) {
        if (!res.confirm) return;
        api.removeGoal(goal._id).then(function () {
          wx.showToast({ title: '已删除', icon: 'success' });
          that.loadGoals();
        }).catch(function (err) {
          wx.showToast({ title: (err && err.message) || '删除失败', icon: 'none' });
        });
      }
    });
  },

  onRetry() {
    this.loadGoals();
  }
});
