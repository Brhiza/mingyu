import * as React from 'react';
import type { BirthPlaceModalController } from '../contexts/WorkspaceModalContext';
import {
  createDefaultPersonalCase,
  getPersonalCaseById,
  savePersonalCase,
  withCaseRecordsWriteLock,
  type PersonalCase,
} from '../../web/workspace/cases-store';
import { PersonFormCard } from './person/PersonFormCard';
import type { PersonFormCardHandle } from './person/person-form-helpers';
import { formatFixedTimezoneOffset } from '../../systems/shared/civil-time';
import {
  listCaseBirthRepeatedOffsets,
  selectRepeatedCivilTimeOffset,
} from '../../web/workspace/case-birth';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Select,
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
  const [livePerson, setLivePerson] = React.useState<PersonalCase>(initialCase);
  React.useEffect(() => {
    if (open) setLivePerson(initialCase);
  }, [open, initialCase]);

  const repeatedOffsets = React.useMemo(() => listCaseBirthRepeatedOffsets(livePerson), [livePerson]);
  const selectedRepeatedOffset = selectRepeatedCivilTimeOffset(repeatedOffsets, livePerson.timezone);
  const needsRepeatedOffsetChoice = repeatedOffsets.length > 0 && selectedRepeatedOffset === undefined;

  const savingRef = React.useRef(false);
  const handleSave = async (saveAs = false) => {
    if (savingRef.current) return;
    if (needsRepeatedOffsetChoice) {
      setErrorText('请选择出生时间的夏令时回拨偏移。');
      return;
    }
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
        return savePersonalCase(input, saveAs ? undefined : initialCase.id, saveAs ? null : baseCase ?? initialCase, validation);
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
              onChange={(next) => setLivePerson(next)}
            />
          ) : null}
          {open && repeatedOffsets.length > 0 ? (
            <label className="grid gap-1 text-xs text-[var(--text-secondary)]">
              出生时间夏令时回拨偏移
              <Select
                className="workspace-ui-control"
                value={selectedRepeatedOffset ?? ''}
                onChange={(event) => {
                  const timezone = event.target.value ? Number(event.target.value) : undefined;
                  cardRef.current?.updatePerson({ timezone });
                  setLivePerson((prev) => ({ ...prev, timezone }));
                }}
              >
                <option value="">选择回拨前或回拨后</option>
                {repeatedOffsets.map((offset, index) => (
                  <option key={offset} value={offset}>
                    {index === 0 ? '回拨前' : '回拨后'} UTC{formatFixedTimezoneOffset(offset)}
                  </option>
                ))}
              </Select>
            </label>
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
            <Button variant="secondary" size="md" onClick={() => handleSave(true)} disabled={needsRepeatedOffsetChoice}>另存为新档案</Button>
          ) : null}
          <Button variant="primary" size="md" onClick={() => handleSave()} disabled={needsRepeatedOffsetChoice}>
            保存档案
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
