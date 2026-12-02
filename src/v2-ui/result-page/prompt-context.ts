import type { Method } from '../../method-meta';
import { getSynastryRelationshipOption, isSynastryRelationship, SYNASTRY_RELATIONSHIP_OPTIONS } from '../../systems/focus-presets';
import { closeActiveCustomSelect, createCustomSelect } from '../custom-select';
import type { ResultState } from './state';

const DIVINATION_CORE_METHODS = new Set<Method>([
  'liuyao',
  'meihua',
  'qimen',
  'liuren',
  'jinkoujue',
  'taiyi',
  'xiaoliuren',
  'sanshan-shengbei',
]);
const CARD_LOT_METHODS = new Set<Method>([
  'tarot',
  'lenormand',
  'ssgw',
  'zhuge',
  'runes',
  'ziwei-cards',
  'yapai',
  'random-divination',
]);

export function createPromptContext(
  state: ResultState,
  inspirationBtn: HTMLButtonElement,
  regeneratePromptForQuestion: () => Promise<void>,
  loadAndRenderActiveTab: () => Promise<void>,
) {
  const divinationCurrentQuestion = document.createElement('div');
  divinationCurrentQuestion.className = 'workspace-prompt-current-question';
  divinationCurrentQuestion.hidden = true;
  const divinationCurrentQuestionSpan = document.createElement('span');
  divinationCurrentQuestionSpan.textContent = '当前方向';
  const divinationCurrentQuestionStrong = document.createElement('strong');
  divinationCurrentQuestionStrong.textContent = '综合解读当前格局与事体走向';
  divinationCurrentQuestion.append(divinationCurrentQuestionSpan, divinationCurrentQuestionStrong);
  const questionFieldLabel = document.createElement('label');
  questionFieldLabel.className = 'workspace-ui-field workspace-prompt-question-input';
  const questionFieldTitle = document.createElement('span');
  questionFieldTitle.textContent = '自定义具体问题';
  questionFieldTitle.hidden = true;
  const questionTextarea = document.createElement('textarea');
  questionTextarea.className = 'workspace-ui-control';
  questionTextarea.rows = 3;
  questionTextarea.setAttribute('aria-label', '输入想问的具体问题（选填）');
  questionTextarea.placeholder = '选填：直接复制可不填问题，也可在此写清想问的事…';
  questionFieldLabel.append(questionFieldTitle, questionTextarea);
  const contextExtractBar = document.createElement('div');
  contextExtractBar.className = 'workspace-prompt-context-strip';
  contextExtractBar.hidden = true;
  function makeInlineSelect<T extends string>(
    labelText: string,
    options: ReadonlyArray<{ value: T; label: string }>,
    getValue: () => T,
    onChangeVal: (next: T) => void | boolean,
  ): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'context-inline-field';
    const span = document.createElement('span');
    span.textContent = labelText;
    const selectEl = createCustomSelect({
      ariaLabel: labelText,
      variant: 'inline',
      value: getValue(),
      options,
      onChange: (next) => {
        const shouldRegenerate = onChangeVal(next as T);
        if (shouldRegenerate !== false) {
          void regeneratePromptForQuestion();
        }
      },
    });
    wrap.append(span, selectEl);
    return wrap;
  }
  function syncContextExtractBar() {
    const method = state.currentCtx?.activeMethod;
    closeActiveCustomSelect(contextExtractBar);
    if (!method) {
      contextExtractBar.hidden = true;
      contextExtractBar.replaceChildren();
      customDrawerDetails.hidden = true;
      return;
    }
    const showCoreDiv = DIVINATION_CORE_METHODS.has(method);
    const showCardLot = CARD_LOT_METHODS.has(method);
    const isCompat = state.currentCtx?.mode === 'compatibility';

    if (!showCoreDiv && !showCardLot && !isCompat) {
      contextExtractBar.hidden = true;
      contextExtractBar.replaceChildren();
      customDrawerDetails.hidden = true;
      return;
    }

    contextExtractBar.hidden = false;
    customDrawerDetails.hidden = false;
    contextExtractBar.replaceChildren();

    if (!isCompat && (showCoreDiv || showCardLot)) {
      const personRow = document.createElement('div');
      personRow.className = 'context-strip-row';

      const genderWrap = document.createElement('div');
      genderWrap.className = 'context-inline-field';
      const genderLbl = document.createElement('span');
      genderLbl.textContent = '性别';
      const genderSeg = document.createElement('div');
      genderSeg.className = 'context-gender-group';
      genderSeg.setAttribute('role', 'group');
      genderSeg.setAttribute('aria-label', '求测人性别');
      for (const opt of [
        { val: '' as const, text: '不填' },
        { val: '男' as const, text: '男' },
        { val: '女' as const, text: '女' },
      ]) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `context-gender-pill${state.supplementary.gender === opt.val ? ' is-active' : ''}`;
        btn.textContent = opt.text;
        btn.setAttribute('aria-pressed', String(state.supplementary.gender === opt.val));
        btn.addEventListener('click', () => {
          if (state.supplementary.gender === opt.val) return;
          state.supplementary = { ...state.supplementary, gender: opt.val };
          syncContextExtractBar();
          syncGuideState();
          void regeneratePromptForQuestion();
        });
        genderSeg.appendChild(btn);
      }
      genderWrap.append(genderLbl, genderSeg);
      personRow.appendChild(genderWrap);

      const yearWrap = document.createElement('label');
      yearWrap.className = 'context-inline-field';
      const yearLbl = document.createElement('span');
      yearLbl.textContent = '生年';
      const yearInput = document.createElement('input');
      yearInput.type = 'text';
      yearInput.inputMode = 'numeric';
      yearInput.maxLength = 4;
      yearInput.placeholder = '如 1995';
      yearInput.className = 'context-year-input';
      yearInput.setAttribute('aria-label', '出生年份');
      yearInput.value = state.supplementary.birthYear;
      let lastSyncedYear = state.supplementary.birthYear;
      const commitYear = () => {
        const clean = yearInput.value.replace(/[^\d]/g, '').slice(0, 4);
        yearInput.value = clean;
        if (clean === lastSyncedYear) return;
        if (clean.length === 0 || clean.length === 4) {
          lastSyncedYear = clean;
          state.supplementary = { ...state.supplementary, birthYear: clean };
          void regeneratePromptForQuestion();
        }
      };
      yearInput.addEventListener('input', () => {
        const clean = yearInput.value.replace(/[^\d]/g, '').slice(0, 4);
        if (yearInput.value !== clean) yearInput.value = clean;
        if (clean.length === 4) commitYear();
      });
      yearInput.addEventListener('blur', commitYear);
      yearInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commitYear();
        }
      });
      yearWrap.append(yearLbl, yearInput);
      personRow.appendChild(yearWrap);

      contextExtractBar.appendChild(personRow);
    }

    if (isCompat) {
      const scopeRow = document.createElement('div');
      scopeRow.className = 'context-strip-row is-selects';
      scopeRow.appendChild(
        makeInlineSelect(
          '合盘关系',
          SYNASTRY_RELATIONSHIP_OPTIONS.map((item) => ({ value: item.value, label: item.label })),
          () => state.compatRelationship,
          (next) => {
            if (!isSynastryRelationship(next) || state.compatRelationship === next) return;
            state.compatRelationship = next;
            const validStages = new Set(
              getSynastryRelationshipOption(next).stageOptions.map((s) => s.value),
            );
            if (!validStages.has(state.supplementary.lifeStageContext)) {
              state.supplementary = { ...state.supplementary, lifeStageContext: '' };
            }
            syncContextExtractBar();
            syncGuideState();
            void loadAndRenderActiveTab();
            return false;
          },
        ),
      );
      const stageOpts = getSynastryRelationshipOption(state.compatRelationship).stageOptions;
      if (stageOpts.length > 0) {
        scopeRow.appendChild(
          makeInlineSelect(
            '相处阶段',
            [{ value: '', label: '不限' }, ...stageOpts.filter((s) => s.value)],
            () => state.supplementary.lifeStageContext,
            (next) => {
              state.supplementary = { ...state.supplementary, lifeStageContext: next };
            },
          ),
        );
      }
      contextExtractBar.appendChild(scopeRow);
    }
  }
  const guideBox = document.createElement('div');
  guideBox.className = 'workspace-prompt-guide-box';
  let guideDrawerOpen = false;
  let guideDebounceTimer: number | null = null;
  const guideTriggerBtn = document.createElement('button');
  guideTriggerBtn.type = 'button';
  guideTriggerBtn.className = 'workspace-prompt-guide-trigger';
  guideTriggerBtn.setAttribute('aria-expanded', 'false');
  const guideTriggerMain = document.createElement('span');
  guideTriggerMain.className = 'workspace-prompt-guide-trigger-main';
  const guideTriggerLabel = document.createElement('span');
  guideTriggerLabel.className = 'workspace-prompt-guide-trigger-label';
  guideTriggerLabel.textContent = '补充背景';
  const guideStatusPill = document.createElement('span');
  guideStatusPill.className = 'workspace-prompt-guide-count';
  guideStatusPill.hidden = true;
  guideTriggerMain.append(guideTriggerLabel, guideStatusPill);
  const guideTriggerAction = document.createElement('span');
  guideTriggerAction.className = 'workspace-prompt-guide-trigger-action';
  const guideToggleText = document.createElement('span');
  guideToggleText.textContent = '展开';
  const guideChevronSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  guideChevronSvg.setAttribute('viewBox', '0 0 24 24');
  guideChevronSvg.setAttribute('width', '14');
  guideChevronSvg.setAttribute('height', '14');
  guideChevronSvg.setAttribute('fill', 'none');
  guideChevronSvg.setAttribute('stroke', 'currentColor');
  guideChevronSvg.setAttribute('stroke-width', '2');
  guideChevronSvg.setAttribute('stroke-linecap', 'round');
  guideChevronSvg.setAttribute('stroke-linejoin', 'round');
  guideChevronSvg.setAttribute('aria-hidden', 'true');
  guideChevronSvg.setAttribute('class', 'workspace-prompt-guide-chevron');
  const guideChevronPath = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  guideChevronPath.setAttribute('d', 'm6 9 6 6 6-6');
  guideChevronSvg.appendChild(guideChevronPath);
  guideTriggerAction.append(guideToggleText, guideChevronSvg);
  guideTriggerBtn.append(guideTriggerMain, guideTriggerAction);
  const guideDrawer = document.createElement('div');
  guideDrawer.className = 'workspace-prompt-guide-drawer';
  guideDrawer.hidden = true;
  function scheduleGuideRegenerate(immediate = false) {
    if (guideDebounceTimer !== null) {
      window.clearTimeout(guideDebounceTimer);
      guideDebounceTimer = null;
    }
    if (immediate) {
      void regeneratePromptForQuestion();
      return;
    }
    guideDebounceTimer = window.setTimeout(() => {
      guideDebounceTimer = null;
      void regeneratePromptForQuestion();
    }, 350);
  }
  function countFilledGuideFields(): number {
    let n = 0;
    if (state.supplementary.timeHorizon) n += 1;
    if (state.supplementary.subjectRole) n += 1;
    if (state.supplementary.currentSituation.trim()) n += 1;
    if (state.supplementary.knownFacts.trim()) n += 1;
    if (state.supplementary.desiredOutcome.trim()) n += 1;
    return n;
  }
  const guideRoleRow = document.createElement('div');
  guideRoleRow.className = 'workspace-prompt-guide-pills-row';
  const guideRoleLabel = document.createElement('span');
  guideRoleLabel.className = 'workspace-prompt-guide-row-label';
  guideRoleLabel.textContent = '所问对象';
  const guideRolePills = document.createElement('div');
  guideRolePills.className = 'workspace-prompt-guide-pill-group';
  const GUIDE_ROLES = ['自己', '伴侣对象', '家人长辈', '职场合作方'] as const;
  const guideRoleBtns = new Map<string, HTMLButtonElement>();
  for (const roleVal of GUIDE_ROLES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'workspace-prompt-guide-pill';
    btn.textContent = roleVal;
    btn.addEventListener('click', () => {
      state.supplementary = {
        ...state.supplementary,
        subjectRole: state.supplementary.subjectRole === roleVal ? '' : roleVal,
      };
      syncGuideState();
      scheduleGuideRegenerate(true);
    });
    guideRoleBtns.set(roleVal, btn);
    guideRolePills.appendChild(btn);
  }
  guideRoleRow.append(guideRoleLabel, guideRolePills);
  const guideHorizonRow = document.createElement('div');
  guideHorizonRow.className = 'workspace-prompt-guide-pills-row';
  const guideHorizonLabel = document.createElement('span');
  guideHorizonLabel.className = 'workspace-prompt-guide-row-label';
  guideHorizonLabel.textContent = '关注时间';
  const guideHorizonPills = document.createElement('div');
  guideHorizonPills.className = 'workspace-prompt-guide-pill-group';
  const GUIDE_HORIZONS = ['近期几天', '一三个月', '半年一年', '长期走向'] as const;
  const guideHorizonBtns = new Map<string, HTMLButtonElement>();
  for (const hVal of GUIDE_HORIZONS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'workspace-prompt-guide-pill';
    btn.textContent = hVal;
    btn.addEventListener('click', () => {
      state.supplementary = {
        ...state.supplementary,
        timeHorizon: state.supplementary.timeHorizon === hVal ? '' : hVal,
      };
      syncGuideState();
      scheduleGuideRegenerate(true);
    });
    guideHorizonBtns.set(hVal, btn);
    guideHorizonPills.appendChild(btn);
  }
  guideHorizonRow.append(guideHorizonLabel, guideHorizonPills);
  function makeGuideInputRow(
    labelText: string,
    placeholder: string,
    getVal: () => string,
    setVal: (next: string) => void,
  ) {
    const label = document.createElement('label');
    label.className = 'workspace-prompt-guide-field';
    const span = document.createElement('span');
    span.textContent = labelText;
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'workspace-ui-control';
    input.placeholder = placeholder;
    input.value = getVal();
    input.addEventListener('input', () => {
      setVal(input.value);
      syncGuideStatusOnly();
      scheduleGuideRegenerate(false);
    });
    input.addEventListener('blur', () => {
      scheduleGuideRegenerate(true);
    });
    label.append(span, input);
    return { label, span, input };
  }
  const guideFieldSituation = makeGuideInputRow(
    '当前现状 / 事情经过',
    '例如：目前在岗想换行业，已拿到一个口头 offer…',
    () => state.supplementary.currentSituation,
    (v) => {
      state.supplementary = { ...state.supplementary, currentSituation: v };
    },
  );
  const guideFieldFacts = makeGuideInputRow(
    '已知线索 / 现实限制',
    '例如：有房贷顾虑，预算有限或家人暂不赞成…',
    () => state.supplementary.knownFacts,
    (v) => {
      state.supplementary = { ...state.supplementary, knownFacts: v };
    },
  );
  const guideFieldDesired = makeGuideInputRow(
    '期望结果 / 最想搞清',
    '例如：年内能否成行，哪个月份谈条件最稳妥…',
    () => state.supplementary.desiredOutcome,
    (v) => {
      state.supplementary = { ...state.supplementary, desiredOutcome: v };
    },
  );
  const guideFooterRow = document.createElement('div');
  guideFooterRow.className = 'workspace-prompt-guide-footer';
  const guideClearBtn = document.createElement('button');
  guideClearBtn.type = 'button';
  guideClearBtn.className = 'workspace-prompt-guide-clear';
  guideClearBtn.textContent = '清空补充';
  guideClearBtn.hidden = true;
  guideClearBtn.addEventListener('click', () => {
    state.supplementary = {
      ...state.supplementary,
      subjectRole: '',
      timeHorizon: '',
      currentSituation: '',
      knownFacts: '',
      desiredOutcome: '',
    };
    syncGuideState();
    scheduleGuideRegenerate(true);
  });
  guideFooterRow.appendChild(guideClearBtn);
  guideDrawer.append(
    guideHorizonRow,
    guideRoleRow,
    guideFieldSituation.label,
    guideFieldFacts.label,
    guideFieldDesired.label,
    guideFooterRow,
  );
  const guideRow = document.createElement('div');
  guideRow.className = 'workspace-prompt-guide-row';
  guideRow.append(guideTriggerBtn, inspirationBtn);
  guideBox.append(guideRow, guideDrawer);
  function syncGuideStatusOnly() {
    const filled = countFilledGuideFields();
    guideStatusPill.textContent = `已补 ${filled} 项`;
    guideStatusPill.hidden = filled === 0;
    guideTriggerBtn.classList.toggle('has-filled', filled > 0);
    guideClearBtn.hidden = filled === 0;
  }
  function syncGuideState() {
    const isCompat = state.currentCtx?.mode === 'compatibility';
    const method = state.currentCtx?.activeMethod ?? 'bazi';
    const isDivination =
      state.currentCtx?.mode === 'divination' ||
      DIVINATION_CORE_METHODS.has(method) ||
      CARD_LOT_METHODS.has(method);

    questionTextarea.placeholder = isCompat
      ? '选填：直接复制可不填问题，也可写明合盘关注点与磨合方向…'
      : isDivination
        ? '选填：直接复制可不填问题，也可写清起由、对象与时间范围…'
        : '选填：直接复制可不填问题，也可写上当前近况与关注节点…';

    guideDrawer.hidden = !guideDrawerOpen;
    guideTriggerBtn.setAttribute('aria-expanded', String(guideDrawerOpen));
    guideTriggerBtn.classList.toggle('is-open', guideDrawerOpen);
    guideToggleText.textContent = guideDrawerOpen ? '收起' : '展开';

    guideRoleRow.hidden = !isDivination;
    for (const [val, btn] of guideRoleBtns.entries()) {
      const active = state.supplementary.subjectRole === val;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    for (const [val, btn] of guideHorizonBtns.entries()) {
      const active = state.supplementary.timeHorizon === val;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    if (guideFieldSituation.input.value !== state.supplementary.currentSituation) {
      guideFieldSituation.input.value = state.supplementary.currentSituation;
    }
    if (guideFieldFacts.input.value !== state.supplementary.knownFacts) {
      guideFieldFacts.input.value = state.supplementary.knownFacts;
    }
    if (guideFieldDesired.input.value !== state.supplementary.desiredOutcome) {
      guideFieldDesired.input.value = state.supplementary.desiredOutcome;
    }

    if (isCompat) {
      guideFieldSituation.span.textContent = '相处现状';
      guideFieldSituation.input.placeholder = '例如：异地相处半年，近期见面频率下降…';
      guideFieldFacts.span.textContent = '核心卡点';
      guideFieldFacts.input.placeholder = '例如：消费观或家庭安排有分歧…';
      guideFieldDesired.span.textContent = '期望方向';
      guideFieldDesired.input.placeholder = '例如：下半年关系能否更进一步、如何沟通…';
    } else if (isDivination) {
      guideFieldSituation.span.textContent = '事情起因';
      guideFieldSituation.input.placeholder = '例如：刚提交转岗申请，目前还在等二面消息…';
      guideFieldFacts.span.textContent = '已知线索';
      guideFieldFacts.input.placeholder = '例如：已有竞争者人选，或预算/期限较紧…';
      guideFieldDesired.span.textContent = '期望方向';
      guideFieldDesired.input.placeholder = '例如：本周是否值得主动跟进，结果如何…';
    } else {
      guideFieldSituation.span.textContent = '当前近况';
      guideFieldSituation.input.placeholder = '例如：在职准备副业/跳槽，已有初步意向…';
      guideFieldFacts.span.textContent = '现实限制';
      guideFieldFacts.input.placeholder = '例如：家庭开销较大，不太敢大幅试错…';
      guideFieldDesired.span.textContent = '期望方向';
      guideFieldDesired.input.placeholder = '例如：未来一两年什么时候变动或发力更稳…';
    }

    syncGuideStatusOnly();
  }
  guideTriggerBtn.addEventListener('click', () => {
    guideDrawerOpen = !guideDrawerOpen;
    syncGuideState();
  });
  const questionComposerBox = document.createElement('div');
  questionComposerBox.className = 'workspace-question-composer-box';
  questionComposerBox.append(divinationCurrentQuestion, questionFieldLabel, guideBox);
  const contextExtractHostPrompt = document.createElement('div');
  const questionComposerHostPrompt = document.createElement('div');
  const customDrawerDetails = document.createElement('section');
  customDrawerDetails.className = 'workspace-prompt-custom-drawer';
  const customDrawerBody = document.createElement('div');
  customDrawerBody.className = 'workspace-prompt-custom-drawer-body';
  customDrawerBody.append(contextExtractHostPrompt);
  customDrawerDetails.append(customDrawerBody);

  function cancelPendingWork() {
    if (guideDebounceTimer !== null) window.clearTimeout(guideDebounceTimer);
    guideDebounceTimer = null;
  }

  return {
    contextExtractBar,
    contextExtractHostPrompt,
    customDrawerDetails,
    questionComposerHostPrompt,
    questionComposerBox,
    questionTextarea,
    divinationCurrentQuestionStrong,
    syncContextExtractBar,
    syncGuideState,
    cancelPendingWork,
    get guideDrawerOpen() { return guideDrawerOpen; },
    set guideDrawerOpen(value: boolean) { guideDrawerOpen = value; },
  };
}
