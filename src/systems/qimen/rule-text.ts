const placeholder = /\{(\d+)\}/gu;
type Values = readonly (string | number | undefined)[];
type Interpolator = (values: Values) => string;
const descriptions = new Map<string, Interpolator>();

/** Compile static chart descriptions once. Each placeholder refers to one calculated value. */
export function fillText(template: string, values: Values): string {
  if (!template.includes('{')) return template;
  let format = descriptions.get(template);
  if (!format) {
    const parts = template.split(placeholder);
    const slots = parts.filter((_, index) => index % 2).map(Number);
    const text = parts.filter((_, index) => index % 2 === 0);
    format = (values) => {
      let result = text[0];
      for (let i = 0; i < slots.length; i++) result += String(values[slots[i]]) + text[i + 1];
      return result;
    };
    descriptions.set(template, format);
  }
  return format(values);
}
