import {
  createProtectedGeminiHandler,
  handleHealthCheck,
} from '../_lib/geminiHandlers.js';

export default createProtectedGeminiHandler(handleHealthCheck);
