import { useState, type ChangeEvent, type KeyboardEvent } from 'react';
import type { PromptDeliveryPanelProps } from './PromptDeliveryPanel';

export function usePromptDelivery({
  promptText, disabled = false, onShare, question, questionPlaceholder = '选填：写清想问的事',
  onChangeQuestion, onBlurQuestion, onCommitQuestion, supplementary, onChangeSupplementary,
}: PromptDeliveryPanelProps) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

  return {
    previewOpen,
    previewVisible: previewOpen && Boolean(promptText),
    togglePreview: () => setPreviewOpen((open) => !open),
    share: { promptText, disabled: disabled || !promptText, onShare },
    canClearQuestion: Boolean(question.trim()),
    clearQuestion: () => {
      onChangeQuestion('');
      onCommitQuestion?.();
    },
    questionField: {
      rows: 3,
      value: question,
      'aria-label': '输入所问之事（选填）',
      placeholder: questionPlaceholder,
      onChange: (event: ChangeEvent<HTMLTextAreaElement>) => onChangeQuestion(event.currentTarget.value),
      onBlur: onBlurQuestion,
      onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (onCommitQuestion && event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault();
          onCommitQuestion();
        }
      },
    },
    contextDrawer: {
      values: supplementary,
      onChange: onChangeSupplementary,
      open: guideOpen,
      onToggle: () => setGuideOpen((open) => !open),
    },
  };
}
