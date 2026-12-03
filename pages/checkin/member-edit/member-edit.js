const api = require('../../../utils/api');
const dateUtil = require('../../../utils/date');
const config = require('../../../config');

Page({
  data: {
    id: '',
    isEdit: false,
    loading: false,
    saving: false,
    genders: config.GENDERS,
    form: {
      name: '',
      gender: '',
      birthday: '',
      height: '',
      weight: ''
    },
    ageText: '',
    maxDate: '',
    errors: {}
  },

  onLoad(options) {
    const id = options && options.id ? options.id : '';
    this.setData({
      id: id,
      isEdit: !!id,
      maxDate: dateUtil.todayStr()
    });
    if (id) this.loadMember(id);
    wx.setNavigationBarTitle({ title: id ? '编辑成员' : '添加成员' });
  },

  loadMember(id) {
    const that = this;
    this.setData({ loading: true });
    api.listMembers().then(function (list) {
      const target = (list || []).filter(function (item) {
        return item._id === id;
      })[0];
      if (!target) {
        wx.showToast({ title: '成员不存在', icon: 'none' });
        that.setData({ loading: false });
        return;
      }
      const birthday = target.birthday || '';
      that.setData({
        loading: false,
        form: {
          name: target.name || '',
          gender: target.gender || '',
          birthday: birthday,
          height: target.height ? String(target.height) : '',
          weight: target.weight ? String(target.weight) : ''
        },
        ageText: dateUtil.formatAge(birthday)
      });
    }).catch(function (err) {
      that.setData({ loading: false });
      wx.showToast({ title: (err && err.message) || '加载失败', icon: 'none' });
    });
  },

  onInput(event) {
    const field = event.currentTarget.dataset.field;
    const value = event.detail.value;
    const patch = {};
    patch['form.' + field] = value;
    this.setData(patch);
  },

  onBirthdayChange(event) {
    const birthday = event.detail.value;
    this.setData({
      'form.birthday': birthday,
      ageText: dateUtil.formatAge(birthday),
      'errors.birthday': ''
    });
  },

  onGenderTap(event) {
    const key = event.currentTarget.dataset.key;
    this.setData({
      'form.gender': key,
      'errors.gender': ''
    });
  },

  validate() {
    const form = this.data.form;
    const errors = {};
    const name = (form.name || '').trim();

    if (!name) {
      errors.name = '请填写姓名';
    } else if (name.length > 10) {
      errors.name = '姓名最多 10 个字';
    }

    if (!form.gender) {
      errors.gender = '请选择性别（女生打卡可选「例假期」）';
    }

    if (!form.birthday) {
      errors.birthday = '请选择出生年月日，用于自动计算年龄';
    } else if (form.birthday > dateUtil.todayStr()) {
      errors.birthday = '出生日期不能晚于今天';
    }

    if (form.height !== '') {
      const height = Number(form.height);
      if (!(height >= 50 && height <= 250)) errors.height = '身高需在 50–250cm';
    }

    if (form.weight !== '') {
      const weight = Number(form.weight);
      if (!(weight >= 10 && weight <= 300)) errors.weight = '体重需在 10–300kg';
    }

    this.setData({ errors: errors });
    return Object.keys(errors).length === 0;
  },

  onSave() {
    if (this.data.saving) return;
    if (!this.validate()) {
      wx.showToast({ title: '请检查填写内容', icon: 'none' });
      return;
    }

    const form = this.data.form;
    const member = {
      name: (form.name || '').trim(),
      gender: form.gender,
      birthday: form.birthday,
      age: dateUtil.ageNumber(form.birthday),
      height: form.height ? Number(form.height) : '',
      weight: form.weight ? Number(form.weight) : ''
    };
    if (this.data.id) member._id = this.data.id;

    const that = this;
    this.setData({ saving: true });
    api.saveMember(member).then(function () {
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
      title: '删除成员',
      content: '确定删除「' + (this.data.form.name || '') + '」？已有打卡记录会保留。',
      confirmText: '删除',
      confirmColor: '#e5493a',
      success: function (res) {
        if (!res.confirm) return;
        api.removeMember(that.data.id).then(function () {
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
