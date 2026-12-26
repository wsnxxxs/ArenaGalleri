import test from 'node:test';
import assert from 'node:assert/strict';
import { locale, setLocale, t, translateText, formatNumber, formatDate, formatTime } from '../site/i18n.js';

test('English interface phrases and explicit templates preserve dynamic values', () => {
  setLocale('en');
  assert.equal(locale(), 'en');
  assert.equal(translateText('登录'), 'Sign in');
  assert.equal(translateText('  第 12 组 · 匿名  '), '  Pair 12 · Anonymous  ');
  assert.equal(t('可盲评 {count} 件', { count: 7 }), '7 eligible works');
  assert.equal(translateText('加入展厅：模型原名'), 'Add to exhibition: 模型原名');
  assert.equal(translateText('在线预览：A  B，Claude'), 'Preview: A  B, Claude');
  assert.equal(translateText('可盲评 1 件'), '1 eligible work');
  assert.equal(translateText('· 本次已计入 1 组'), '· 1 pair counted this session');
  assert.equal(translateText('· 本次已计入 2 组'), '· 2 pairs counted this session');
});

test('copy is matched as a whole phrase and Chinese switches back without changing content', () => {
  setLocale('en');
  assert.equal(translateText('作品原文中包含登录两个字'), '作品原文中包含登录两个字');
  assert.equal(translateText('<script>登录</script>'), '<script>登录</script>');
  setLocale('zh-CN');
  assert.equal(t('可盲评 {count} 件', { count: 7 }), '可盲评 7 件');
  assert.equal(translateText('登录'), '登录');
  setLocale('unsupported');
  assert.equal(locale(), 'zh-CN');
});

test('single-question totals and qualification use the active ranking unit in English', () => {
  setLocale('en');
  try {
    assert.equal(translateText('本题共 68 场有效比较 · 9 人参与 · 15 个配置参评 · 7 个配置上榜'),
      '68 valid comparisons on this question · 9 participants · 15 configurations compared · 7 ranked');
    assert.match(translateText('每个模型至少参与 10 场有效比较才能上榜。上榜后不足 30 场标为「暂定」。'), /Each model needs at least 10 .*provisional until 30/);
    assert.match(translateText('盲评进行中，暂无配置上榜'), /No configurations are ranked yet/);
  } finally { setLocale('zh-CN'); }
});

test('PDF file checks, review decisions and unavailable prompt versions translate', () => {
  setLocale('en');
  try {
    assert.equal(translateText('单个 PDF 文档 · 2 页 · 纵向 · 1 KB'), '2-page PDF · Portrait · 1 KB');
    assert.equal(translateText('单个 PDF 文档 · 1 页 · 横向 · 500 KB'), '1-page PDF · Landscape · 500 KB');
    assert.match(translateText('内容审核未通过，不能修改作品信息。请删除后修改并重新上传。'), /cannot be edited/);
    assert.match(translateText('本组的提示词版本无法确认，暂不展示原文。'), /version could not be confirmed/);
  } finally { setLocale('zh-CN'); }
});

test('formatting follows the selected locale', () => {
  setLocale('en');
  assert.equal(formatNumber(1234), '1,234');
  assert.equal(formatDate('2026-10-11T12:00:00'), new Date('2026-10-11T12:00:00').toLocaleDateString('en', { year: 'numeric', month: '2-digit', day: '2-digit' }));
  setLocale('zh-CN');
  assert.equal(formatDate('2026-10-11T12:00:00'), new Date('2026-10-11T12:00:00').toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }));
});

test('API millisecond timestamps retain their date and time after DOM attributes stringify them', () => {
  const options = { timeZone: 'UTC' };
  for (const selected of ['en', 'zh-CN']) {
    setLocale(selected);
    for (const stamp of [1792713600000, 999999999999, 10000000000, -1792713600000]) {
      assert.equal(formatDate(String(stamp), options), formatDate(stamp, options));
      assert.equal(formatTime(String(stamp), options), formatTime(stamp, options));
      assert.doesNotMatch(formatDate(String(stamp), options), /invalid date/i);
    }
    assert.equal(formatTime('+1792713600000', options), formatTime(1792713600000, options));
  }
});

test('ISO, ordinary date strings, short years and empty values keep their existing date semantics', () => {
  for (const selected of ['en', 'zh-CN']) {
    setLocale(selected);
    for (const value of ['2026-10-23', '2026-10-23T14:30:00Z', 'October 23, 2026', '2026', '0', 'not a date']) {
      assert.equal(formatDate(value), new Date(value).toLocaleDateString(selected, { year: 'numeric', month: '2-digit', day: '2-digit' }));
      assert.equal(formatTime(value), new Date(value).toLocaleString(selected, { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }));
    }
    for (const empty of [null, undefined, '', 0]) { assert.equal(formatDate(empty), ''); assert.equal(formatTime(empty), ''); }
  }
});

test('curated staff-history messages and viewer recovery copy translate with dynamic counts', () => {
  setLocale('en');
  assert.equal(translateText('精选榜等待比较'), 'Waiting for curated comparisons');
  assert.match(translateText('3 道精选题 · 12 次有效比较 · 含管理员历史票'), /3 curated questions · 12 valid comparisons · includes historical admin votes/);
  assert.match(translateText('统计认证成员的新选择，并纳入普通管理员和高级管理员的历史有效票；只计精选题，和大众榜分开计票。模型或配置在本榜至少有 21 场有效比较后上榜，在那之前不给出没有依据的名次。'), /historical votes.*21 valid comparisons/);
  setLocale('zh-CN');
  setLocale('en');
  assert.equal(translateText('作品尚未完成载入'), 'The work has not finished loading');
  setLocale('zh-CN');
});
