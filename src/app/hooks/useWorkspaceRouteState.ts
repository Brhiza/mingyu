import * as React from 'react';
import { type Method } from '../../method-meta';
import type { SynastryRelationship } from '../../systems/focus-presets';
import type { FortuneScope } from '../../systems/fortune/types';
import { type PersonalCase } from '../../web/workspace/cases-store';
import {
  isDivinationFormMethod, isPersonalChartMethod,
  type CompatibilityChartTabId, type DivinationFormMethod, type PersonalChartTabId,
} from '../../web/workspace/chart-tabs';
import {
  type AlmanacSubTabId, type DivinationCenterMethod, type NameCharSubTabId, type TopDomainId,
  type UtilityMainTabId, type WorkspaceRouteId,
} from '../workspace-catalog';
import { isCompatibilityEntry, isRangeEntry, isStandaloneHomeMethod, isUtilityResultMethod, parseWorkspaceLocation, type ParsedWorkspaceLocation } from '../workspace-router';
import type { WorkspacePreferences } from '../workspace-catalog';
import { subscribeSavedWorkspacePreferences } from './useWorkspacePreferences';

export function useWorkspaceRouteState(
  preferences: WorkspacePreferences,
) {

  const initialLocation = React.useMemo<ParsedWorkspaceLocation>(() => {
    const location = typeof window === 'undefined' ? undefined : window.location;
    const history = typeof window === 'undefined' ? undefined : window.history;
    return parseWorkspaceLocation(location?.pathname ?? '/', location?.search ?? '', preferences, history?.state);
  }, []);

  const [activeRoute, setActiveRoute] = React.useState<WorkspaceRouteId>(initialLocation.route);
  const [activeDomainHint, setActiveDomainHint] = React.useState<TopDomainId>(
    initialLocation.domainHint,
  );
  const [activeFeatureId, setActiveFeatureId] = React.useState<string>(initialLocation.featureId);
  const [activeMethod, setActiveMethod] = React.useState<Method>(initialLocation.method);
  const [preferredPersonalChartTab, setPreferredPersonalChartTab] =
    React.useState<PersonalChartTabId>(
      initialLocation.personalChartTab ?? preferences.defaultChartFeature,
    );
  const [compatibilityMethod, setCompatibilityMethod] =
    React.useState<CompatibilityChartTabId>(
      initialLocation.compatibilityMethod ?? 'bazi-synastry',
    );
  const [compatRelationship, setCompatRelationship] =
    React.useState<SynastryRelationship>('general');
  const [compatibilityEditSelf, setCompatibilityEditSelf] = React.useState<PersonalCase>();
  const [currentDivinationMethod, setCurrentDivinationMethod] =
    React.useState<DivinationCenterMethod>(
      initialLocation.divinationMethod ?? preferences.defaultDivinationFeature,
    );
  const [currentUtilityMainTab, setCurrentUtilityMainTab] =
    React.useState<UtilityMainTabId>(initialLocation.utilityMainTab ?? 'almanac');
  const [currentAlmanacSubTab, setCurrentAlmanacSubTab] =
    React.useState<AlmanacSubTabId>(initialLocation.almanacSubTab ?? 'almanac');
  const [currentNameCharSubTab, setCurrentNameCharSubTab] =
    React.useState<NameCharSubTabId>(initialLocation.nameCharSubTab ?? 'chinese-name');
  const [fortuneScope, setFortuneScope] = React.useState<FortuneScope>(
    initialLocation.fortuneScope ?? 'daily',
  );

  React.useLayoutEffect(() => subscribeSavedWorkspacePreferences((next, previous, restored) => {
    if (restored || next.defaultChartFeature !== previous.defaultChartFeature) {
      setPreferredPersonalChartTab(next.defaultChartFeature);
    }
    if (restored || next.defaultDivinationFeature !== previous.defaultDivinationFeature) {
      setCurrentDivinationMethod(next.defaultDivinationFeature);
    }
  }), []);

  const isCompatibilityMode = isCompatibilityEntry(activeFeatureId, activeMethod);
  const isRangeMode = isRangeEntry(activeFeatureId, activeMethod);
  const resolveActiveTopDomain = React.useCallback((): TopDomainId => {
    if (activeRoute === 'home') return 'home';
    if (activeRoute === 'fortune') return 'fortune';
    if (activeRoute === 'chat') return activeDomainHint === 'history' ? 'history' : 'home';
    if (activeRoute === 'history') return 'history';
    if (activeRoute === 'cases') return 'cases';
    if (activeRoute === 'me') return 'me';
    if (activeRoute === 'connect') return 'connect';
    if (activeRoute === 'tools' || activeRoute === 'utilities') return 'tools';
    if (activeRoute === 'chart-input' || activeRoute === 'time-reverse') return 'personal-chart';
    if (activeRoute === 'divination-input') {
      return isStandaloneHomeMethod(activeMethod) ? 'tools' : 'divination';
    }
    if (activeRoute === 'result') {
      if (isCompatibilityMode || isRangeMode) return 'personal-chart';
      if (activeDomainHint === 'utilities' || activeDomainHint === 'tools') return 'tools';
      if (isUtilityResultMethod(activeMethod, activeDomainHint) || isStandaloneHomeMethod(activeMethod)) {
        return 'tools';
      }
      if (isPersonalChartMethod(activeMethod) && activeDomainHint === 'personal-chart') {
        return 'personal-chart';
      }
      return 'divination';
    }
    return activeDomainHint;
  }, [activeRoute, activeDomainHint, activeMethod, isCompatibilityMode, isRangeMode]);
  const activeDomain = resolveActiveTopDomain();

  const activeDivMethod: DivinationFormMethod = isDivinationFormMethod(activeMethod)
    ? activeMethod
    : 'liuyao';
  const activeDivId: DivinationCenterMethod =
    currentDivinationMethod === 'number-energy' || activeMethod === 'number-energy'
      ? 'number-energy'
      : currentDivinationMethod === 'custom-oracle' ||
          String(activeMethod) === 'custom-oracle'
        ? 'custom-oracle'
        : activeDivMethod;

  return {
    initialLocation, activeRoute, activeDomainHint, activeMethod, activeFeatureId, fortuneScope,
    currentUtilityMainTab, currentAlmanacSubTab, currentNameCharSubTab, setCompatibilityEditSelf,
    setActiveRoute, setActiveFeatureId, setActiveMethod, setFortuneScope, setCurrentUtilityMainTab,
    setCurrentAlmanacSubTab, setCurrentNameCharSubTab, setActiveDomainHint, setCurrentDivinationMethod,
    compatibilityMethod, setPreferredPersonalChartTab, setCompatibilityMethod, setCompatRelationship,
    activeDomain, isCompatibilityMode, isRangeMode, preferredPersonalChartTab, currentDivinationMethod,
    compatRelationship, compatibilityEditSelf, activeDivId, activeDivMethod,
  };
}
