import api from './api';

export interface CertificadoInfo {
    exists: boolean;
    valido?: boolean;
    vencido?: boolean;
    dataValidade?: string;
    dataValidadeFormatada?: string;
    dataInicioValidade?: string;
    diasRestantes?: number;
    titular?: string;
    caminhoArquivo?: string;
    error?: string;
    message?: string;
}

export interface ApiNfeConfig {
    url: string;
    apiKey: string;
    hasApiKey?: boolean;
    autoContingency: boolean;
    configured?: boolean;
}

export interface NfceConfig {
    cscId: string;
    csc: string;
    certificadoSenha?: string;
    ambiente: 'homologacao' | 'producao';
    serie?: string;
    numeroInicial?: string;
    xmlFolder?: string;
    chavePix?: string; // Chave PIX
    pixName?: string;  // Read-only (fetched from Razao Social)
    pixCity?: string;  // Read-only (fetched from Cidade)
    certificadoInfo?: CertificadoInfo | null;
}

import { Platform } from 'react-native';

// Helper robusto para extrair a mensagem descritiva de qualquer erro (Axios, SEFAZ, Network, etc)
function extractErrorMessage(error: any, defaultMsg: string): string {
    if (!error) return defaultMsg;
    if (typeof error === 'string') return error;

    const data = error.response?.data;
    if (typeof data === 'string' && data.trim()) {
        if (data.includes('<pre>') && data.includes('</pre>')) {
            const match = data.match(/<pre>([\s\S]*?)<\/pre>/i);
            if (match && match[1]) return match[1].replace(/<[^>]+>/g, '').trim();
        }
        return data.trim();
    }

    if (data && typeof data === 'object') {
        const msg = data.error || data.message || data.motivo || data.nfce?.motivo;
        if (typeof msg === 'string' && msg.trim()) return msg.trim();
        if (data.detalhe && typeof data.detalhe === 'string') return data.detalhe.trim();
    }

    if (error.code === 'ECONNABORTED' || /timeout/i.test(error.message || '')) {
        return 'Tempo limite de resposta excedido ao comunicar com o servidor/SEFAZ.';
    }

    if (error.message) {
        if (/network error/i.test(error.message)) {
            return 'Falha de conexão com o servidor local (Network Error). Verifique se o servidor está ativo.';
        }
        return error.message;
    }

    return defaultMsg;
}

export const NfceService = {
    emitir: async (saleId: number | string, itemsOverlay?: any[]) => {
        try {
            const response = await api.post('/nfce/emitir', { saleId, itemsOverlay });
            return response.data;
        } catch (error: any) {
            const errMsg = extractErrorMessage(error, 'Erro ao emitir NFC-e: falha de comunicação com o servidor.');
            throw errMsg;
        }
    },

    sendNfceEmail: async (saleId: number | string, emailTo: string) => {
        try {
            // Desabilita retries e aumenta o timeout só para essa requisição, 
            // já que a geração do PDF via Puppeteer e envio de E-mail pode demorar > 15s
            const response = await api.post(`/nfce/${saleId}/send-email`, { emailTo }, {
                timeout: 30000, // 30 segundos
                raxConfig: { retry: 0 } // Desativa retry-axios para não gerar múltiplos envios
            });
            return response.data;
        } catch (error: any) {
            throw error.response?.data?.message || 'Erro ao enviar e-mail';
        }
    },

    updateConfig: async (config: NfceConfig, certificadoFile?: any) => {
        const formData = new FormData();
        formData.append('cscId', config.cscId);
        formData.append('csc', config.csc);
        if (config.certificadoSenha) {
            formData.append('certificadoSenha', config.certificadoSenha);
        }
        formData.append('ambiente', config.ambiente);

        if (config.serie) formData.append('serie', config.serie);
        if (config.numeroInicial) formData.append('numeroInicial', config.numeroInicial);
        if (config.xmlFolder) formData.append('xmlFolder', config.xmlFolder);
        if (config.chavePix !== undefined) formData.append('chavePix', config.chavePix);

        if (certificadoFile) {
            console.log("updateConfig: Preparando upload.", Platform.OS, certificadoFile);
            if (Platform.OS === 'web') {
                // No Web, a preferência é usar o objeto File diretamente se disponível
                if (certificadoFile.file) {
                    // Expo DocumentPicker (Objeto Asset)
                    const fname = certificadoFile.name || 'certificado.pfx';
                    formData.append('certificado', certificadoFile.file, fname);
                    console.log("[Web] Usando certificadoFile.file direto:", fname);
                } else if (certificadoFile instanceof File) {
                    // Caso seja passado o objeto File diretamente
                    formData.append('certificado', certificadoFile, certificadoFile.name);
                    console.log("[Web] Usando certificadoFile direto (instanceof File)");
                } else {
                    // Fallback: tentar converter URI (blob: ou data:)
                    try {
                        console.log("[Web] Tentando fetch na URI:", certificadoFile.uri);
                        const response = await fetch(certificadoFile.uri);
                        const blob = await response.blob();
                        const fname = certificadoFile.name || 'certificado.pfx';
                        const file = new File([blob], fname, { type: certificadoFile.mimeType || 'application/x-pkcs12' });
                        formData.append('certificado', file, fname);
                        console.log("[Web] Blob obtido e convertido:", file);
                    } catch (e) {
                        console.error("[Web] Erro ao processar arquivo:", e);
                        // Última tentativa: enviar o objeto como está, talvez o Axios resolva
                        formData.append('certificado', certificadoFile);
                    }
                }
            } else {
                // Mobile (React Native)
                // @ts-ignore
                formData.append('certificado', {
                    uri: certificadoFile.uri,
                    name: certificadoFile.name,
                    type: certificadoFile.mimeType || 'application/x-pkcs12'
                });
            }
        } else {
            console.log("updateConfig: Nenhum arquivo de certificado para enviar.");
        }

        try {
            const configObj: any = {};
            if (Platform.OS !== 'web') {
                configObj.headers = { 'Content-Type': 'multipart/form-data' };
            }
            const response = await api.post('/company/nfce-config', formData, configObj);
            return response.data;
        } catch (error: any) {
            console.error('Erro updateConfig:', error);
            throw error.response?.data?.error || 'Erro ao salvar configurações fiscais';
        }
    },

    // ─── Contingência Offline ────────────────────────────────────────────────

    verificarStatusContingencia: async (): Promise<{ modoAtivo: boolean; dhCont?: string; xJust?: string; pendentes: number }> => {
        try {
            const response = await api.get('/nfce/contingencia/lista');
            const d = response.data;
            return {
                modoAtivo: d.modoAtivo || false,
                dhCont: d.dhCont || undefined,
                xJust: d.xJust || undefined,
                pendentes: d.pendentes || 0,
            };
        } catch {
            return { modoAtivo: false, pendentes: 0 };
        }
    },

    ativarContingencia: async (xJust: string): Promise<{ ok: boolean; message: string }> => {
        try {
            const response = await api.post('/nfce/contingencia/ativar', { xJust });
            return response.data;
        } catch (error: any) {
            throw error.response?.data?.message || 'Erro ao ativar contingência';
        }
    },

    desativarContingencia: async (): Promise<{ ok: boolean; message: string }> => {
        try {
            const response = await api.post('/nfce/contingencia/desativar');
            return response.data;
        } catch (error: any) {
            throw error.response?.data?.message || 'Erro ao desativar contingência';
        }
    },

    emitirContingencia: async (saleId: number | string, itemsOverlay?: any[]): Promise<any> => {
        try {
            const response = await api.post('/nfce/contingencia/emitir', { saleId, itemsOverlay });
            return response.data;
        } catch (error: any) {
            const errMsg = extractErrorMessage(error, 'Erro ao emitir NFC-e em contingência.');
            throw errMsg;
        }
    },

    listarContingencias: async (): Promise<any> => {
        try {
            const response = await api.get('/nfce/contingencia/lista');
            return response.data;
        } catch (error: any) {
            throw error.response?.data?.message || 'Erro ao listar contingências';
        }
    },

    getConfig: async () => {
        try {
            const response = await api.get('/company');
            const company = response.data;
            return {
                csc: company.csc || '',
                cscId: company.cscId || '',
                ambiente: company.ambienteFiscal || 'homologacao',
                serie: company.serieNfce ? String(company.serieNfce) : '1',
                numeroInicial: company.numeroInicialNfce ? String(company.numeroInicialNfce) : '',
                certificadoSenha: company.certificadoSenha || '',
                certificadoPath: company.certificadoNome || company.certificadoPath || null,
                xmlFolder: company.xmlFolder || '',
                chavePix: company.chavePix || '',
                pixName: company.nomeFantasia || company.razaoSocial || '',
                pixCity: company.cidade || '',
                certificadoInfo: company.certificadoInfo || null
            };
        } catch (error) {
            console.error("Erro ao buscar config NFC-e:", error);
            return null;
        }
    },

    // ─── Integração api-nfe (VPS Central) ────────────────────────────────────

    getApiNfeConfig: async (): Promise<ApiNfeConfig | null> => {
        try {
            const response = await api.get('/config/api-nfe');
            return response.data?.data || null;
        } catch (error) {
            console.error('Erro ao buscar config api-nfe:', error);
            return null;
        }
    },

    saveApiNfeConfig: async (config: Partial<ApiNfeConfig>) => {
        try {
            const response = await api.post('/config/api-nfe', config);
            return response.data;
        } catch (error: any) {
            throw extractErrorMessage(error, 'Erro ao salvar configuração da api-nfe.');
        }
    },

    testApiNfeConnection: async (config?: { url?: string; apiKey?: string }) => {
        try {
            const response = await api.post('/config/api-nfe/test', config || {});
            return response.data;
        } catch (error: any) {
            throw extractErrorMessage(error, 'Falha ao testar conexão com a api-nfe.');
        }
    },

    // ─── NF-e (modelo 55) e Eventos Fiscais (Cancelamento, CC-e, Inutilização) ─

    emitirNfe: async (payload: {
        saleId?: number | string;
        itemsOverlay?: any[];
        destinatario?: any;
        [key: string]: any;
    }) => {
        try {
            const response = await api.post('/nfe/emitir', payload);
            return response.data;
        } catch (error: any) {
            throw extractErrorMessage(error, 'Erro ao emitir NF-e (modelo 55).');
        }
    },

    cancelarDocumento: async (chaveOuSaleId: number | string, justificativa: string) => {
        try {
            const response = await api.post(`/nfce/${chaveOuSaleId}/cancelar`, { justificativa });
            return response.data;
        } catch (error: any) {
            throw extractErrorMessage(error, 'Erro ao cancelar documento fiscal.');
        }
    },

    enviarCartaCorrecao: async (chaveOuSaleId: number | string, correcao: string) => {
        try {
            const response = await api.post(`/nfce/${chaveOuSaleId}/cce`, { correcao });
            return response.data;
        } catch (error: any) {
            throw extractErrorMessage(error, 'Erro ao enviar Carta de Correção (CC-e).');
        }
    },

    inutilizarFaixa: async (params: {
        modelo?: '65' | '55';
        serie?: number;
        numeroInicial: number;
        numeroFinal: number;
        justificativa: string;
    }) => {
        try {
            const response = await api.post('/nfce/inutilizar', params);
            return response.data;
        } catch (error: any) {
            throw extractErrorMessage(error, 'Erro ao inutilizar numeração na SEFAZ.');
        }
    },

    listarDocumentos: async (params?: { origem?: 'local' | 'api-nfe'; modelo?: '65' | '55'; status?: string; limit?: number }) => {
        try {
            const response = await api.get('/nfce/documentos', { params });
            return response.data;
        } catch (error: any) {
            throw extractErrorMessage(error, 'Erro ao listar documentos fiscais.');
        }
    },

    buscarDetalhes: async (saleId: number | string, sync = false) => {
        try {
            const response = await api.get(`/nfce/${saleId}`, { params: sync ? { sync: 'true' } : undefined });
            return response.data;
        } catch (error: any) {
            throw extractErrorMessage(error, 'Erro ao consultar documento fiscal.');
        }
    }
};

export default NfceService;
