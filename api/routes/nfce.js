import express from 'express';
import {
  emitirNfce,
  emitirNfe,
  getDetails,
  generatePdf,
  baixarDanfeA4,
  baixarXmlDocumento,
  sendPdfEmail,
  cancelarDocumento,
  enviarCartaCorrecao,
  inutilizarFaixa,
  listarDocumentosFiscais,
  ativarContingencia,
  desativarContingencia,
  listarContingencias,
  emitirNfceContingencia,
  retentarContingencia,
  inutilizarContingencia
} from '../controllers/NfceController.js';
import { listXmlFolders, exportXmls } from '../controllers/ExportController.js';

const router = express.Router();

// ── Rotas fixas (antes de /:saleId) ──
router.post('/emitir', emitirNfce);
router.post('/nfe/emitir', emitirNfe);
router.post('/inutilizar', inutilizarFaixa);
router.get('/documentos', listarDocumentosFiscais);
router.get('/xml-folders', listXmlFolders);
router.post('/export-xmls', exportXmls);

// ── Rotas de Contingência Offline / Fila Offline ──
router.post('/contingencia/ativar', ativarContingencia);
router.post('/contingencia/desativar', desativarContingencia);
router.get('/contingencia/lista', listarContingencias);
router.post('/contingencia/emitir', emitirNfceContingencia);
router.post('/contingencia/:nfceId/retentar', retentarContingencia);
router.post('/contingencia/:nfceId/inutilizar', inutilizarContingencia);

// ── Rotas por venda / chave / ID ──
router.get('/:saleId/pdf', generatePdf);
router.get('/:saleId/danfe-a4', baixarDanfeA4);
router.get('/:saleId/xml', baixarXmlDocumento);
router.post('/:saleId/send-email', sendPdfEmail);
router.post('/:saleId/cancelar', cancelarDocumento);
router.post('/:saleId/cce', enviarCartaCorrecao);
router.get('/:saleId', getDetails);

export default router;
