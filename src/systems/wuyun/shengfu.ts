import { isKe } from '../ganzhi-foundation';
import type { WuyunElement, WuyunLiuqiCalculation } from './types';

export const WUYUN_OVERCOMES: Record<WuyunElement, WuyunElement> = { 木: '土', 火: '金', 土: '水', 金: '木', 水: '火' };
export const WUYUN_OVERCOME_BY: Record<WuyunElement, WuyunElement> = { 木: '金', 火: '水', 土: '木', 金: '火', 水: '土' };
export const WUYUN_CHILD_OF: Record<WuyunElement, WuyunElement> = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' };
export const WUYUN_MOTHER_OF: Record<WuyunElement, WuyunElement> = { 木: '水', 火: '木', 土: '火', 金: '土', 水: '金' };

export interface WuyunDepressionRule {
  element: WuyunElement;
  method: '达之' | '发之' | '夺之' | '泄之' | '折之';
  treatmentPrinciple: string;
  classicalSymptoms: string;
  clinicalGuidance: string;
}

/** 《素问·六元正纪大论》五郁之发与治则（木郁达之、火郁发之、土郁夺之、金郁泄之、水郁折之）。 */
export const WUYUN_DEPRESSION_RULES: Readonly<Record<WuyunElement, WuyunDepressionRule>> = {
  木: {
    element: '木',
    method: '达之',
    treatmentPrinciple: '木郁达之',
    classicalSymptoms: '木郁之发，太虚埃昏，云物以扰，大风乃至，屋发折木，木有变；故民病胃脘当心而痛，上支两胁，鬲咽不通，食饮不下。',
    clinicalGuidance: '顺其条达升发之性，以疏肝理气、宣畅气机为要，忌过用收涩酸敛或重镇压抑。',
  },
  火: {
    element: '火',
    method: '发之',
    treatmentPrinciple: '火郁发之',
    classicalSymptoms: '火郁之发，太虚肿翳，大明不彰，炎火行，大暑至，山泽燔燎；故民病少气，疮疡痈肿，胁腹胸背面首四支䐜愤臚胀。',
    clinicalGuidance: '因势宣散透达郁热，使火邪外越（如辛凉透表、轻清宣散），忌骤用寒凉冰伏闭门留寇。',
  },
  土: {
    element: '土',
    method: '夺之',
    treatmentPrinciple: '土郁夺之',
    classicalSymptoms: '土郁之发，岩谷震惊，雷殷气交，埃昏黄黑，化为白气，飘骤高深；故民病心腹胀，肠鸣而为数后，甚则心痛胁䐜呕吐霍乱。',
    clinicalGuidance: '中焦湿浊壅滞，须攻逐渗利分消（汗、吐、下、利小便以夺其壅滞），忌盲目滋腻补塞。',
  },
  金: {
    element: '金',
    method: '泄之',
    treatmentPrinciple: '金郁泄之',
    classicalSymptoms: '金郁之发，天洁地明，风清气切，大凉乃举，草树浮烟，燥气以行；故民病欬逆，心胁满引小腹，善暴痛不可反侧，嗌乾面尘色恶。',
    clinicalGuidance: '宣肺清肃、渗利下行以泄肺金壅闭之燥气，忌温燥助劫津液。',
  },
  水: {
    element: '水',
    method: '折之',
    treatmentPrinciple: '水郁折之',
    classicalSymptoms: '水郁之发，阳气乃辟，阴气暴举，大寒乃至，川泽严凝；故民病寒客心痛，腰脽痛，大关节不利，屈伸不便，善厥逆，痞坚腹满。',
    clinicalGuidance: '制其寒水泛滥（健脾制水、温通肾阳或分利折其冲逆），防寒水凌心犯脾。',
  },
};

export interface WuyunDepressionRevengeAnalysis {
  shengFu: {
    annualElement: WuyunElement;
    strength: '太过' | '不及';
    excessOvercomesElement: WuyunElement;
    victoryElement: WuyunElement;
    revengeElement: WuyunElement;
    hasMandatoryRevenge: boolean;
    revengeMovementSteps: number[];
    revengeQiSteps: number[];
    summary: string;
  };
  depression: {
    targetElement: WuyunElement;
    rule: WuyunDepressionRule;
    depressionTriggers: string[];
    isSuppressedBySitian: boolean;
    isSuppressedByZaiquan: boolean;
    allFiveDepressions: Readonly<Record<WuyunElement, WuyunDepressionRule>>;
  };
}

/** 结构化计算五运六气「五郁（木达/火发/土夺/金泄/水折）」与「胜复公式（太过乘所胜 vs 不及胜气与子复）」。 */
export function evaluateWuyunDepressionsAndRevenge(
  calc: Pick<WuyunLiuqiCalculation, 'annualMovement' | 'sitian' | 'zaiquan' | 'annualRelation' | 'movementSteps' | 'qiSteps'>,
): WuyunDepressionRevengeAnalysis {
  const el = calc.annualMovement.element;
  const strength = calc.annualMovement.strength;
  const excessOvercomesElement = WUYUN_OVERCOMES[el];
  const victoryElement = WUYUN_OVERCOME_BY[el];
  const revengeElement = strength === '不及' ? WUYUN_CHILD_OF[el] : WUYUN_OVERCOME_BY[el];
  const hasMandatoryRevenge = strength === '不及';

  const revengeMovementSteps = calc.movementSteps
    .filter((s) => s.guestMovement.element === revengeElement)
    .map((s) => s.order);
  const revengeQiSteps = calc.qiSteps
    .filter((s) => s.guestQi.element === revengeElement)
    .map((s) => s.order);

  const summary = strength === '太过'
    ? `${el}运太过，易乘所胜「${excessOvercomesElement}」；太过原则有胜无必复，惟极亢乘${excessOvercomesElement}过甚时，所胜之子气「${revengeElement}」方起而制复。`
    : `${el}运不及，胜气「${victoryElement}」易乘虚来乘；不及有胜必复，胜甚则己之子气「${revengeElement}」（亦即克制胜气「${victoryElement}」之气）必来复。`;

  const isSuppressedBySitian = isKe(calc.sitian.element, el);
  const isSuppressedByZaiquan = isKe(calc.zaiquan.element, el);
  const depressionTriggers: string[] = [];
  if (isSuppressedBySitian) {
    depressionTriggers.push(`司天${calc.sitian.name}(${calc.sitian.element})克制中运${el}（${calc.annualRelation.kind}），上半年易成${el}郁之候`);
  }
  if (isSuppressedByZaiquan) {
    depressionTriggers.push(`在泉${calc.zaiquan.name}(${calc.zaiquan.element})克制中运${el}，下半年防${el}气受遏郁发`);
  }
  if (strength === '不及' && calc.qiSteps.some((q) => q.guestQi.element === victoryElement)) {
    depressionTriggers.push(`${el}运不及而客气见胜气「${victoryElement}」，防${el}运被抑郁极乃发`);
  }

  return {
    shengFu: {
      annualElement: el,
      strength,
      excessOvercomesElement,
      victoryElement,
      revengeElement,
      hasMandatoryRevenge,
      revengeMovementSteps,
      revengeQiSteps,
      summary,
    },
    depression: {
      targetElement: el,
      rule: structuredClone(WUYUN_DEPRESSION_RULES[el]),
      depressionTriggers,
      isSuppressedBySitian,
      isSuppressedByZaiquan,
      allFiveDepressions: structuredClone(WUYUN_DEPRESSION_RULES),
    },
  };
}
