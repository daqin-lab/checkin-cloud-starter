const api = require('../../../utils/api');
const dateUtil = require('../../../utils/date');

const COLOR_HEIGHT = '#4f7bff';
const COLOR_WEIGHT = '#ff8f4d';

function bmiOf(height, weight) {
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

// 累计变化：最早一次有效值 → 最新一次有效值
function deltaLabel(latest, first, unit) {
  if (latest === null || first === null || latest === first) return '';
  const diff = Math.round((latest - first) * 10) / 10;
  const sign = diff > 0 ? '+' : '';
  return sign + diff + unit;
}

// 全部有效体重记录（按日期正序，同一天按创建时间），累计减重以此为起点
function weightRecordsOf(asc) {
  return asc.map(function (item) {
    return {
      date: item.date,
      createdAt: item.createdAt || 0,
      value: Number(item.weight)
    };
  }).filter(function (item) {
    return isFinite(item.value) && item.value > 0;
  }).sort(function (a, b) {
    return a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt;
  });
}

// 体重周序列：
// 第一条是周一称的起始体重，单独保留为曲线起点（不并入周聚合）；
// 之后都是周五称的每周记录，按自然周归档，每周取最后一次。
function weeklyWeightPoints(records) {
  if (!records.length) return [];
  const points = [{
    date: records[0].date,
    value: records[0].value,
    baseline: true
  }];
  const byWeek = {};
  const weeks = [];
  records.slice(1).forEach(function (item) {
    const key = dateUtil.weekStart(item.date);
    if (!byWeek[key]) {
      byWeek[key] = { date: item.date, value: item.value };
      weeks.push(key);
    } else {
      byWeek[key].date = item.date;
      byWeek[key].value = item.value;
    }
  });
  weeks.sort();
  weeks.forEach(function (key) {
    points.push(byWeek[key]);
  });
  return points;
}

function signedText(diff, unit) {
  return (diff > 0 ? '+' : '') + diff + unit;
}

// 单值折线图绘制（canvas 2d）
function drawLine(ctx, w, h, dpr, points, color, unit) {
  ctx.clearRect(0, 0, w, h);
  const padL = 48 * dpr;
  const padR = 20 * dpr;
  const padT = 30 * dpr;
  const padB = 32 * dpr;
  const cw = w - padL - padR;
  const ch = h - padT - padB;
  if (cw <= 0 || ch <= 0) return;

  const values = points.map(function (p) { return p.value; });
  let min = Math.min.apply(null, values);
  let max = Math.max.apply(null, values);
  if (min === max) {
    min = min - Math.max(1, Math.abs(min) * 0.05);
    max = max + Math.max(1, Math.abs(max) * 0.05);
  } else {
    const span = max - min;
    min = min - span * 0.18;
    max = max + span * 0.18;
  }

  const xOf = function (i) {
    return points.length === 1 ? padL + cw / 2 : padL + (cw * i) / (points.length - 1);
  };
  const yOf = function (v) {
    return padT + ch * (1 - (v - min) / (max - min));
  };

  // 横向网格 + Y 轴刻度
  ctx.strokeStyle = '#eef1f7';
  ctx.fillStyle = '#9aa1b1';
  ctx.lineWidth = 1 * dpr;
  ctx.font = 10 * dpr + 'px sans-serif';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  for (let g = 0; g <= 3; g++) {
    const v = min + ((max - min) * g) / 3;
    const y = yOf(v);
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + cw, y);
    ctx.stroke();
    ctx.fillText(Math.round(v * 10) / 10 + '', padL - 6 * dpr, y);
  }

  // X 轴日期标签：点数 <= 6 时全部显示，更多时均匀取 6 个（含首尾）
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const n = points.length;
  const labelCount = Math.min(n, 6);
  const idxSet = {};
  for (let k = 0; k < labelCount; k++) {
    const i = labelCount === 1 ? 0 : Math.round((k * (n - 1)) / (labelCount - 1));
    idxSet[i] = true;
  }
  Object.keys(idxSet).forEach(function (k) {
    const i = Number(k);
    const label = String(points[i].date || '').slice(5).replace('-', '/');
    if (!label) return;
    const x = Math.min(Math.max(xOf(i), padL + 12 * dpr), padL + cw - 12 * dpr);
    ctx.fillText(label, x, padT + ch + 8 * dpr);
  });

  // 折线
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5 * dpr;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  points.forEach(function (p, i) {
    if (i === 0) ctx.moveTo(xOf(i), yOf(p.value));
    else ctx.lineTo(xOf(i), yOf(p.value));
  });
  ctx.stroke();

  // 数据点（周一初始体重用灰色实心点并标注「起始」）
  points.forEach(function (p, i) {
    ctx.beginPath();
    ctx.arc(xOf(i), yOf(p.value), 3.5 * dpr, 0, Math.PI * 2);
    ctx.fillStyle = p.baseline ? '#9aa1b1' : '#ffffff';
    ctx.fill();
    ctx.strokeStyle = p.baseline ? '#9aa1b1' : color;
    ctx.lineWidth = 2 * dpr;
    ctx.stroke();
    if (p.baseline) {
      ctx.fillStyle = '#9aa1b1';
      ctx.font = 9 * dpr + 'px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillText('起始', xOf(i), yOf(p.value) + 8 * dpr);
    }
  });

  // 最新值标注
  const last = points[points.length - 1];
  const lx = Math.min(xOf(n - 1), padL + cw - 4 * dpr);
  const ly = Math.max(yOf(last.value) - 14 * dpr, padT + 2 * dpr);
  ctx.fillStyle = color;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'bottom';
  ctx.font = ('bold ' + 11 * dpr) + 'px sans-serif';
  ctx.fillText(last.value + unit, lx + 14 * dpr, ly + 12 * dpr);
}

Page({
  data: {
    loading: true,
    error: '',
    members: [],
    memberId: '',
    // 摘要
    name: '',
    latestHeight: null,
    latestWeight: null,
    latestDate: '',
    bmi: null,
    bmiLabel: '',
    deltaHeight: '',
    weightWeekLabel: '',
    weekGain: false,
    lossLabel: '',
    lossGain: false,
    count: 0,
    hasHeight: false,
    hasWeight: false,
    // 历史（倒序展示）
    history: [],
    // 录入表单
    formDate: '',
    maxDate: '',
    formHeight: '',
    formWeight: '',
    saving: false
  },

  onLoad(options) {
    this.initialId = (options && options.id) || '';
    const today = dateUtil.todayStr();
    this.setData({ formDate: today, maxDate: today });
  },

  onShow() {
    const that = this;
    api.ensureTeam().catch(function () {
      return null;
    }).then(function () {
      that.loadAll();
    });
  },

  onPullDownRefresh() {
    this.loadAll(true);
  },

  loadAll(fromPull) {
    const that = this;
    if (!fromPull) this.setData({ loading: true, error: '' });
    return api.listMembers().then(function (list) {
      const members = (list || []).map(function (item) {
        return Object.assign({}, item, {
          initial: (item.name || '?').charAt(0)
        });
      });
      if (!members.length) {
        that.setData({ loading: false, members: [], count: 0, history: [] });
        return null;
      }
      let memberId = that.initialId || that.data.memberId;
      const exists = members.some(function (item) {
        return item._id === memberId;
      });
      if (!exists) memberId = members[0]._id;
      that.initialId = '';
      that.setData({ members: members, memberId: memberId, loading: false, error: '' });
      return that.loadRecords();
    }).then(function () {
      if (fromPull) wx.stopPullDownRefresh();
    }).catch(function (err) {
      that.setData({ loading: false, error: (err && err.message) || '加载失败，请重试' });
      if (fromPull) wx.stopPullDownRefresh();
    });
  },

  loadRecords() {
    const that = this;
    const memberId = this.data.memberId;
    const member = this.data.members.filter(function (item) {
      return item._id === memberId;
    })[0];
    // 拉取全队数据，再按 memberId 或 memberName 过滤：
    // 迁移后旧记录的 memberId 可能不是当前 _id，按姓名兜底才不会漏
    return api.listMeasurements().then(function (allList) {
      const asc = (allList || []).filter(function (item) {
        if (!item) return false;
        if (item.memberId === memberId) return true;
        return !!member && !!item.memberName && item.memberName === member.name;
      });
      const desc = asc.slice().reverse();
      const last = desc[0] || null;
      // 身高按每次记录；体重按周聚合（每周取最后一次测量）
      const heightPoints = asc.filter(function (item) {
        const value = Number(item.height);
        return isFinite(value) && value > 0;
      }).map(function (item) {
        return { date: item.date, value: Number(item.height) };
      });
      const weightRecords = weightRecordsOf(asc);
      const weightPoints = weeklyWeightPoints(weightRecords);
      const firstHeight = heightPoints.length ? heightPoints[0].value : null;
      const latestHeight = heightPoints.length ? heightPoints[heightPoints.length - 1].value : null;
      // 累计变化用真实的首末次测量值，不能用按周聚合后的点（会丢掉首周内的变化）
      const firstWeight = weightRecords.length ? weightRecords[0].value : null;
      const latestWeight = weightRecords.length ? weightRecords[weightRecords.length - 1].value : null;
      const bmi = bmiOf(latestHeight, latestWeight);

      // 体重：本周 vs 上一周（缺周时用「较上次」，无本周数据用「最近一周」）
      let weightWeekLabel = '';
      let weekGain = false;
      if (weightPoints.length >= 2) {
        const cur = weightPoints[weightPoints.length - 1];
        const prev = weightPoints[weightPoints.length - 2];
        const diff = Math.round((cur.value - prev.value) * 10) / 10;
        if (diff !== 0) {
          weekGain = diff > 0;
          weightWeekLabel = (prev.baseline ? '较初始 ' : '') + signedText(diff, 'kg');
        }
      }

      // 名字旁：从最开始到最新的累计减重（1kg = 2斤）
      let lossLabel = '';
      let lossGain = false;
      if (firstWeight !== null && latestWeight !== null) {
        const lostKg = firstWeight - latestWeight;
        const jin = Math.round(Math.abs(lostKg) * 2 * 10) / 10;
        if (jin >= 0.1) {
          lossGain = lostKg < 0;
          lossLabel = (lossGain ? '累计增重 ' : '累计减重 ') + jin + ' 斤';
        }
      }

      that.setData({
        name: member ? member.name : '',
        latestHeight: latestHeight,
        latestWeight: latestWeight,
        latestDate: last ? dateUtil.friendlyLabel(last.date) : '',
        bmi: bmi,
        bmiLabel: bmiLabel(bmi),
        deltaHeight: deltaLabel(latestHeight, firstHeight, 'cm'),
        weightWeekLabel: weightWeekLabel,
        weekGain: weekGain,
        lossLabel: lossLabel,
        lossGain: lossGain,
        count: asc.length,
        hasHeight: heightPoints.length > 0,
        hasWeight: weightPoints.length > 0,
        history: desc.map(function (item) {
          return Object.assign({}, item, {
            dateLabel: dateUtil.friendlyLabel(item.date)
          });
        })
      }, function () {
        // wx:if 的 canvas 挂载完成后再绘制
        that.drawCharts(heightPoints, weightPoints);
      });
    });
  },

  drawCharts(heightPoints, weightPoints, retry) {
    const that = this;
    if (!heightPoints.length && !weightPoints.length) return;
    const dpr = (wx.getWindowInfo && wx.getWindowInfo().pixelRatio) ||
      (wx.getSystemInfoSync && wx.getSystemInfoSync().pixelRatio) || 2;

    const query = this.createSelectorQuery();
    if (heightPoints.length) query.select('#chartHeight').fields({ node: true, size: true });
    if (weightPoints.length) query.select('#chartWeight').fields({ node: true, size: true });
    query.exec(function (res) {
      const list = res || [];
      let idx = 0;
      const heightBox = heightPoints.length ? list[idx++] : null;
      const weightBox = weightPoints.length ? list[idx] : null;
      const ready = (!heightPoints.length || (heightBox && heightBox.node && heightBox.width)) &&
        (!weightPoints.length || (weightBox && weightBox.node && weightBox.width));
      if (!ready) {
        // wx:if 的 canvas 可能还没挂载完成，延迟重试一次
        if (!retry) setTimeout(function () {
          that.drawCharts(heightPoints, weightPoints, true);
        }, 150);
        return;
      }

      // drawLine 内按设备像素绘制，画布缓冲区与传入宽高都要乘 dpr
      [[heightBox, heightPoints, COLOR_HEIGHT, 'cm'], [weightBox, weightPoints, COLOR_WEIGHT, 'kg']]
        .forEach(function (item) {
          const box = item[0];
          if (!box || !box.node) return;
          const canvas = box.node;
          canvas.width = Math.round(box.width * dpr);
          canvas.height = Math.round(box.height * dpr);
          const ctx = canvas.getContext('2d');
          drawLine(ctx, canvas.width, canvas.height, dpr, item[1], item[2], item[3]);
        });
    });
  },

  onMemberTap(event) {
    const id = event.currentTarget.dataset.id;
    if (!id || id === this.data.memberId) return;
    this.setData({ memberId: id });
    this.loadRecords();
  },

  onDateChange(event) {
    this.setData({ formDate: event.detail.value });
  },

  onHeightInput(event) {
    this.setData({ formHeight: event.detail.value });
  },

  onWeightInput(event) {
    this.setData({ formWeight: event.detail.value });
  },

  onSave() {
    if (this.data.saving) return;
    const height = parseFloat(this.data.formHeight);
    const weight = parseFloat(this.data.formWeight);
    const member = this.data.members.filter(function (item) {
      return item._id === this.data.memberId;
    }.bind(this))[0];
    if (!member) {
      wx.showToast({ title: '请选择成员', icon: 'none' });
      return;
    }
    const that = this;
    this.setData({ saving: true });
    api.addMeasurement({
      memberId: member._id,
      memberName: member.name,
      date: this.data.formDate,
      height: height,
      weight: weight
    }).then(function () {
      // 同步成员最新身高体重，组队页与 BMI 联动
      const patch = { _id: member._id };
      if (!isNaN(height)) patch.height = Math.round(height * 10) / 10;
      if (!isNaN(weight)) patch.weight = Math.round(weight * 10) / 10;
      return api.saveMember(patch);
    }).then(function () {
      wx.showToast({ title: '已记录', icon: 'success' });
      that.setData({ formHeight: '', formWeight: '', saving: false });
      return that.loadRecords();
    }).catch(function (err) {
      that.setData({ saving: false });
      wx.showToast({ title: (err && err.message) || '保存失败', icon: 'none' });
    });
  },

  onRecordTap(event) {
    const id = event.currentTarget.dataset.id;
    const that = this;
    wx.showActionSheet({
      itemList: ['删除这条记录'],
      itemColor: '#e5493a',
      success: function (res) {
        if (res.tapIndex !== 0) return;
        api.removeMeasurement(id).then(function () {
          wx.showToast({ title: '已删除', icon: 'success' });
          that.loadRecords();
        }).catch(function (err) {
          wx.showToast({ title: (err && err.message) || '删除失败', icon: 'none' });
        });
      }
    });
  },

  onGoMembers() {
    wx.switchTab({ url: '/pages/checkin/members/members' });
  },

  onRetry() {
    this.loadAll();
  }
});
