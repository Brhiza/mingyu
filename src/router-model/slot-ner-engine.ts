import { registerSlotExtractor } from './runtime-hook';
import { extractSlots } from './slot-ner-inference';

export { extractSlots, predictSlotTagIds } from './slot-ner-inference';

registerSlotExtractor((text) => extractSlots(text));
