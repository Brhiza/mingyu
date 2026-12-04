import catalog from './data/ordinary-adjudication-catalog.json';
import type {
  LiurenOrdinaryTransmissionCandidate,
  LiurenOrdinaryTransmissionStage,
} from './types';

const STAGE_LABELS: Record<LiurenOrdinaryTransmissionStage['id'], string> = catalog.STAGE_LABELS as Record<LiurenOrdinaryTransmissionStage['id'], string>;

const STAGE_STATUS_LABELS: Record<LiurenOrdinaryTransmissionStage['status'], string> = catalog.STAGE_STATUS_LABELS as Record<LiurenOrdinaryTransmissionStage['status'], string>;

const CANDIDATE_STATUS_LABELS: Record<LiurenOrdinaryTransmissionCandidate['status'], string> = catalog.CANDIDATE_STATUS_LABELS as Record<LiurenOrdinaryTransmissionCandidate['status'], string>;

export function getLiurenOrdinaryStageLabel(stage: LiurenOrdinaryTransmissionStage) {
  return STAGE_LABELS[stage.id];
}

export function getLiurenOrdinaryStageStatusLabel(stage: LiurenOrdinaryTransmissionStage) {
  return STAGE_STATUS_LABELS[stage.status];
}

export function getLiurenOrdinaryCandidateStatusLabel(
  candidate: LiurenOrdinaryTransmissionCandidate,
) {
  return CANDIDATE_STATUS_LABELS[candidate.status];
}

export function formatLiurenOrdinaryStage(stage: LiurenOrdinaryTransmissionStage) {
  return `${getLiurenOrdinaryStageLabel(stage)}：${getLiurenOrdinaryStageStatusLabel(stage)}；${stage.reason}`;
}
