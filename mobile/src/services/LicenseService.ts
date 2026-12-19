import api from './api';

export interface LicenseStatusResponse {
  ok: boolean;
  enforced: boolean;
  valid: boolean;
  configured: boolean;
  hasStoredToken?: boolean;
  productSlug: string;
  hardwareId: string;
  machineName?: string;
  error?: string;
  license?: {
    licenseId?: string;
    licenseKey: string;
    plan: string;
    status: string;
    products?: string[];
    features?: string[];
    expiresAt: string | null;
    offlineUntil: string;
  };
  config?: {
    apiUrl: string;
    productSlug: string;
    hasPublicKey: boolean;
    configured: boolean;
  };
}

function extractMsg(err: any, fallback: string): string {
  return (
    err?.response?.data?.error ||
    err?.response?.data?.message ||
    err?.message ||
    fallback
  );
}

export const LicenseService = {
  getStatus: async (): Promise<LicenseStatusResponse | null> => {
    try {
      const response = await api.get('/license/status');
      return response.data;
    } catch {
      return null;
    }
  },

  saveConfig: async (payload: {
    apiUrl: string;
    productSlug?: string;
    publicKeyPem?: string;
  }) => {
    try {
      const response = await api.post('/license/config', payload);
      return response.data;
    } catch (err: any) {
      throw extractMsg(err, 'Erro ao salvar configuração do KeyGuard.');
    }
  },

  activate: async (licenseKey: string) => {
    try {
      const response = await api.post('/license/activate', { licenseKey });
      return response.data;
    } catch (err: any) {
      throw extractMsg(err, 'Não foi possível ativar a licença.');
    }
  },

  startTrial: async (customerEmail?: string) => {
    try {
      const response = await api.post('/license/trial', { customerEmail });
      return response.data;
    } catch (err: any) {
      throw extractMsg(err, 'Não foi possível iniciar o período de avaliação.');
    }
  },

  validateOnline: async () => {
    try {
      const response = await api.post('/license/validate');
      return response.data;
    } catch (err: any) {
      throw extractMsg(err, 'Não foi possível validar a licença online.');
    }
  },

  deactivate: async () => {
    try {
      const response = await api.post('/license/deactivate');
      return response.data;
    } catch (err: any) {
      throw extractMsg(err, 'Erro ao desativar licença.');
    }
  },

  requestSupport: async (payload: {
    companyName: string;
    contactEmail?: string;
    contactPhone?: string;
    notes?: string;
  }) => {
    try {
      const response = await api.post('/license/request-support', payload);
      return response.data as { ok: boolean; emailed?: boolean; message?: string };
    } catch (err: any) {
      throw extractMsg(err, 'Não foi possível enviar a solicitação ao suporte.');
    }
  }
};

export default LicenseService;
