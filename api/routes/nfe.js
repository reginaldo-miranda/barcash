import express from 'express';
import {
  emitirNfe,
  getDetails,
  baixarDanfeA4,
  baixarXmlDocumento,
  cancelarDocumento,
  enviarCartaCorrecao,
  inutilizarFaixa,
  listarDocumentosFiscais
} from '../controllers/NfceController.js';

const router = express.Router();

router.post('/emitir', emitirNfe);
router.post('/inutilizar', inutilizarFaixa);
router.get('/documentos', listarDocumentosFiscais);
router.get('/:chaveOuId/pdf', baixarDanfeA4);
router.get('/:chaveOuId/xml', baixarXmlDocumento);
router.post('/:chaveOuId/cancelar', cancelarDocumento);
router.post('/:chaveOuId/cce', enviarCartaCorrecao);
router.get('/:saleId', getDetails);

export default router;
