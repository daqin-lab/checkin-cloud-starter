// 微信云开发环境 ID（示例仓库已脱敏，请填入你自己的环境 ID）
// 留空 = 本地存储模式（数据只存本机，导入即可体验）；填写后自动切换为云开发模式（多端同步）
// 获取方式：微信开发者工具 → 云开发控制台 → 环境 ID
const CLOUD_ENV_ID = '';

// 性别
const GENDERS = [
  { key: 'male', label: '男' },
  { key: 'female', label: '女' }
];

const GENDER_MAP = {};
GENDERS.forEach(function (item) {
  GENDER_MAP[item.key] = item.label;
});

// 打卡类型
const CHECKIN_TYPES = [
  { key: 'height', label: '追高', color: '#5B8DEF', bg: '#EAF1FF' },
  { key: 'fat', label: '减脂', color: '#FF7A45', bg: '#FFF0E9' }
];

// 运动项目
const SPORTS = [
  { key: 'rope', label: '跳绳' },
  { key: 'swim', label: '游泳' },
  { key: 'run', label: '跑步' },
  { key: 'basketball', label: '篮球' },
  { key: 'football', label: '足球' },
  { key: 'stairs', label: '爬楼梯' }
];

const TYPE_MAP = {};
CHECKIN_TYPES.forEach(function (item) {
  TYPE_MAP[item.key] = item;
});

const SPORT_MAP = {};
SPORTS.forEach(function (item) {
  SPORT_MAP[item.key] = item.label;
});

module.exports = {
  CLOUD_ENV_ID: CLOUD_ENV_ID,
  GENDERS: GENDERS,
  GENDER_MAP: GENDER_MAP,
  CHECKIN_TYPES: CHECKIN_TYPES,
  SPORTS: SPORTS,
  TYPE_MAP: TYPE_MAP,
  SPORT_MAP: SPORT_MAP
};
