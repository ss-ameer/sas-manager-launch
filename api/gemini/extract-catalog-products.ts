import {
  createProtectedGeminiHandler,
  handleExtractCatalogProducts,
} from '../_lib/geminiHandlers.js';

export default createProtectedGeminiHandler(handleExtractCatalogProducts);
