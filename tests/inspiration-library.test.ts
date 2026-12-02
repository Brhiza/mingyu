import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  closeQuestionInspirationModal,
  inferInspirationMode,
  loadInspirationLibrary,
  openQuestionInspirationModal,
  resolveInspirationTabs,
  searchInspirationTabs,
  type InspirationMethod,
} from '../src/v2-ui/inspiration-modals';
import { getModalBusSnapshot } from '../src/app/modal-bus';
import { SYNASTRY_RELATIONSHIP_OPTIONS } from '../src/systems/focus-presets';

describe('问题灵感场景化题库与检索', () => {
  it('能够准确推断本命、合盘、占卜与工具 4 种场景模式', () => {
    assert.equal(inferInspirationMode('bazi'), 'natal');
    assert.equal(inferInspirationMode('ziwei'), 'natal');
    assert.equal(inferInspirationMode('bazi-ziwei'), 'natal');
    assert.equal(inferInspirationMode('astrolabe'), 'natal');
    assert.equal(inferInspirationMode('bazi-synastry'), 'compatibility');
    assert.equal(inferInspirationMode('ziwei-synastry'), 'compatibility');
    assert.equal(inferInspirationMode('liuren'), 'divination');
    assert.equal(inferInspirationMode('shiyue-oracle'), 'divination');
    assert.equal(inferInspirationMode('tarot'), 'divination');
    assert.equal(inferInspirationMode('almanac'), 'tool');
    assert.equal(inferInspirationMode('residential'), 'tool');
    assert.equal(inferInspirationMode('chinese-naming'), 'tool');
    assert.equal(inferInspirationMode('taiyi'), 'tool');
    assert.equal(inferInspirationMode('bazi', 'divination'), 'divination');
  });

  it('覆盖断事大库 8 大分类、本命大库 6 大专题与 10 类合盘关系场景', async () => {
    const { MATTER_INSPIRATION_TABS, NATAL_INSPIRATION_TABS, COMPAT_INSPIRATION_TABS } = await loadInspirationLibrary();
    assert.equal(MATTER_INSPIRATION_TABS.length, 8);
    assert.equal(NATAL_INSPIRATION_TABS.length, 6);
    assert.deepEqual(
      COMPAT_INSPIRATION_TABS.map((t) => t.id),
      SYNASTRY_RELATIONSHIP_OPTIONS.map((o) => o.value),
    );

    const matterCount = MATTER_INSPIRATION_TABS.reduce(
      (sum, tab) => sum + tab.sections.reduce((s, sec) => s + sec.items.length, 0),
      0,
    );
    const natalCount = NATAL_INSPIRATION_TABS.reduce(
      (sum, tab) => sum + tab.sections.reduce((s, sec) => s + sec.items.length, 0),
      0,
    );
    assert.ok(matterCount >= 200, `expected matterCount >= 200, got ${matterCount}`);
    assert.ok(natalCount >= 30, `expected natalCount >= 30, got ${natalCount}`);
  });

  it('合盘模式下根据当前关系自动置顶并激活对应场景标签', async () => {
    const library = await loadInspirationLibrary();
    for (const rel of SYNASTRY_RELATIONSHIP_OPTIONS) {
      const resolved = resolveInspirationTabs(library, {
        mode: 'compatibility',
        method: 'bazi-synastry',
        compatRelationship: rel.value,
      });
      assert.equal(resolved.canSwitchToMatter, true);
      assert.equal(resolved.primaryLabel, '合盘场景');
      assert.equal(resolved.defaultTabId, rel.value);
      assert.equal(resolved.tabs[0]?.id, rel.value);
      assert.equal(resolved.tabs.length, SYNASTRY_RELATIONSHIP_OPTIONS.length);
    }

    const matterSwitch = resolveInspirationTabs(library, {
      mode: 'compatibility',
      method: 'bazi-synastry',
      compatRelationship: 'career',
      libraryView: 'matter',
    });
    assert.deepEqual(
      matterSwitch.tabs.map((t) => t.id),
      library.MATTER_INSPIRATION_TABS.map((t) => t.id),
    );
  });

  it('主要术数与工具页均挂载专属灵感页签且支持视角切换', async () => {
    const library = await loadInspirationLibrary();
    const expectedMethods: InspirationMethod[] = [
      'bazi',
      'ziwei',
      'bazi-ziwei',
      'liuren',
      'liuyao',
      'qimen',
      'tarot',
      'shiyue-oracle',
      'almanac',
      'residential',
      'chinese-naming',
      'astrolabe',
      'jinkoujue',
      'xiaoliuren',
      'meihua',
      'horary',
      'lenormand',
      'runes',
      'ssgw',
      'sanshan-shengbei',
      'zhuge',
    ];

    for (const method of expectedMethods) {
      const mode = inferInspirationMode(method);
      const resolved = resolveInspirationTabs(library, { mode, method });
      assert.equal(resolved.defaultTabId, 'special', `method=${method}`);
      assert.equal(resolved.tabs[0]?.id, 'special', `method=${method}`);
      assert.ok((resolved.tabs[0]?.sections.length ?? 0) > 0, `method=${method}`);
    }

    const natalBazi = resolveInspirationTabs(library, { mode: 'natal', method: 'bazi' });
    assert.equal(natalBazi.canSwitchToMatter, true);
    assert.equal(natalBazi.primaryLabel, '本命专题');
    assert.ok(natalBazi.tabs.map((t) => t.id).includes('natal-core'));

    const divLiuren = resolveInspirationTabs(library, { mode: 'divination', method: 'liuren' });
    assert.equal(divLiuren.canSwitchToMatter, false);
    assert.equal(divLiuren.tabs[0]?.label, '六壬断课');
  });

  it('支持跨分类全局搜索与同义词命中且结果不重复', async () => {
    const library = await loadInspirationLibrary();
    const matterResolved = resolveInspirationTabs(library, { mode: 'divination', method: 'liuren' });
    const natalResolved = resolveInspirationTabs(library, { mode: 'natal', method: 'bazi' });
    const compatResolved = resolveInspirationTabs(library, {
      mode: 'compatibility',
      method: 'bazi-synastry',
      compatRelationship: 'marriage',
    });

    const queriesInMatter = ['裸辞', '二胎', '试管', '官司', '封号', '正缘'];
    for (const kw of queriesInMatter) {
      const sections = searchInspirationTabs(matterResolved.tabs, 'special', kw);
      const items = sections.flatMap((s) => s.items);
      assert.ok(items.length > 0, `matter keyword=${kw}`);
      const uniqueKeys = new Set(items.map((i) => `${i.label}::${i.question}`));
      assert.equal(uniqueKeys.size, items.length);
    }

    const natalHits = searchInspirationTabs(natalResolved.tabs, 'special', '正缘');
    assert.ok(natalHits.flatMap((s) => s.items).length > 0);

    const compatHits = searchInspirationTabs(compatResolved.tabs, 'marriage', '合婚');
    assert.ok(compatHits.flatMap((s) => s.items).length > 0);

    const multiTokenHits = searchInspirationTabs(matterResolved.tabs, 'special', '事业 跳槽');
    assert.ok(multiTokenHits.flatMap((s) => s.items).some((i) => i.label === '离职时机'));
  });

  it('按会话键隔离并关闭灵感弹窗，防止覆盖已切换的新会话', () => {
    const firstKey = openQuestionInspirationModal({
      method: 'bazi',
      mode: 'natal',
      onSelect() {},
    });
    assert.equal(getModalBusSnapshot().inspiration?.key, firstKey);
    const secondKey = openQuestionInspirationModal({
      method: 'ziwei',
      mode: 'natal',
      onSelect() {},
    });
    closeQuestionInspirationModal(firstKey);
    assert.equal(getModalBusSnapshot().inspiration?.key, secondKey);
    closeQuestionInspirationModal(secondKey);
    assert.equal(getModalBusSnapshot().inspiration, null);
  });
});
