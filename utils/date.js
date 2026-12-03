const WEEK_LABELS = ['日', '一', '二', '三', '四', '五', '六'];

function pad2(n) {
  return n < 10 ? '0' + n : '' + n;
}

function toDateStr(date) {
  return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
}

function todayStr() {
  return toDateStr(new Date());
}

function nowTimeStr() {
  const now = new Date();
  return pad2(now.getHours()) + ':' + pad2(now.getMinutes());
}

// 'YYYY-MM-DD' -> Date（避免 iOS 对横线格式解析异常）
function parseDateStr(value) {
  const parts = String(value || '').split('-');
  const year = Number(parts[0]) || 1970;
  const month = Number(parts[1]) || 1;
  const day = Number(parts[2]) || 1;
  return new Date(year, month - 1, day);
}

function toTimestamp(dateStr, timeStr) {
  const d = parseDateStr(dateStr);
  const parts = String(timeStr || '00:00').split(':');
  const hour = Number(parts[0]) || 0;
  const minute = Number(parts[1]) || 0;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, minute, 0).getTime();
}

// 日历网格：前置空格 + 当月日期
function buildMonth(year, month) {
  const firstDay = new Date(year, month - 1, 1);
  const startWeekday = firstDay.getDay();
  const daysInMonth = new Date(year, month, 0).getDate();
  const today = todayStr();
  const cells = [];

  for (let i = 0; i < startWeekday; i++) {
    cells.push({ key: 'blank_' + i, empty: true });
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = year + '-' + pad2(month) + '-' + pad2(day);
    const weekday = (startWeekday + day - 1) % 7;
    cells.push({
      key: dateStr,
      empty: false,
      day: day,
      dateStr: dateStr,
      isToday: dateStr === today,
      weekend: weekday === 0 || weekday === 6
    });
  }

  return {
    title: year + '年' + month + '月',
    cells: cells
  };
}

function monthRange(year, month) {
  return {
    start: year + '-' + pad2(month) + '-01',
    end: year + '-' + pad2(month) + '-' + pad2(new Date(year, month, 0).getDate())
  };
}

function shiftMonth(year, month, delta) {
  const base = new Date(year, month - 1 + delta, 1);
  return { year: base.getFullYear(), month: base.getMonth() + 1 };
}

function friendlyLabel(dateStr) {
  const d = parseDateStr(dateStr);
  return (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + WEEK_LABELS[d.getDay()];
}

// 'YYYY-MM-DD' -> 所在自然周的周一（周一为一周起点）
function weekStart(dateStr) {
  const d = parseDateStr(dateStr);
  const weekday = d.getDay() || 7;
  d.setDate(d.getDate() - (weekday - 1));
  return toDateStr(d);
}

// 由出生日期计算实际年龄（按满月进位，跨年自动修正）
function calcAgeParts(birthday, refDate) {
  if (!birthday) return { years: 0, months: 0 };
  const birth = parseDateStr(birthday);
  const now = refDate || new Date();
  let years = now.getFullYear() - birth.getFullYear();
  let months = now.getMonth() - birth.getMonth();
  if (now.getDate() < birth.getDate()) months -= 1;
  if (months < 0) {
    years -= 1;
    months += 12;
  }
  if (years < 0) return { years: 0, months: 0 };
  return { years: years, months: months };
}

function ageNumber(birthday, refDate) {
  return calcAgeParts(birthday, refDate).years;
}

function formatAge(birthday, refDate) {
  if (!birthday) return '';
  const parts = calcAgeParts(birthday, refDate);
  if (parts.years <= 0) return parts.months + ' 个月';
  return parts.years + ' 岁' + (parts.months ? ' ' + parts.months + ' 个月' : '');
}

// 目标日期距今天的天数（按自然日，负数表示已过期）
function daysUntil(dateStr, refDate) {
  if (!dateStr) return 0;
  const target = parseDateStr(dateStr);
  const now = refDate || new Date();
  const a = new Date(target.getFullYear(), target.getMonth(), target.getDate());
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((a.getTime() - b.getTime()) / 86400000);
}

// 带年份的完整日期文案，当年省略年份：2027年1月1日 周五 / 3月8日 周日
function longLabel(dateStr) {
  if (!dateStr) return '';
  const d = parseDateStr(dateStr);
  const yearPrefix = d.getFullYear() === new Date().getFullYear() ? '' : d.getFullYear() + '年';
  return yearPrefix + (d.getMonth() + 1) + '月' + d.getDate() + '日 周' + WEEK_LABELS[d.getDay()];
}

module.exports = {
  WEEK_LABELS: WEEK_LABELS,
  pad2: pad2,
  toDateStr: toDateStr,
  todayStr: todayStr,
  nowTimeStr: nowTimeStr,
  parseDateStr: parseDateStr,
  toTimestamp: toTimestamp,
  buildMonth: buildMonth,
  monthRange: monthRange,
  shiftMonth: shiftMonth,
  friendlyLabel: friendlyLabel,
  weekStart: weekStart,
  calcAgeParts: calcAgeParts,
  ageNumber: ageNumber,
  daysUntil: daysUntil,
  longLabel: longLabel,
  formatAge: formatAge
};
