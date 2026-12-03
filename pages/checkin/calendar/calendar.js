const api = require('../../../utils/api');
const dateUtil = require('../../../utils/date');
const config = require('../../../config');

// 日历标记点配色：按成员顺序取色，保证同一成员在各月颜色一致
const DOT_COLORS = ['#2f6bff', '#ff7a45', '#2fae63', '#9b51e0', '#12b5b0', '#f2618c', '#f2b01e'];
const DOT_FALLBACK_COLOR = '#c3c9d6';
const MAX_DOTS = 4;

// 每日鼓励语：按当天日期取一句，同一天固定、每天自动更换
const CHEER_QUOTES = [
  '今天多走一步，离目标就更近一点。',
  '坚持打卡的你，已经在悄悄变好。',
  '每一次流汗，都是长高和变瘦的伏笔。',
  '别急，身体正在按它自己的节奏努力。',
  '今天的自律，是明天照镜子时的惊喜。',
  '追高减脂没有捷径，但有你坚持的痕迹。',
  '再坚持一下，变化正在路上等你。',
  '自律不是苦役，是送给未来自己的礼物。',
  '少一点犹豫，多一点行动，今天也要加油。',
  '你流的每一滴汗，都会变成想要的模样。',
  '进步也许很慢，但从不会辜负认真的人。',
  '和昨天的自己比，哪怕只好一点点。',
  '三餐有度、运动有时，好状态慢慢就来。',
  '最难的那一步，往往就是蜕变开始的地方。',
  '今天也要好好吃饭、好好运动、好好爱自己。',
  '每一次坚持，都是在为想要的样子投票。',
  '不必完美，只要今天比昨天多坚持一分钟。',
  '身体会记得你的努力，时间会给你答案。',
  '把注意力放在当下的每一步，结果自然来。',
  '打卡不是为了给人看，是为了不负自己。',
  '小小的改变叠加起来，就是大大的不同。',
  '累了就慢一点，但别停下前进的脚步。',
  '你好好努力，剩下的交给时间和新陈代谢。',
  '今天动起来，明天你会感谢此刻的自己。'
];

function dailyQuote(date) {
  const dayIndex = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
  return CHEER_QUOTES[dayIndex % CHEER_QUOTES.length];
}

// 打卡第 n 周：从首次打卡所在自然周（周一起）算起
function checkinWeekOf(records) {
  const dates = (records || [])
    .map(function (item) { return item && item.date; })
    .filter(Boolean)
    .sort();
  if (!dates.length) return 1;
  const firstWeek = dateUtil.parseDateStr(dateUtil.weekStart(dates[0]));
  const todayWeek = dateUtil.parseDateStr(dateUtil.weekStart(dateUtil.todayStr()));
  const weeks = Math.round((todayWeek.getTime() - firstWeek.getTime()) / (86400000 * 7));
  return Math.max(1, weeks + 1);
}

function decorateRecord(record) {
  const type = config.TYPE_MAP[record.type] || config.CHECKIN_TYPES[0];
  const sports = Array.isArray(record.sports) ? record.sports : [];
  const sportNames = sports.map(function (key) {
    return config.SPORT_MAP[key] || key;
  });
  return Object.assign({}, record, {
    typeLabel: type.label,
    typeClass: record.type === 'fat' ? 'tag-fat' : 'tag-height',
    initial: (record.memberName || '?').charAt(0),
    sportLabel: sportNames.length ? sportNames.join(' · ') : '未记录运动'
  });
}

Page({
  data: {
    loading: true,
    error: '',
    weekLabels: dateUtil.WEEK_LABELS,
    monthTitle: '',
    cells: [],
    filterChips: [],
    filterId: 'all',
    selectedDate: '',
    selectedLabel: '',
    records: [],
    monthDays: 0,
    monthCount: 0,
    totalDays: 0,
    dailyQuote: '',
    checkinWeek: 1,
    hasMembers: false
  },

  onLoad() {
    const today = dateUtil.todayStr();
    const d = dateUtil.parseDateStr(today);
    this.year = d.getFullYear();
    this.month = d.getMonth() + 1;
    this.selectedDate = today;
    this.monthRecords = [];
    this.updateDailyQuote();
  },

  onShow() {
    this.updateDailyQuote();
    const that = this;
    api.ensureTeam().catch(function () {
      return null;
    }).then(function () {
      return that.refresh();
    });
  },

  onPullDownRefresh() {
    this.updateDailyQuote();
    this.refresh(true);
  },

  updateDailyQuote() {
    this.setData({ dailyQuote: dailyQuote(new Date()) });
  },

  refresh(fromPull) {
    const done = function () {
      if (fromPull) wx.stopPullDownRefresh();
    };
    return this.loadMembers()
      .then(() => this.loadMonth())
      .then(done)
      .catch(function (err) {
        done();
        console.error('[index] refresh failed', err);
      });
  },

  loadMembers() {
    const that = this;
    return api.listMembers().then(function (list) {
      const memberColors = {};
      const colorByName = {};
      const members = (list || []).map(function (item, index) {
        const color = DOT_COLORS[index % DOT_COLORS.length];
        memberColors[item._id] = color;
        if (item.name) colorByName[item.name] = color;
        return Object.assign({}, item, {
          initial: (item.name || '?').charAt(0),
          dotColor: color
        });
      });
      that.memberColors = memberColors;
      that.colorByName = colorByName;
      const chips = [{ id: 'all', name: '全部', color: '' }].concat(
        members.map(function (item) {
          return { id: item._id, name: item.name, color: item.dotColor };
        })
      );
      let filterId = that.data.filterId;
      const stillValid = filterId === 'all' || members.some(function (item) {
        return item._id === filterId;
      });
      if (!stillValid) filterId = 'all';
      that.setData({
        filterChips: chips,
        filterId: filterId,
        hasMembers: members.length > 0
      });
    });
  },

  loadMonth() {
    const that = this;
    const range = dateUtil.monthRange(this.year, this.month);
    this.setData({ loading: true, error: '' });
    return api.listRecords(range).then(function (list) {
      that.monthRecords = list || [];
      // 全量记录只取去重日期数，用于顶部「总打卡天数」
      return api.listRecords();
    }).then(function (all) {
      that.allRecords = all || [];
      that.setData({ loading: false });
      that.render();
    }).catch(function (err) {
      that.monthRecords = [];
      that.allRecords = [];
      that.setData({
        loading: false,
        error: (err && err.message) || '加载失败，请重试'
      });
      that.render();
    });
  },

  render() {
    const filterId = this.data.filterId;
    const memberColors = this.memberColors || {};
    const colorByName = this.colorByName || {};
    const nameToId = {};
    (this.data.filterChips || []).forEach(function (chip) {
      if (chip.id !== 'all' && chip.name) nameToId[chip.name] = chip.id;
    });
    // 迁移后记录里的 memberId 可能是旧 _id，按姓名映射回当前成员
    const resolveId = function (item) {
      if (!item) return 'unknown';
      if (item.memberId && memberColors[item.memberId]) return item.memberId;
      if (item.memberName && nameToId[item.memberName]) return nameToId[item.memberName];
      return item.memberId || item.memberName || 'unknown';
    };
    const visible = filterId === 'all'
      ? this.monthRecords
      : this.monthRecords.filter(function (item) {
        return resolveId(item) === filterId;
      });

    const counts = {};
    // 同一天按成员去重，一个成员一个标记点
    const dateMembers = {};
    visible.forEach(function (item) {
      if (!item.date) return;
      counts[item.date] = (counts[item.date] || 0) + 1;
      const list = dateMembers[item.date] || (dateMembers[item.date] = []);
      const key = resolveId(item);
      if (list.indexOf(key) === -1) list.push(key);
    });

    const month = dateUtil.buildMonth(this.year, this.month);
    const selectedDate = this.selectedDate;
    const cells = month.cells.map(function (cell) {
      if (cell.empty) return cell;
      const ids = (dateMembers[cell.dateStr] || []).slice();
      const dots = ids.slice(0, MAX_DOTS).map(function (id) {
        return {
          key: id,
          color: memberColors[id] || colorByName[id] || DOT_FALLBACK_COLOR
        };
      });
      return Object.assign({}, cell, {
        count: counts[cell.dateStr] || 0,
        dots: dots,
        moreCount: ids.length > MAX_DOTS ? ids.length - MAX_DOTS : 0,
        selected: cell.dateStr === selectedDate
      });
    });

    const records = visible
      .filter(function (item) {
        return item.date === selectedDate;
      })
      .map(decorateRecord);

    let monthCount = 0;
    Object.keys(counts).forEach(function (key) {
      monthCount += counts[key];
    });

    // 总打卡天数跟随当前成员筛选（全部记录去重日期）
    const source = this.allRecords || this.monthRecords;
    const totalSet = {};
    source.forEach(function (item) {
      if (filterId !== 'all' && resolveId(item) !== filterId) return;
      if (item && item.date) totalSet[item.date] = true;
    });
    const totalDays = Object.keys(totalSet).length;

    this.setData({
      monthTitle: month.title,
      cells: cells,
      records: records,
      selectedDate: selectedDate,
      selectedLabel: dateUtil.friendlyLabel(selectedDate),
      monthDays: Object.keys(counts).length,
      monthCount: monthCount,
      totalDays: totalDays,
      checkinWeek: checkinWeekOf(this.allRecords || this.monthRecords)
    });
  },

  changeMonth(delta) {
    const next = dateUtil.shiftMonth(this.year, this.month, delta);
    this.year = next.year;
    this.month = next.month;
    const today = dateUtil.todayStr();
    const d = dateUtil.parseDateStr(today);
    if (d.getFullYear() === this.year && d.getMonth() + 1 === this.month) {
      this.selectedDate = today;
    } else {
      this.selectedDate = this.year + '-' + dateUtil.pad2(this.month) + '-01';
    }
    this.loadMonth();
  },

  onPrevMonth() {
    this.changeMonth(-1);
  },

  onNextMonth() {
    this.changeMonth(1);
  },

  onBackToday() {
    const today = dateUtil.todayStr();
    const d = dateUtil.parseDateStr(today);
    this.year = d.getFullYear();
    this.month = d.getMonth() + 1;
    this.selectedDate = today;
    this.loadMonth();
  },

  onSelectDate(event) {
    const date = event.currentTarget.dataset.date;
    if (!date) return;
    this.selectedDate = date;
    this.render();
  },

  onFilterTap(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || id === this.data.filterId) return;
    this.setData({ filterId: id });
    this.render();
  },

  onAddTap() {
    if (!this.data.hasMembers) {
      wx.showModal({
        title: '先添加成员',
        content: '打卡前需要至少一位成员，现在去组队添加吗？',
        confirmText: '去添加',
        success: function (res) {
          if (res.confirm) wx.switchTab({ url: '/pages/checkin/members/members' });
        }
      });
      return;
    }
    wx.navigateTo({ url: '/pages/checkin/record/record?date=' + this.selectedDate });
  },

  onGoMembers() {
    wx.switchTab({ url: '/pages/checkin/members/members' });
  },

  onRecordTap(event) {
    const id = event.currentTarget.dataset.id;
    const that = this;
    wx.showActionSheet({
      itemList: ['编辑这条打卡', '删除这条打卡'],
      itemColor: '#323233',
      success: function (res) {
        if (res.tapIndex === 0) {
          wx.navigateTo({ url: '/pages/checkin/record/record?id=' + id });
          return;
        }
        if (res.tapIndex !== 1) return;
        wx.showModal({
          title: '确认删除',
          content: '删除后不可恢复，确定删除这条打卡记录？',
          confirmColor: '#e5493a',
          success: function (modal) {
            if (!modal.confirm) return;
            api.removeRecord(id).then(function () {
              wx.showToast({ title: '已删除', icon: 'success' });
              that.loadMonth();
            }).catch(function (err) {
              wx.showToast({ title: (err && err.message) || '删除失败', icon: 'none' });
            });
          }
        });
      }
    });
  },

  onRetry() {
    this.refresh();
  }
});
