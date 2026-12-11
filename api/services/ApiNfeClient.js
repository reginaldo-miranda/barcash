/**
 * ApiNfeClient.js
 * Cliente HTTP (BFF/Adapter) do BarCash para o microsserviço fiscal api-nfe.
 * - Lê URL e X-API-Key do AppSetting (com fallback para .env)
 * - Nunca expõe credenciais ao frontend/mobile
 * - Suporta NFC-e (65), NF-e (55), Contingência, Cancelamento, CC-e, Inutilização,
 *   Cadastro de Empresa, Upload de Certificado A1 e Download de XML/PDF.
 */

import axios from 'axios';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import prisma from '../lib/prisma.js';
import {
  cleanDigits,
  buildCompanyApiNfePayload,
  buildSaleFiscalPayload,
  extractApiError,
  extractQrCodeFromXml,
  isNetworkError,
  mapApiNfeStatusToLocal
} from './ApiNfeMapper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SETTING_KEYS = {
  URL: 'api_nfe_url',
  KEY: 'api_nfe_key',
  AUTO_CONTINGENCY: 'api_nfe_auto_contingency'
};

function normalizeBaseUrl(url) {
  return String(url || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/^(https?:\/\/)localhost(?=[:/]|$)/i, '$1127.0.0.1');
}

async function getSetting(key) {
  try {
    const row = await prisma.appSetting.findUnique({ where: { key } });
    return row?.value ?? '';
  } catch {
    return '';
  }
}

async function setSetting(key, value) {
  await prisma.appSetting.upsert({
    where: { key },
    update: { value: String(value ?? '') },
    create: { key, value: String(value ?? '') }
  });
}

export async function getApiNfeSettings() {
  const [dbUrl, dbKey, dbAutoCont] = await Promise.all([
    getSetting(SETTING_KEYS.URL),
    getSetting(SETTING_KEYS.KEY),
    getSetting(SETTING_KEYS.AUTO_CONTINGENCY)
  ]);

  const url = normalizeBaseUrl(dbUrl || process.env.API_NFE_URL || '');
  const apiKey = String(dbKey || process.env.API_NFE_KEY || '').trim();
  const autoContingency = dbAutoCont !== ''
    ? dbAutoCont === 'true'
    : String(process.env.API_NFE_AUTO_CONTINGENCY || 'true').toLowerCase() !== 'false';

  return {
    url,
    apiKey,
    autoContingency,
    configured: Boolean(url && apiKey),
    source: {
      url: dbUrl ? 'database' : (process.env.API_NFE_URL ? 'env' : 'none'),
      apiKey: dbKey ? 'database' : (process.env.API_NFE_KEY ? 'env' : 'none')
    }
  };
}

export async function saveApiNfeSettings({ url, apiKey, autoContingency }) {
  if (url !== undefined) {
    await setSetting(SETTING_KEYS.URL, normalizeBaseUrl(url));
  }
  if (apiKey !== undefined && apiKey !== '**********') {
    await setSetting(SETTING_KEYS.KEY, String(apiKey).trim());
  }
  if (autoContingency !== undefined) {
    await setSetting(SETTING_KEYS.AUTO_CONTINGENCY, autoContingency ? 'true' : 'false');
  }
  return getApiNfeSettings();
}

export function saveXmlLocally(company, chave, xmlContent) {
  if (!chave || !xmlContent) return null;
  let xmlDir;
  if (company?.xmlFolder && String(company.xmlFolder).trim() !== '') {
    const now = new Date();
    const months = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
    const subfolder = `${months[now.getMonth()]}${now.getFullYear()}`;
    xmlDir = path.join(company.xmlFolder, subfolder);
    try {
      fs.mkdirSync(xmlDir, { recursive: true });
    } catch (e) {
      console.error(`[ApiNfeClient] Falha ao criar pasta ${xmlDir}, usando padrão:`, e.message);
      xmlDir = path.join(__dirname, '../../xml_nfce');
    }
  } else {
    xmlDir = path.join(__dirname, '../../xml_nfce');
  }

  fs.mkdirSync(xmlDir, { recursive: true });
  const finalPath = path.join(xmlDir, `${chave}.xml`);
  fs.writeFileSync(finalPath, xmlContent, 'utf8');
  return finalPath;
}

function isLocalUrl(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(String(url || '').trim());
}

class ApiNfeClient {
  async createHttp(overrideConfig = null, timeoutMs = 25000) {
    const cfg = overrideConfig || await getApiNfeSettings();
    const baseURL = normalizeBaseUrl(cfg.url);
    const apiKey = String(cfg.apiKey || '').trim();

    if (!baseURL || !apiKey) {
      const err = new Error('Integração com a api-nfe não configurada. Informe URL e X-API-Key nas Configurações ou .env.');
      err.code = 'API_NFE_NOT_CONFIGURED';
      throw err;
    }

    return axios.create({
      baseURL,
      timeout: timeoutMs,
      ...(isLocalUrl(baseURL) ? { proxy: false } : {}),
      headers: {
        'X-API-Key': apiKey,
        'X-Sistema-Origem': 'appBarCashFb'
      }
    });
  }

  async testConnection({ url, apiKey } = {}) {
    const current = await getApiNfeSettings();
    const targetUrl = normalizeBaseUrl(url || current.url);
    const targetKey = (apiKey && apiKey !== '**********') ? String(apiKey).trim() : current.apiKey;

    if (!targetUrl) {
      throw new Error('Informe a URL da api-nfe (ex: https://nfe.seudominio.com.br).');
    }

    const proxyOpt = isLocalUrl(targetUrl) ? { proxy: false } : {};
    const healthResp = await axios.get(`${targetUrl}/health`, { timeout: 10000, ...proxyOpt });
    let authOk = false;
    let empresasCount = 0;

    if (targetKey) {
      const empresasResp = await axios.get(`${targetUrl}/v1/empresas`, {
        timeout: 10000,
        ...proxyOpt,
        headers: {
          'X-API-Key': targetKey,
          'X-Sistema-Origem': 'appBarCashFb'
        }
      });
      authOk = true;
      empresasCount = Array.isArray(empresasResp.data) ? empresasResp.data.length : 0;
    }

    return {
      ok: true,
      health: healthResp.data,
      authOk,
      empresasCount
    };
  }

  async upsertEmpresa(company, extra = {}) {
    const http = await this.createHttp(null, 15000);
    const payload = buildCompanyApiNfePayload(company, extra);
    const { data } = await http.post('/v1/empresas', payload);
    return data;
  }

  async atualizarConfigEmpresa(cnpj, config) {
    const http = await this.createHttp(null, 15000);
    const clean = cleanDigits(cnpj);
    const { data } = await http.patch(`/v1/empresas/${clean}/config`, config);
    return data;
  }

  async configurarSequencia(cnpj, { modelo = '65', serie = 1, ultimoNumero = 0 }) {
    const http = await this.createHttp(null, 15000);
    const clean = cleanDigits(cnpj);
    const { data } = await http.put(`/v1/empresas/${clean}/sequencia`, {
      modelo: String(modelo),
      serie: Number(serie),
      ultimoNumero: Math.max(0, Number(ultimoNumero) || 0)
    });
    return data;
  }

  async uploadCertificado(cnpj, filePath, senha = '', originalName = 'certificado.pfx') {
    const cfg = await getApiNfeSettings();
    if (!cfg.configured) {
      const err = new Error('Integração com a api-nfe não configurada.');
      err.code = 'API_NFE_NOT_CONFIGURED';
      throw err;
    }

    const clean = cleanDigits(cnpj);
    const buffer = fs.readFileSync(filePath);
    const form = new FormData();
    form.append('certificado', new Blob([buffer], { type: 'application/x-pkcs12' }), originalName || 'certificado.pfx');
    form.append('senha', String(senha || ''));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      const response = await fetch(`${cfg.url}/v1/empresas/${clean}/certificado`, {
        method: 'POST',
        headers: {
          'X-API-Key': cfg.apiKey,
          'X-Sistema-Origem': 'appBarCashFb'
        },
        body: form,
        signal: controller.signal
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) {
        const err = new Error(json.error || json.message || `Falha no upload do certificado (HTTP ${response.status}).`);
        err.response = { status: response.status, data: json };
        throw err;
      }
      return json;
    } finally {
      clearTimeout(timer);
    }
  }

  async statusCertificado(cnpj) {
    const http = await this.createHttp(null, 10000);
    const clean = cleanDigits(cnpj);
    const { data } = await http.get(`/v1/empresas/${clean}/certificado`);
    return data;
  }

  async consultarCnpj(cnpj) {
    const http = await this.createHttp(null, 12000);
    const clean = cleanDigits(cnpj);
    const { data } = await http.get(`/v1/consulta-cnpj/${clean}`);
    return data;
  }

  async emitirNfce(payload) {
    const http = await this.createHttp(null, 30000);
    const { data } = await http.post('/v1/nfce/emitir', payload);
    return data;
  }

  async emitirNfe(payload) {
    const http = await this.createHttp(null, 30000);
    const { data } = await http.post('/v1/nfe/emitir', payload);
    return data;
  }

  async listarDocumentos(params = {}) {
    const http = await this.createHttp(null, 15000);
    const { data } = await http.get('/v1/documentos', { params });
    return data;
  }

  async buscarDocumento(chaveOuId) {
    const http = await this.createHttp(null, 15000);
    const { data } = await http.get(`/v1/documentos/${encodeURIComponent(chaveOuId)}`);
    return data;
  }

  async baixarXml(chaveOuId) {
    const http = await this.createHttp(null, 20000);
    const { data } = await http.get(`/v1/documentos/${encodeURIComponent(chaveOuId)}/xml`, {
      responseType: 'text'
    });
    return typeof data === 'string' ? data : String(data || '');
  }

  async baixarPdf(chaveOuId) {
    const http = await this.createHttp(null, 30000);
    const { data } = await http.get(`/v1/documentos/${encodeURIComponent(chaveOuId)}/pdf`, {
      responseType: 'arraybuffer'
    });
    return Buffer.from(data);
  }

  async cancelarDocumento(chaveOuId, justificativa) {
    const http = await this.createHttp(null, 30000);
    const { data } = await http.post(`/v1/documentos/${encodeURIComponent(chaveOuId)}/cancelar`, {
      justificativa
    });
    return data;
  }

  async cartaCorrecao(chaveOuId, correcao) {
    const http = await this.createHttp(null, 30000);
    const { data } = await http.post(`/v1/documentos/${encodeURIComponent(chaveOuId)}/cce`, {
      correcao
    });
    return data;
  }

  async retentarContingencia(chaveOuId) {
    const http = await this.createHttp(null, 30000);
    const { data } = await http.post(`/v1/documentos/${encodeURIComponent(chaveOuId)}/retentar`);
    return data;
  }

  async inutilizarNumeracao({ empresaCnpj, modelo = '65', serie = 1, numeroInicial, numeroFinal, justificativa }) {
    const http = await this.createHttp(null, 30000);
    const { data } = await http.post('/v1/inutilizar', {
      empresaCnpj: cleanDigits(empresaCnpj),
      modelo: String(modelo),
      serie: Number(serie),
      numeroInicial: Number(numeroInicial),
      numeroFinal: Number(numeroFinal),
      justificativa
    });
    return data;
  }

  /**
   * Sincroniza dados cadastrais e fiscais da Company do BarCash com a api-nfe.
   * Por segurança, só envia PUT /sequencia quando `syncSequence === true`
   * (evita retroceder numeração ao editar nome/endereço/logo da empresa).
   */
  async syncCompanyToApiNfe(company, { syncSequence = false, modeloSequencia = '65', serie, ultimoNumero } = {}) {
    const cfg = await getApiNfeSettings();
    if (!cfg.configured) return { skipped: true, reason: 'not_configured' };

    const cleanCnpj = cleanDigits(company?.cnpj);
    if (cleanCnpj.length !== 14 || /^0+$/.test(cleanCnpj)) {
      return { skipped: true, reason: 'invalid_cnpj' };
    }

    const reformaSetting = await getSetting('reforma_tributaria_ativa');
    const reformaAtiva = reformaSetting === 'true';

    const empresa = await this.upsertEmpresa(company, {
      autoContingency: cfg.autoContingency,
      reformaAtiva
    });

    let sequencia = null;
    if (syncSequence) {
      const targetSerie = Number(serie ?? company.serieNfce ?? 1);
      const targetUltimo = ultimoNumero !== undefined
        ? Number(ultimoNumero)
        : Math.max(0, (Number(company.numeroInicialNfce || 1)) - 1);
      sequencia = await this.configurarSequencia(cleanCnpj, {
        modelo: String(modeloSequencia),
        serie: targetSerie,
        ultimoNumero: targetUltimo
      });
    }

    return { skipped: false, empresa, sequencia };
  }
}

const apiNfeClient = new ApiNfeClient();

export {
  apiNfeClient,
  buildSaleFiscalPayload,
  cleanDigits,
  extractApiError,
  extractQrCodeFromXml,
  isNetworkError,
  mapApiNfeStatusToLocal
};
export default apiNfeClient;
