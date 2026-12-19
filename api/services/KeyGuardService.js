/**
 * KeyGuardService.js
 * Cliente e validador de licenças do BarCash integrado ao KeyGuard.
 * - Usa crypto nativo do Node.js (Ed25519 / EdDSA) sem dependências extras
 * - Persiste token, publicKeyPem e lastSeen no AppSetting (sobrevive a atualizações)
 * - Modo seguro: se KEYGUARD_API_URL não estiver configurada, não bloqueia o sistema
 */

import crypto from 'crypto';
import os from 'os';
import { execSync } from 'child_process';
import fs from 'fs';
import axios from 'axios';
import prisma from '../lib/prisma.js';

const SETTING_KEYS = {
  API_URL: 'keyguard_api_url',
  PRODUCT_SLUG: 'keyguard_product_slug',
  PUBLIC_KEY_PEM: 'keyguard_public_key_pem',
  TOKEN: 'keyguard_token',
  LAST_SEEN: 'keyguard_last_seen'
};

const DEFAULT_KEYGUARD_API_URL = 'https://keyguard.177-153-35-25.sslip.io';
const DEFAULT_KEYGUARD_PRODUCT_SLUG = 'barcash';
const DEFAULT_KEYGUARD_PUBLIC_KEY_PEM = [
  '-----BEGIN PUBLIC KEY-----',
  'MCowBQYDK2VwAyEARmzsuhH9SrCumFLIk0IAddx5FXXt3bDFGQ/1+lG/Q2U=',
  '-----END PUBLIC KEY-----'
].join('\n');

function normalizeUrl(url) {
  return String(url || '')
    .trim()
    .replace(/\/+$/, '')
    .replace(/^(https?:\/\/)localhost(?=[:/]|$)/i, '$1127.0.0.1');
}

function isLocalUrl(url) {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(String(url || '').trim());
}

function tryExec(cmd) {
  try {
    return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

export function getHardwareId() {
  const platform = os.platform();
  let rawId = '';

  if (platform === 'win32') {
    const regOut = tryExec('reg query "HKEY_LOCAL_MACHINE\\SOFTWARE\\Microsoft\\Cryptography" /v MachineGuid');
    const match = regOut.match(/MachineGuid\s+REG_SZ\s+([^\r\n]+)/i);
    rawId = match ? match[1].trim() : '';
  } else if (platform === 'darwin') {
    const ioregOut = tryExec('ioreg -rd1 -c IOPlatformExpertDevice | grep IOPlatformUUID');
    const match = ioregOut.match(/"IOPlatformUUID"\s*=\s*"([^"]+)"/);
    rawId = match ? match[1].trim() : '';
  } else if (platform === 'linux') {
    if (fs.existsSync('/etc/machine-id')) {
      rawId = fs.readFileSync('/etc/machine-id', 'utf8').trim();
    }
  }

  const fingerprintSource = `${platform}:${rawId || os.hostname()}:${os.arch()}`;
  return crypto.createHash('sha256').update(fingerprintSource).digest('hex');
}

export function decodeBase64PublicKeyIfNeeded(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (val.includes('BEGIN PUBLIC KEY')) return val;
  try {
    const decoded = Buffer.from(val, 'base64').toString('utf8').trim();
    if (decoded.includes('BEGIN PUBLIC KEY')) return decoded;
  } catch {}
  return val;
}

/**
 * Verifica um JWT assinado com Ed25519 (EdDSA) usando apenas crypto nativo do Node.
 */
export function verifyEd25519Jwt(token, publicKeyPem, { ignoreExpiration = false } = {}) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) {
    throw new Error('Token de licença malformado.');
  }

  const [headerB64, payloadB64, sigB64] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8'));
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
  } catch {
    throw new Error('Token de licença ilegível.');
  }

  if (header?.alg !== 'EdDSA') {
    throw new Error(`Algoritmo de assinatura inválido (${header?.alg || 'desconhecido'}).`);
  }

  const pem = decodeBase64PublicKeyIfNeeded(publicKeyPem);
  if (!pem) {
    throw new Error('Chave pública Ed25519 do KeyGuard não configurada.');
  }

  const signingInput = Buffer.from(`${headerB64}.${payloadB64}`, 'utf8');
  const signature = Buffer.from(sigB64, 'base64url');
  const validSig = crypto.verify(null, signingInput, pem, signature);

  if (!validSig) {
    throw new Error('Assinatura digital da licença inválida.');
  }

  if (payload?.iss && payload.iss !== 'keyguard') {
    throw new Error('Emissor da licença inválido.');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (!ignoreExpiration && payload?.exp && nowSec > Number(payload.exp)) {
    throw new Error('Token de licença expirado.');
  }

  return payload;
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

export async function getKeyGuardConfig() {
  const [dbUrl, dbSlug, dbPub] = await Promise.all([
    getSetting(SETTING_KEYS.API_URL),
    getSetting(SETTING_KEYS.PRODUCT_SLUG),
    getSetting(SETTING_KEYS.PUBLIC_KEY_PEM)
  ]);

  const disabled = String(process.env.KEYGUARD_DISABLED || '').trim().toLowerCase() === 'true';
  const apiUrl = normalizeUrl(dbUrl || process.env.KEYGUARD_API_URL || DEFAULT_KEYGUARD_API_URL);
  const productSlug = String(dbSlug || process.env.KEYGUARD_PRODUCT_SLUG || DEFAULT_KEYGUARD_PRODUCT_SLUG).trim();
  const publicKeyPem = decodeBase64PublicKeyIfNeeded(
    dbPub || process.env.KEYGUARD_PUBLIC_KEY || process.env.KEYGUARD_PUBLIC_KEY_B64 || DEFAULT_KEYGUARD_PUBLIC_KEY_PEM
  );

  return {
    apiUrl,
    productSlug,
    publicKeyPem,
    configured: !disabled && Boolean(apiUrl)
  };
}

export async function saveKeyGuardConfig({ apiUrl, productSlug, publicKeyPem }) {
  if (apiUrl !== undefined) {
    await setSetting(SETTING_KEYS.API_URL, normalizeUrl(apiUrl));
  }
  if (productSlug !== undefined) {
    await setSetting(SETTING_KEYS.PRODUCT_SLUG, String(productSlug || 'barcash').trim());
  }
  if (publicKeyPem !== undefined) {
    await setSetting(SETTING_KEYS.PUBLIC_KEY_PEM, decodeBase64PublicKeyIfNeeded(publicKeyPem));
  }
  return getKeyGuardConfig();
}

export function validateOfflineLicensePayload(data, { productSlug, hardwareId, lastSeenMs = 0, nowMs = Date.now() }) {
  if (data.hardwareId !== hardwareId) {
    throw new Error('Licença vinculada a outro computador.');
  }

  if (!Array.isArray(data.products) || !data.products.includes(productSlug)) {
    throw new Error(`Licença não autorizada para o produto "${productSlug}".`);
  }

  if (lastSeenMs && nowMs < Number(lastSeenMs) - 60_000) {
    throw new Error('Alteração de relógio detectada. Conecte-se à internet para revalidar.');
  }

  if (data.expiresAt && nowMs > new Date(data.expiresAt).getTime()) {
    throw new Error('Licença expirada.');
  }

  if (data.offlineUntil && nowMs > new Date(data.offlineUntil).getTime()) {
    throw new Error('Período offline expirado. Conecte-se à internet para validar.');
  }

  return data;
}

class KeyGuardService {
  constructor() {
    this.lastHeartbeatAt = 0;
  }

  async ensurePublicKey(cfg) {
    if (cfg.publicKeyPem) return cfg.publicKeyPem;
    if (!cfg.apiUrl) return '';
    const proxyOpt = isLocalUrl(cfg.apiUrl) ? { proxy: false } : {};
    const { data } = await axios.get(`${cfg.apiUrl}/v1/public-key`, { timeout: 8000, ...proxyOpt });
    if (data?.publicKeyPem) {
      await setSetting(SETTING_KEYS.PUBLIC_KEY_PEM, data.publicKeyPem);
      return data.publicKeyPem;
    }
    return '';
  }

  async postKeyGuard(path, body) {
    const cfg = await getKeyGuardConfig();
    if (!cfg.configured) {
      throw new Error('KeyGuard não configurado. Informe KEYGUARD_API_URL no .env ou nas Configurações.');
    }
    const proxyOpt = isLocalUrl(cfg.apiUrl) ? { proxy: false } : {};
    const { data } = await axios.post(`${cfg.apiUrl}${path}`, body, {
      timeout: 12000,
      ...proxyOpt
    });
    return { data, cfg };
  }

  async verifyCurrentLicense({ triggerBackgroundHeartbeat = true } = {}) {
    const cfg = await getKeyGuardConfig();
    const hardwareId = getHardwareId();

    if (!cfg.configured) {
      return {
        enforced: false,
        valid: true,
        configured: false,
        hasStoredToken: false,
        productSlug: cfg.productSlug,
        hardwareId,
        machineName: os.hostname()
      };
    }

    const token = await getSetting(SETTING_KEYS.TOKEN);
    if (!token) {
      return {
        enforced: true,
        valid: false,
        configured: true,
        hasStoredToken: false,
        productSlug: cfg.productSlug,
        hardwareId,
        machineName: os.hostname(),
        error: 'Nenhuma licença ativada neste computador.'
      };
    }

    try {
      const publicKeyPem = await this.ensurePublicKey(cfg);
      const payload = verifyEd25519Jwt(token, publicKeyPem);
      const lastSeenRaw = await getSetting(SETTING_KEYS.LAST_SEEN);
      const nowMs = Date.now();

      validateOfflineLicensePayload(payload, {
        productSlug: cfg.productSlug,
        hardwareId,
        lastSeenMs: Number(lastSeenRaw || 0),
        nowMs
      });

      await setSetting(SETTING_KEYS.LAST_SEEN, String(nowMs));

      // Heartbeat silencioso a cada 30 minutos para renovar offlineUntil e checar revogação
      if (triggerBackgroundHeartbeat && nowMs - this.lastHeartbeatAt > 30 * 60 * 1000) {
        this.lastHeartbeatAt = nowMs;
        this.validateOnline(payload.licenseKey).catch(() => {});
      }

      return {
        enforced: true,
        valid: true,
        configured: true,
        hasStoredToken: true,
        productSlug: cfg.productSlug,
        hardwareId,
        machineName: os.hostname(),
        license: payload
      };
    } catch (err) {
      return {
        enforced: true,
        valid: false,
        configured: true,
        hasStoredToken: true,
        productSlug: cfg.productSlug,
        hardwareId,
        machineName: os.hostname(),
        error: err?.message || 'Licença inválida.'
      };
    }
  }

  async activate(licenseKey) {
    const cfg = await getKeyGuardConfig();
    const hardwareId = getHardwareId();
    const { data } = await this.postKeyGuard('/v1/licenses/activate', {
      licenseKey: String(licenseKey || '').trim(),
      productSlug: cfg.productSlug,
      hardwareId,
      machineName: os.hostname(),
      os: `${os.platform()} ${os.release()}`
    });

    await this.ensurePublicKey(cfg).catch(() => {});
    if (data?.token) {
      await setSetting(SETTING_KEYS.TOKEN, data.token);
      await setSetting(SETTING_KEYS.LAST_SEEN, String(Date.now()));
    }
    return this.verifyCurrentLicense({ triggerBackgroundHeartbeat: false });
  }

  async startTrial(customerEmail) {
    const cfg = await getKeyGuardConfig();
    const hardwareId = getHardwareId();
    const { data } = await this.postKeyGuard('/v1/trials/start', {
      productSlug: cfg.productSlug,
      hardwareId,
      machineName: os.hostname(),
      os: `${os.platform()} ${os.release()}`,
      ...(customerEmail ? { customerEmail: String(customerEmail).trim() } : {})
    });

    await this.ensurePublicKey(cfg).catch(() => {});
    if (data?.token) {
      await setSetting(SETTING_KEYS.TOKEN, data.token);
      await setSetting(SETTING_KEYS.LAST_SEEN, String(Date.now()));
    }
    return this.verifyCurrentLicense({ triggerBackgroundHeartbeat: false });
  }

  async validateOnline(explicitLicenseKey) {
    const cfg = await getKeyGuardConfig();
    const hardwareId = getHardwareId();
    let licenseKey = explicitLicenseKey;

    if (!licenseKey) {
      const token = await getSetting(SETTING_KEYS.TOKEN);
      if (token) {
        const pub = await this.ensurePublicKey(cfg);
        const payload = verifyEd25519Jwt(token, pub, { ignoreExpiration: true });
        licenseKey = payload.licenseKey;
      }
    }

    if (!licenseKey) {
      throw new Error('Nenhuma licença ativada para revalidar.');
    }

    try {
      const { data } = await this.postKeyGuard('/v1/licenses/validate', {
        licenseKey,
        productSlug: cfg.productSlug,
        hardwareId,
        machineName: os.hostname(),
        os: `${os.platform()} ${os.release()}`
      });

      if (data?.token) {
        await setSetting(SETTING_KEYS.TOKEN, data.token);
        await setSetting(SETTING_KEYS.LAST_SEEN, String(Date.now()));
      }
      return this.verifyCurrentLicense({ triggerBackgroundHeartbeat: false });
    } catch (err) {
      if (err?.response?.status === 403 || err?.response?.status === 404) {
        await setSetting(SETTING_KEYS.TOKEN, '');
      }
      throw err;
    }
  }

  async deactivate() {
    const cfg = await getKeyGuardConfig();
    const hardwareId = getHardwareId();
    const token = await getSetting(SETTING_KEYS.TOKEN);

    if (token && cfg.configured) {
      try {
        const pub = await this.ensurePublicKey(cfg);
        const payload = verifyEd25519Jwt(token, pub);
        await this.postKeyGuard('/v1/licenses/deactivate', {
          licenseKey: payload.licenseKey,
          productSlug: cfg.productSlug,
          hardwareId
        });
      } catch {}
    }

    await setSetting(SETTING_KEYS.TOKEN, '');
    return this.verifyCurrentLicense({ triggerBackgroundHeartbeat: false });
  }

  async requestSupportLicense({ companyName, contactEmail, contactPhone, notes }) {
    const cfg = await getKeyGuardConfig();
    const hardwareId = getHardwareId();
    const { data } = await this.postKeyGuard('/v1/licenses/request', {
      productSlug: cfg.productSlug,
      hardwareId,
      machineName: os.hostname(),
      os: `${os.platform()} ${os.release()}`,
      companyName: String(companyName || '').trim(),
      contactEmail: String(contactEmail || '').trim(),
      contactPhone: String(contactPhone || '').trim(),
      notes: String(notes || '').trim()
    });
    return data;
  }
}

const keyGuardService = new KeyGuardService();
export default keyGuardService;
