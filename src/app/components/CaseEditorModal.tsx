import * as React from 'react';
import type { BirthPlaceModalController } from '../contexts/WorkspaceModalContext';
import {
  createDefaultPersonalCase,
  getPersonalCaseById,
  setActiveCaseId,
  savePersonalCase,
  withCaseRecordsWriteLock,
  type PersonalCase,
} from '../../web/workspace/cases-store';
import { PersonFormCard } from './person/PersonFormCard';
import type { PersonFormCardHandle } from './person/person-form-helpers';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/index';

export interface CaseEditorModalProps {
  open: boolean;
  editingCase: PersonalCase | null;
  birthPlaceModal: BirthPlaceModalController;
  onClose: () => void;
  onSaved: (saved: PersonalCase) => void;
}

export function CaseEditorModal({
  open,
  editingCase,
  birthPlaceModal,
  onClose,
  onSaved,
}: CaseEditorModalProps) {
  const cardRef = React.useRef<PersonFormCardHandle | null>(null);
  const [errorText, setErrorText] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (open) setErrorText(null);
  }, [open, editingCase]);

  const initialCase = React.useMemo(
    () => editingCase ?? createDefaultPersonalCase({ id: '', name: '' }),
    [editingCase],
  );

  const savingRef = React.useRef(false);
  const handleSave = async (saveAs = false) => {
    if (savingRef.current) return;
    const card = cardRef.current;
    if (!card) return;
    const val = card.validate();
    if (!val.ok) {
      setErrorText(val.message);
      return;
    }
    let saved: PersonalCase;
    savingRef.current = true;
    try {
      const { input, baseCase, validation } = card.getSaveDraft();
      const commit = () => {
        const record = savePersonalCase(input, saveAs ? undefined : initialCase.id, saveAs ? null : baseCase ?? initialCase, validation);
        setActiveCaseId(record.id);
        return record;
      };
      const pending = withCaseRecordsWriteLock(commit);
      saved = pending instanceof Promise ? await pending : pending;
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '档案保存失败，请重试。');
      return;
    } finally {
      savingRef.current = false;
    }
    onSaved(saved);
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="case-editor-modal max-w-[720px]">
        <DialogHeader className="case-editor-head pr-12">
          <DialogTitle id="case-editor-title">
            {editingCase ? '编辑个人生辰档案' : '新建个人生辰档案'}
          </DialogTitle>
        </DialogHeader>

        <DialogBody className="case-editor-body grid gap-2.5 ">
          {open ? (
            <PersonFormCard
              key={editingCase?.id ?? '__new__'}
              ref={cardRef}
              role="self"
              sectionTitle="出生资料"
              initialCase={initialCase}
              showCasePickerButton={false}
              showSaveToCaseOption={false}
              birthPlaceModal={birthPlaceModal}
            />
          ) : null}
          {errorText ? (
            <div className="workspace-ui-form-error mt-3">{errorText}</div>
          ) : null}
        </DialogBody>

        <DialogFooter className="case-editor-actions">
          <Button variant="secondary" size="md" onClick={onClose}>
            取消
          </Button>
          {errorText && editingCase && !getPersonalCaseById(editingCase.id) ? (
            <Button variant="secondary" size="md" onClick={() => handleSave(true)}>另存为新档案</Button>
          ) : null}
          <Button variant="primary" size="md" onClick={() => handleSave()}>
            保存档案
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
