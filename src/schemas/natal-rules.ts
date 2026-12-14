import { INSTANT_ZIWEI_OMIT, NATAL_FOCUS_KEYS } from '../systems/shared/natal-rule-keys';
import { z } from 'zod';

export const ziweiRulesSchema = z.object({
  algorithm: z.enum(['default', 'zhongzhou', 'beipai']).optional().describe('安星流派：default 为通行全书版，zhongzhou 为中州派，beipai 为北派飞星精简。'),
  mutagenSchool: z.enum(['default', 'zhongzhou', 'zhanyan', 'quanshu', 'tianfu']).optional().describe('四化口诀流派：default 为通行/飞星主流，zhongzhou 为王亭之中州派（戊贪阴阳机、庚阳武府同、壬梁紫府武），zhanyan 为占验四化（庚阳武同相），quanshu 为《全书》古法，tianfu 为天府化科派。'),
  brightnessSchool: z.enum(['default', 'quanshu', 'zhongzhou']).optional().describe('庙旺表流派：default 为现行标准表，quanshu 为《紫微斗数全书·星垣论》校勘口径，zhongzhou 为王亭之中州星表口径。'),
  kuiYueMode: z.enum(['default', 'quanshu']).optional().describe('魁钺安星法：default 为通用（辛年魁午钺寅），quanshu 为《全书》古本异说（辛年魁寅钺午）。'),
  shangShiMode: z.enum(['auto', 'fixed', 'zhongzhou']).optional().describe('天伤天使安星法：auto 随安星流派（中州阴男阳女互换，其余固定），fixed 固定天伤仆役/天使疾厄，zhongzhou 强制阴男阳女互换。'),
  leapMonthMode: z.enum(['split-15', 'same', 'next']).optional().describe('闰月折算口径：split-15 为初一至十五按本月、十六日起按下月（默认），same 为沿用本月，next 为闰月全按次月处理。'),
  plateType: z.enum(['heaven', 'earth', 'human']).optional().describe('天地人三盘：heaven 为天盘（命宫立极，默认），earth 为地盘（身宫立极），human 为人盘（福德宫立极）。'),
  tianmaMode: z.enum(['year', 'month']).optional().describe('天马起法：year 为按生年地支起年马（默认），month 为按生月地支起月马。'),
  yearDivide: z.enum(['normal', 'exact']).optional().describe('紫微本命年柱以正月初一（默认）或立春交节瞬时换年。'),
  horoscopeDivide: z.enum(['normal', 'exact']).optional().describe('紫微四柱月柱和运限年月以农历（默认）或节气瞬时分界。命身宫仍按农历生月和闰月选项安置。即时盘仅取月柱。'),
  ageDivide: z.enum(['normal', 'birthday']).optional().describe('虚岁/小限年龄分界口径：normal 为按农历新年换岁（默认），birthday 为按公历出生日换岁。'),
  dayDivide: z.enum(['current', 'forward']).optional(),
}).strict();

export const baziRulesSchema = z.object({
  yearBoundary: z.enum(['lichun', 'lunar-new-year', 'dongzhi']).optional().describe('年柱换年口径：默认 lichun（立春换年）；lunar-new-year 为正月初一；dongzhi 为冬至换年。'),
  ziHourMode: z.enum(['23:00', 'split-zi']).optional().describe('早晚子时换日口径：默认 23:00（23点换次日日柱）；split-zi 为分早晚子时（23–24点晚子保留当日日柱，时干按五鼠遁）。'),
  nightZiStemMode: z.enum(['next-day', 'current-day']).optional().describe('仅分早晚子时生效。晚子时按次日日干（默认 next-day）或当日日干（current-day）起时干。23 点换日时一律用换日后的日干。'),
  solarTermMode: z.enum(['exact-instant', 'civil-day']).optional().describe('节气历法口径：默认 exact-instant（定气交节精确瞬时）；civil-day 为交节当日整日换月。'),
  patternMode: z.enum(['standard', 'main-qi-first', 'special-first']).optional().describe('格局取法口径：默认 standard（先特殊格后普通格）；main-qi-first 直接取月令本气；special-first 在特殊格之后、普通格之前核金神火制，其余外格列为兼象。'),
  includeExtraPalaces: z.boolean().optional().describe('是否计算八字命宫、身宫、胎元与胎息（默认开启）。'),
  mingGongMethod: z.enum(['traditional', 'solar-position', 'ziwei-sync']).optional().describe('辅助宫位开启时，traditional 为卯宫安命（默认），solar-position 按中气过宫校正命宫，ziwei-sync 按紫微农历法安命身宫，固定闰月十六日起作次月，沿用八字日界与年干。'),
  kongWangMode: z.enum(['day', 'day-and-year']).optional().describe('旬空查法：默认 day（仅以日柱查旬空）；day-and-year 为年日互换兼查年柱旬空。'),
  fortuneRule: z.enum(['exact-3days', 'round-day']).optional().describe('大运起运折算口径：默认 exact-3days（按交节时差精确到分秒折算）；round-day 为按整日取整折算（三日一年，不计余时）。'),
  yangRenMode: z.enum(['all-stems', 'yang-only', 'all-stems-guandai']).optional().describe('羊刃查法口径：默认 all-stems（十干皆按阳顺阴逆帝旺位取刃）；yang-only 为子平正统五阳干有刃、五阴干无刃；all-stems-guandai 为五阴干顺取冠带位（辰未戌丑）。'),
  shenshaBaseMode: z.enum(['year-and-day', 'day-only', 'year-only']).optional().describe('神煞起例基准柱：默认 year-and-day（年柱与日柱同查贵人及三合神煞）；day-only 为子平重日主（仅以日柱查）；year-only 为古法重年命（仅以年柱查）。'),
  xueTangMode: z.enum(['nayin', 'stem-changsheng', 'zheng-xuetang', 'nayin-and-stem']).optional().describe('学堂与词馆查法：默认 nayin（按年柱纳音五行查长生/临官地支）；stem-changsheng 为十天干十二长生查法（含丁酉学堂）；zheng-xuetang 为《三命通会》正学堂/正词馆（干支同见、纳音同五行）；nayin-and-stem 为纳音与天干长生双查。'),
  tianYiMode: z.enum(['standard', 'classical-geng-yinwu']).optional().describe('天乙贵人口诀：默认 standard（甲戊庚牛羊、六辛逢马虎）；classical-geng-yinwu 为古诀（甲戊兼牛羊、庚辛逢马虎）。'),
  tianGuanMode: z.enum(['standard', 'jingji-variant']).optional().describe('天官贵人口诀：默认 standard（《三命通会》五虎遁正官位：丁寅戊卯己戌）；jingji-variant 为《五行精纪》别本口诀（丁酉戊丑己戌）。'),
  hongYanMode: z.enum(['standard', 'yi-shen', 'year-and-day']).optional().describe('红艳煞查法：默认 standard（甲乙皆午，仅查日干）；yi-shen 为古诀甲午乙申（仅查日干）；year-and-day 为按主流表年干日干同查。'),
  tongZiMode: z.enum(['standard', 'hour-only', 'strict-both']).optional().describe('童子煞查法：默认 standard（季节与年柱纳音口诀合并查日支与时支）；hour-only 为古法仅查时支；strict-both 为须季节与纳音口诀同中（真童子）。'),
  deXiuMode: z.enum(['single-stem', 'strict']).optional().describe('德秀贵人查法：默认 single-stem（按月支三合对应德秀天干单见即中，与主流排盘软件一致）；strict 为古法严论（须德干与完整秀对同见方命中）。'),
  tianLuoMode: z.enum(['standard', 'nayin', 'any-pair']).optional().describe('天罗地网查法：默认 standard（年柱或日柱地支互见戌亥/辰巳）；nayin 为《三命通会》年柱纳音查法（火命见戌亥、水土命见辰巳）；any-pair 为四柱任意地支互见。'),
  sanQiMode: z.enum(['standard', 'strict-order', 'any-order']).optional().describe('三奇贵人查法：默认 standard（顺排连珠：甲戊庚、乙丙丁、壬癸辛或辛壬癸）；strict-order 为古本严序（不含辛壬癸）；any-order 为四柱三干同见不限顺逆与隔位。'),
  guChenMode: z.enum(['year-only', 'year-and-day']).optional().describe('孤辰寡宿起例基准：默认 year-only（传统仅以年支起例）；year-and-day 为年支与日支同查。'),
  commanderMode: z.enum(['standard', 'yuanhai']).optional().describe('月令人元司令分野表：默认 standard（通会/滴天髓折中表）；yuanhai 为《渊海子平·详论节气歌》古法（四孟月 7/5/18）。'),
  earthRule: z.enum(['follow-fire', 'follow-water', 'independent']).optional().describe('十二长生土行寄生口径：默认 follow-fire（火土同宫）；follow-water 为水土同宫（戊申己卯）；independent 为五行全顺行（不分阴阳，土随火起寅）。'),
}).strict();

/** 仅对实际会用到出生盘喜忌、月令和四柱的入口开放。 */
export const natalFocusRules = baziRulesSchema.pick(NATAL_FOCUS_KEYS);
export const instantZiweiRules = ziweiRulesSchema.omit(INSTANT_ZIWEI_OMIT);
export const fortuneBaziRules = natalFocusRules.extend({ fortuneRule: baziRulesSchema.shape.fortuneRule });
