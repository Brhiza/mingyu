export function normalizeNumberEnergyInput(value: string): string {
  return value.replace(/[！-～]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .replace(/[a-z]/g, (char) => char.toUpperCase()).replace(/[\s-]/g, '');
}

export function validateNumberEnergyInput(normalized: string): string | null {
  if (!normalized || normalized.length > 64) return '请输入 1 至 64 位号码。';
  if (!/[0-9A-Z]/.test(normalized)) return '号码中需包含数字或英文字母。';
  return null;
}
