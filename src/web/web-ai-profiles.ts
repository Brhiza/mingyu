import type { AiConfig } from '../ai';
import { createClientId } from '../lib/client-id';
import {
  AI_PROVIDER_PRESETS,
  AI_STORAGE_ERROR,
  WEB_AI_STORAGE_KEYS,
  clearWebAiValues,
  commitWebAiValues,
  configWrites,
  getWebAiMode,
  getWebAiProviderOrigin,
  normalizeWebAiDraft,
  readAiSetting,
  readAiValues,
  readCustomWebAiConfig,
  type AiStorageWrite,
} from './web-ai-core';

const MAX_WEB_AI_PROFILES = 12;

export class WebAiProfileLimitError extends Error {
  constructor() {
    super(`最多可保存 ${MAX_WEB_AI_PROFILES} 个 AI 方案，请先删除一个方案再新建。`);
  }
}

export interface AiConfigProfile extends Required<Pick<AiConfig, 'baseUrl' | 'apiKey' | 'model'>> {
  id: string;
  name: string;
  updatedAt: string;
}

function inferProfileName(baseUrl: string, model: string): string {
  const cleanUrl = baseUrl.trim().replace(/\/+$/, '');
  const preset = AI_PROVIDER_PRESETS.find((p) => p.baseUrl === cleanUrl);
  const cleanModel = model.trim();
  const label = [preset?.label, cleanModel].filter(Boolean).join(' · ');
  if (label) return label;
  try {
    const host = new URL(cleanUrl).hostname;
    if (host) return host;
  } catch {}
  return '默认配置';
}

function profileWrites(profiles: AiConfigProfile[], activeId: string | null): AiStorageWrite[] {
  return [[WEB_AI_STORAGE_KEYS.profiles, JSON.stringify(profiles)], [WEB_AI_STORAGE_KEYS.activeProfileId, activeId]];
}

function commitWebAiProfile(profiles: AiConfigProfile[], active: AiConfigProfile): void {
  if (!commitWebAiValues((storage) => [
    ...configWrites({ ...active, apiKey: active.apiKey ?? '' }, storage),
    ...profileWrites(profiles, active.id),
    [WEB_AI_STORAGE_KEYS.mode, 'custom'],
    [WEB_AI_STORAGE_KEYS.enabled, 'true'],
  ])) throw new Error(AI_STORAGE_ERROR);
}

export function loadWebAiProfiles(seedCurrentConfig = true): AiConfigProfile[] {
  try {
    const raw = readAiValues().getItem(WEB_AI_STORAGE_KEYS.profiles);
    const parsed: unknown = raw && JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed.filter((item): item is AiConfigProfile =>
      Boolean(item && typeof item === 'object' && typeof item.id === 'string' && typeof item.baseUrl === 'string' &&
        typeof item.model === 'string' && (item.apiKey === undefined || typeof item.apiKey === 'string')));

    const current = readCustomWebAiConfig();
    if (!getWebAiProviderOrigin(current.baseUrl)) return [];
    const seeded: AiConfigProfile = {
      ...current, id: 'default', name: inferProfileName(current.baseUrl, current.model),
      apiKey: current.apiKey ?? '', updatedAt: new Date().toISOString(),
    };
    if (seedCurrentConfig) commitWebAiValues(() => profileWrites([seeded], seeded.id), false);
    return [seeded];
  } catch {
    return [];
  }
}

export const getActiveWebAiProfileId = () => readAiSetting('activeProfileId') || null;

export function saveWebAiProfile(input: AiConfig & { id?: string; name?: string }): AiConfigProfile {
  const profiles = loadWebAiProfiles(false);
  const { baseUrl, model, apiKey = '' } = normalizeWebAiDraft(input);
  const id = input.id?.trim() || createClientId('prof');
  const index = profiles.findIndex((profile) => profile.id === id);
  if (index < 0 && profiles.length >= MAX_WEB_AI_PROFILES) throw new WebAiProfileLimitError();
  const name = input.name?.trim() || profiles[index]?.name || inferProfileName(baseUrl, model);
  const profile = { id, name, baseUrl, apiKey, model, updatedAt: new Date().toISOString() };
  profiles.splice(index < 0 ? profiles.length : index, index < 0 ? 0 : 1, profile);
  commitWebAiProfile(profiles, profile);
  return profile;
}

export function activateWebAiProfile(id: string): AiConfigProfile | null {
  const profiles = loadWebAiProfiles(false);
  const hit = profiles.find((p) => p.id === id);
  if (!hit) return null;
  if (!getWebAiProviderOrigin(hit.baseUrl)) {
    throw new Error('该 AI 方案的接口地址无效或不受支持，请编辑后重试。');
  }
  const normalized = normalizeWebAiDraft(hit);
  const active: AiConfigProfile = {
    ...hit,
    baseUrl: normalized.baseUrl,
    apiKey: normalized.apiKey ?? '',
    model: normalized.model,
  };
  commitWebAiProfile(profiles, active);
  return active;
}

export function deleteWebAiProfile(id: string): AiConfigProfile[] {
  const profiles = loadWebAiProfiles(false).filter((p) => p.id !== id);
  const currentActive = getActiveWebAiProfileId();
  const deletingActive = currentActive === id;
  const next = deletingActive ? profiles[0] : undefined;
  const nextActive = deletingActive ? next?.id ?? null : currentActive;
  const keepBuiltinMode = deletingActive && !next && getWebAiMode() === 'builtin';
  const clearWrites = keepBuiltinMode
    ? clearWebAiValues().filter(([key]) => key !== WEB_AI_STORAGE_KEYS.mode && key !== WEB_AI_STORAGE_KEYS.enabled)
    : clearWebAiValues();
  if (!commitWebAiValues((storage) => [
    ...profileWrites(profiles, nextActive),
    ...(deletingActive ? (next ? configWrites(next, storage) : clearWrites) : []),
  ])) throw new Error(AI_STORAGE_ERROR);
  return profiles;
}
