import {
  createProtectedGeminiHandler,
  handleExtractEnquiry,
} from '../_lib/geminiHandlers.js';

export default createProtectedGeminiHandler(handleExtractEnquiry);
