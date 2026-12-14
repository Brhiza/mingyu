import { lotFortune, lotSpirit } from 'caelus';

/** 恒定昼式只适用于福点。精神点按真实昼夜计算，夜盘可与恒昼式福点同度。 */
export function lotPair(asc: number, sun: number, moon: number, dayChart: boolean,
  mode: 'sect-reversed' | 'ptolemy-constant' = 'sect-reversed') {
  const fortuneDay = dayChart || mode === 'ptolemy-constant';
  return {
    fortuneDay,
    fortune: lotFortune(asc, sun, moon, fortuneDay),
    spirit: lotSpirit(asc, sun, moon, dayChart),
  };
}
