import * as React from 'react';
import type { SynastryRelationship } from '../../../systems/focus-presets';
import type { InspirationContextMode, InspirationMethod } from '../../../web/workspace/inspiration-library-data';
import { type AiChatMessage, type ChartFollowUp } from './AiReadingBlocks';
import type { ChartReadingMemory } from './chart-reading-persistence';

export interface ChartReadingCopyAction {
  text: string;
  disabled?: boolean;
  copied?: boolean;
  onCopy?: () => void;
  onCopied?: () => void;
}

export interface ChartReadingExpandAction {
  expanded: boolean;
  onToggle: () => void;
}

export interface ReadingPanelProps {
  variant: 'result' | 'dock';
  prompt: string;
  readingKey?: string;
  context?: string;
  boardSignature?: string;
  followUps?: readonly ChartFollowUp[];
  initialReading?: ChartReadingMemory;
  onSave?: (memory: ChartReadingMemory, key?: string) => boolean | Promise<boolean>;
  onClear?: (key?: string) => boolean | Promise<boolean>;
  onExport?: (turns: AiChatMessage[]) => void;
  onQuestion?: (question: string) => void;
  onEngage?: () => void;
  onConfigure?: () => void;
  onBackToBoard?: () => void;
  copyPrompt?: ChartReadingCopyAction;
  expandControl?: ChartReadingExpandAction;
  initialQuestion?: string;
  autoStartToken?: number;
  autoStartPending?: boolean;
  onAutoStartConsumed?: (token: number) => void;
  inspiration?: { method: InspirationMethod; mode?: InspirationContextMode; compatRelationship?: SynastryRelationship };
  headerActions?: React.ReactNode;
  children?: React.ReactNode;
}
