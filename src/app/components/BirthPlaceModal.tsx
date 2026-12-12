import type { PlaceModalSession } from '../contexts/WorkspaceModalContext';
import { useBirthPlaceController } from './birth-place-controller';
import { BirthPlaceView } from './BirthPlaceView';

export function BirthPlaceModal({ session }: { session: PlaceModalSession }) {
  const controller = useBirthPlaceController(session);
  return <BirthPlaceView observer={session.options.purpose === 'observer'} controller={controller} />;
}
