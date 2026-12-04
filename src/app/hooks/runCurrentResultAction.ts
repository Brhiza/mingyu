import { toast } from '../../components/ui/toast';
import type { AsyncGenerationToken, createAsyncGeneration } from '../../lib/async-generation';

export async function runCurrentResultAction(
  generation: ReturnType<typeof createAsyncGeneration>,
  failureMessage: string,
  action: (token: AsyncGenerationToken, isCurrent: () => boolean) => Promise<void>,
): Promise<void> {
  const token = generation.begin();
  const isCurrent = () => generation.isCurrent(token);
  try {
    await action(token, isCurrent);
  } catch {
    if (isCurrent()) toast.error(failureMessage);
  }
}
