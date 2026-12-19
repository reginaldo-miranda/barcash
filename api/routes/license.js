import express from 'express';
import keyGuardService, { getKeyGuardConfig, saveKeyGuardConfig } from '../services/KeyGuardService.js';

const router = express.Router();

function extractErr(err, fallback) {
  return err?.response?.data?.error || err?.response?.data?.message || err?.message || fallback;
}

router.get('/status', async (req, res) => {
  try {
    const status = await keyGuardService.verifyCurrentLicense({ triggerBackgroundHeartbeat: true });
    const cfg = await getKeyGuardConfig();
    res.json({
      ok: true,
      ...status,
      config: {
        apiUrl: cfg.apiUrl,
        productSlug: cfg.productSlug,
        hasPublicKey: Boolean(cfg.publicKeyPem),
        configured: cfg.configured
      }
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: extractErr(err, 'Erro ao verificar licença.') });
  }
});

router.post('/config', async (req, res) => {
  try {
    const { apiUrl, productSlug, publicKeyPem } = req.body || {};
    const saved = await saveKeyGuardConfig({ apiUrl, productSlug, publicKeyPem });
    const status = await keyGuardService.verifyCurrentLicense({ triggerBackgroundHeartbeat: false });
    res.json({
      ok: true,
      message: 'Configuração do KeyGuard salva com sucesso.',
      config: {
        apiUrl: saved.apiUrl,
        productSlug: saved.productSlug,
        hasPublicKey: Boolean(saved.publicKeyPem),
        configured: saved.configured
      },
      status
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: extractErr(err, 'Erro ao salvar configuração do KeyGuard.') });
  }
});

router.post('/activate', async (req, res) => {
  try {
    const { licenseKey } = req.body || {};
    if (!licenseKey || String(licenseKey).trim().length < 5) {
      return res.status(400).json({ ok: false, error: 'Informe uma chave de licença válida.' });
    }
    const status = await keyGuardService.activate(licenseKey);
    res.json({ ok: status.valid, ...status });
  } catch (err) {
    res.status(err?.response?.status || 400).json({
      ok: false,
      error: extractErr(err, 'Não foi possível ativar a licença.')
    });
  }
});

router.post('/trial', async (req, res) => {
  try {
    const { customerEmail } = req.body || {};
    const status = await keyGuardService.startTrial(customerEmail);
    res.json({ ok: status.valid, ...status });
  } catch (err) {
    res.status(err?.response?.status || 400).json({
      ok: false,
      error: extractErr(err, 'Não foi possível iniciar o período de avaliação.')
    });
  }
});

router.post('/validate', async (req, res) => {
  try {
    const status = await keyGuardService.validateOnline();
    res.json({ ok: status.valid, ...status });
  } catch (err) {
    res.status(err?.response?.status || 400).json({
      ok: false,
      error: extractErr(err, 'Não foi possível validar a licença online.')
    });
  }
});

router.post('/deactivate', async (req, res) => {
  try {
    const status = await keyGuardService.deactivate();
    res.json({ ok: true, ...status });
  } catch (err) {
    res.status(400).json({ ok: false, error: extractErr(err, 'Erro ao desativar licença.') });
  }
});

router.post('/request-support', async (req, res) => {
  try {
    const { companyName, contactEmail, contactPhone, notes } = req.body || {};
    if (!companyName || String(companyName).trim().length < 2) {
      return res.status(400).json({ ok: false, error: 'Informe o nome da empresa ou cliente.' });
    }
    const hasEmail = Boolean(contactEmail && String(contactEmail).trim().length > 0);
    const hasPhone = Boolean(contactPhone && String(contactPhone).trim().length > 0);
    if (!hasEmail && !hasPhone) {
      return res.status(400).json({ ok: false, error: 'Informe um e-mail ou WhatsApp/telefone para contato.' });
    }
    const result = await keyGuardService.requestSupportLicense({
      companyName,
      contactEmail,
      contactPhone,
      notes
    });
    res.json(result);
  } catch (err) {
    res.status(err?.response?.status || 400).json({
      ok: false,
      error: extractErr(err, 'Não foi possível enviar a solicitação ao suporte.')
    });
  }
});

export default router;
