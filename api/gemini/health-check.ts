import {
  createProtectedGeminiHandler,
  handleHealthCheck,
} from '../_lib/geminiHandlers';

export default createProtectedGeminiHandler(handleHealthCheck);
