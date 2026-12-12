import { registerMultiTaskPredictor, registerSemanticEmbedder } from './runtime-hook';
import { predictQueryMultiTask, embedQuery } from './neural-inference';

export { softmax } from './model-kernels';
export { fnv1a32, getModelMethods, predictMultiTaskFromTokens, predictQueryMultiTask, embedQuery } from './neural-inference';

registerMultiTaskPredictor((query, options) => predictQueryMultiTask(query, options));
registerSemanticEmbedder((query) => embedQuery(query));
