import prisma from '../lib/prisma.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import nodemailer from 'nodemailer';
import puppeteer from 'puppeteer';
import QRCode from 'qrcode';
import apiNfeClient, {
    buildSaleFiscalPayload,
    cleanDigits,
    extractApiError,
    extractQrCodeFromXml,
    getApiNfeSettings,
    isNetworkError,
    mapApiNfeStatusToLocal,
    saveXmlLocally
} from '../services/ApiNfeClient.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

import { logDebug } from '../debug_logger.js';

function applyItemsOverlay(sale, itemsOverlay) {
    if (!itemsOverlay || !Array.isArray(itemsOverlay) || itemsOverlay.length === 0) return;
    sale.itens = sale.itens.map(dbItem => {
        const overlayItem = itemsOverlay.find(oi => String(oi._id || oi.id) === String(dbItem.id));
        const overlayProduct = overlayItem ? (overlayItem.product || overlayItem.produto) : null;
        if (overlayItem && overlayProduct) {
            dbItem.product = {
                ...(dbItem.product || {}),
                ncm: overlayProduct.ncm || (dbItem.product?.ncm || ''),
                cfop: overlayProduct.cfop || (dbItem.product?.cfop || ''),
                csosn: overlayProduct.csosn || (dbItem.product?.csosn || ''),
                cest: overlayProduct.cest !== undefined ? overlayProduct.cest : (dbItem.product?.cest || ''),
                icmsSituacao: overlayProduct.icmsSituacao !== undefined ? overlayProduct.icmsSituacao : (dbItem.product?.icmsSituacao || ''),
                icmsAliquota: overlayProduct.icmsAliquota !== undefined ? overlayProduct.icmsAliquota : (dbItem.product?.icmsAliquota || null),
                origem: overlayProduct.origem !== undefined ? overlayProduct.origem : (dbItem.product?.origem || 0),
                ibsCst: overlayProduct.ibsCst !== undefined ? overlayProduct.ibsCst : (dbItem.product?.ibsCst || ''),
                ibsClassTrib: overlayProduct.ibsClassTrib !== undefined ? overlayProduct.ibsClassTrib : (dbItem.product?.ibsClassTrib || ''),
                ibsAliquota: overlayProduct.ibsAliquota !== undefined ? overlayProduct.ibsAliquota : (dbItem.product?.ibsAliquota || null),
                cbsCst: overlayProduct.cbsCst !== undefined ? overlayProduct.cbsCst : (dbItem.product?.cbsCst || ''),
                cbsClassTrib: overlayProduct.cbsClassTrib !== undefined ? overlayProduct.cbsClassTrib : (dbItem.product?.cbsClassTrib || ''),
                cbsAliquota: overlayProduct.cbsAliquota !== undefined ? overlayProduct.cbsAliquota : (dbItem.product?.cbsAliquota || null),
                isAliquota: overlayProduct.isAliquota !== undefined ? overlayProduct.isAliquota : (dbItem.product?.isAliquota || null),
            };
        }
        return dbItem;
    });
}

async function resolveLocalDocAndChave(chaveOuSaleId) {
    const raw = String(chaveOuSaleId || '').trim();
    let localDoc = null;

    if (/^\d+$/.test(raw) && raw.length < 20) {
        const num = parseInt(raw, 10);
        localDoc = await prisma.nfce.findFirst({
            where: { OR: [{ saleId: num }, { id: num }] },
            include: { eventos: { orderBy: { createdAt: 'desc' } } }
        });
    } else {
        localDoc = await prisma.nfce.findFirst({
            where: { OR: [{ chave: raw }, { apiNfeId: raw }] },
            include: { eventos: { orderBy: { createdAt: 'desc' } } }
        });
    }

    const refApiNfe = localDoc?.apiNfeId || localDoc?.chave || raw;
    return { localDoc, refApiNfe };
}

async function emitirDocumentoViaApiNfe({
    sale,
    company,
    modelo = '65',
    req,
    forcarContingencia = false,
    justificativa = null,
    destinatarioOverride = null,
    extra = {}
}) {
    const mod = String(modelo) === '55' ? '55' : '65';
    const idempotencyKey = sale.nfce?.idempotencyKey || `barcash-sale-${sale.id}-mod${mod}`;

    const payload = buildSaleFiscalPayload({
        sale,
        company,
        modelo: mod,
        idempotencyKey,
        serie: extra.serie || company.serieNfce || 1,
        forcarContingencia,
        autoContingency: extra.autoContingency,
        justificativa,
        destinatarioOverride,
        extra
    });

    const callEmit = () => (mod === '55'
        ? apiNfeClient.emitirNfe(payload)
        : apiNfeClient.emitirNfce(payload));

    let apiResp;
    try {
        apiResp = await callEmit();
    } catch (err) {
        // Caso a empresa ainda não tenha sido cadastrada na api-nfe, sincroniza automaticamente e tenta 1x
        const msg = extractApiError(err);
        if (err?.response?.status === 400 && msg.toLowerCase().includes('empresa não encontrada')) {
            await apiNfeClient.syncCompanyToApiNfe(company, { syncSequence: false });
            apiResp = await callEmit();
        } else if (isNetworkError(err)) {
            // Estabelecimento sem internet / VPS inacessível: enfileira localmente para envio automático
            const offlineChave = sale.nfce?.chave && !sale.nfce.chave.startsWith('OFFLINE-')
                ? sale.nfce.chave
                : `OFFLINE-${mod}-${sale.id}-${Date.now()}`;
            const offlineData = {
                chave: offlineChave,
                modelo: mod,
                apiNfeId: sale.nfce?.apiNfeId || null,
                idempotencyKey,
                payloadPendente: payload,
                numero: sale.nfce?.numero || 0,
                serie: Number(payload.serie || company.serieNfce || 1),
                status: 'FILA_OFFLINE',
                ambiente: company.ambienteFiscal,
                xml: sale.nfce?.xml || '',
                protocolo: '',
                motivo: 'Sem conexão com a api-nfe. Aguardando retorno da internet para transmissão automática.',
                erroUltimo: msg,
                tpEmis: forcarContingencia ? 9 : 1,
                dhCont: forcarContingencia ? new Date() : null,
                xJust: justificativa || null
            };

            const savedOffline = sale.nfce
                ? await prisma.nfce.update({ where: { id: sale.nfce.id }, data: offlineData })
                : await prisma.nfce.create({ data: { ...offlineData, saleId: sale.id } });

            return {
                httpStatus: 200,
                body: {
                    success: true,
                    ok: true,
                    queued: true,
                    status: 'FILA_OFFLINE',
                    modelo: mod,
                    message: 'Sem conexão com a internet/api-nfe. A venda foi registrada e a emissão fiscal entrou na fila automática.',
                    nfce: savedOffline
                }
            };
        } else {
            throw err;
        }
    }

    const doc = apiResp?.documento;
    if (!doc) {
        throw new Error('Resposta inesperada da api-nfe (documento ausente).');
    }

    // Baixa o XML protocolado (ou de contingência) da api-nfe para salvar no banco local e na pasta mensal
    let xmlContent = '';
    let finalXmlPath = null;
    if (['AUTORIZADO', 'CONTINGENCIA'].includes(doc.status)) {
        try {
            xmlContent = await apiNfeClient.baixarXml(doc.chaveAcesso || doc.id);
            if (xmlContent) {
                finalXmlPath = saveXmlLocally(company, doc.chaveAcesso, xmlContent);
            }
        } catch (xmlErr) {
            console.warn('[Fiscal] Aviso ao baixar XML da api-nfe:', extractApiError(xmlErr));
        }
    }

    const qrCodeUrl = mod === '65' ? (doc.qrCodeUrl || extractQrCodeFromXml(xmlContent)) : null;
    let qrCodeBase64 = null;
    if (qrCodeUrl) {
        try {
            qrCodeBase64 = await QRCode.toDataURL(qrCodeUrl);
        } catch (qrErr) {
            console.warn('[Fiscal] Erro ao gerar QR Code base64:', qrErr.message);
        }
    }

    const localStatus = mapApiNfeStatusToLocal(doc.status);
    const isCont = localStatus === 'CONTINGENCIA';
    const dhCont = doc.dhContingencia ? new Date(doc.dhContingencia) : (isCont ? new Date() : null);
    const prazoLimite = isCont ? new Date((dhCont || new Date()).getTime() + 24 * 60 * 60 * 1000) : null;

    const nfceData = {
        chave: doc.chaveAcesso,
        modelo: mod,
        apiNfeId: doc.id,
        idempotencyKey,
        payloadPendente: null,
        protocolo: doc.protocolo || '',
        xml: xmlContent || '',
        qrCode: qrCodeUrl,
        urlConsulta: qrCodeUrl,
        status: localStatus,
        ambiente: doc.ambiente === 'producao' ? 'producao' : 'homologacao',
        motivo: doc.motivo || (localStatus === 'AUTORIZADA' ? 'Autorizado o uso da NF-e' : null),
        numero: Number(doc.numero || 0),
        serie: Number(doc.serie || 1),
        tpEmis: Number(doc.tipoEmissao || 1),
        dhCont,
        xJust: doc.justificativa || justificativa || null,
        prazoLimite,
        erroUltimo: localStatus === 'REJEITADA' ? (doc.motivo || 'Rejeitada pela SEFAZ') : null
    };

    const savedNfce = sale.nfce
        ? await prisma.nfce.update({ where: { id: sale.nfce.id }, data: nfceData })
        : await prisma.nfce.create({ data: { ...nfceData, saleId: sale.id } });

    // Atualiza referência visual do próximo número na Company local (sem sobrescrever a api-nfe)
    if (mod === '65' && doc.numero && doc.numero >= (company.numeroInicialNfce || 0)) {
        await prisma.company.update({
            where: { id: company.id },
            data: { numeroInicialNfce: Number(doc.numero) + 1 }
        }).catch(() => {});
    }

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const pdfUrl = `${baseUrl}/api/nfce/${sale.id}/pdf`;
    const danfeA4Url = `${baseUrl}/api/nfce/${sale.id}/danfe-a4`;
    const xmlUrl = `${baseUrl}/api/nfce/${sale.id}/xml`;

    if (localStatus === 'AUTORIZADA' || localStatus === 'CONTINGENCIA') {
        return {
            httpStatus: 200,
            body: {
                success: true,
                ok: true,
                idempotent: Boolean(apiResp.idempotent),
                status: savedNfce.status,
                modelo: mod,
                message: isCont
                    ? 'NFC-e emitida em CONTINGÊNCIA pela api-nfe. Será retransmitida automaticamente à SEFAZ.'
                    : (mod === '55' ? 'NF-e (modelo 55) emitida com sucesso' : 'NFC-e emitida com sucesso'),
                prazoLimite: prazoLimite ? prazoLimite.toISOString() : null,
                nfce: savedNfce,
                documento: doc,
                qrCode: qrCodeUrl ? { url: qrCodeUrl, base64: qrCodeBase64 } : null,
                pdfUrl,
                danfeA4Url,
                xmlUrl,
                urlConsulta: savedNfce.urlConsulta,
                xmlDebugPath: finalXmlPath
            }
        };
    }

    return {
        httpStatus: 400,
        body: {
            success: false,
            ok: false,
            status: localStatus,
            modelo: mod,
            error: `Rejeição: ${doc.motivo || 'Documento rejeitado pela SEFAZ.'}`,
            message: doc.motivo || 'Documento rejeitado pela SEFAZ.',
            nfce: savedNfce,
            documento: doc
        }
    };
}

export const emitirNfce = async (req, res) => {
    logDebug(`[Controller] emitirNfce (via api-nfe). Body: ${JSON.stringify(req.body)}`);
    try {
        const { saleId, itemsOverlay, forcarContingencia, justificativa } = req.body || {};
        if (!saleId) {
            return res.status(400).json({ error: 'Sale ID is required' });
        }

        const sale = await prisma.sale.findUnique({
            where: { id: parseInt(saleId, 10) },
            include: {
                itens: { include: { product: true } },
                nfce: true,
                cliente: true,
                caixaVendas: true
            }
        });
        if (!sale) return res.status(404).json({ error: 'Venda não encontrada' });

        applyItemsOverlay(sale, itemsOverlay);

        const company = await prisma.company.findFirst();
        if (!company || !company.cnpj) {
            return res.status(400).json({ error: 'Configuração fiscal incompleta (CNPJ não encontrado)' });
        }

        // Verifica se o modo contingência manual está ativo no BarCash
        const contAtiva = await prisma.appSetting.findUnique({ where: { key: 'contingencia_ativa' } });
        const xJustSetting = await prisma.appSetting.findUnique({ where: { key: 'contingencia_xJust' } });
        const forceCont = Boolean(forcarContingencia) || contAtiva?.value === 'true';

        const result = await emitirDocumentoViaApiNfe({
            sale,
            company,
            modelo: '65',
            req,
            forcarContingencia: forceCont,
            justificativa: justificativa || (forceCont ? (xJustSetting?.value || 'Contingencia ativada no PDV') : null)
        });

        return res.status(result.httpStatus).json(result.body);
    } catch (error) {
        const msg = extractApiError(error, 'Erro interno na emissão fiscal.');
        console.error('Erro no Controller emitirNfce (api-nfe):', msg);
        const status = error?.response?.status === 400 || error?.code === 'API_NFE_NOT_CONFIGURED' ? 400 : 500;
        return res.status(status).json({
            success: false,
            ok: false,
            status: 'REJEITADA',
            error: msg,
            message: msg
        });
    }
};

/**
 * Emite NF-e (modelo 55) vinculada a uma venda (`saleId`) ou avulsa (`itens` + `destinatario`).
 * POST /api/nfce/nfe/emitir  (ou POST /api/nfe/emitir)
 */
export const emitirNfe = async (req, res) => {
    try {
        const { saleId, itemsOverlay, destinatario, ...extra } = req.body || {};
        const company = await prisma.company.findFirst();
        if (!company || !company.cnpj) {
            return res.status(400).json({ ok: false, error: 'Configuração fiscal incompleta (CNPJ não encontrado).' });
        }

        // Fluxo 1: NF-e vinculada a uma Venda do BarCash
        if (saleId) {
            const sale = await prisma.sale.findUnique({
                where: { id: parseInt(saleId, 10) },
                include: {
                    itens: { include: { product: true } },
                    nfce: true,
                    cliente: true,
                    caixaVendas: true
                }
            });
            if (!sale) return res.status(404).json({ ok: false, error: 'Venda não encontrada.' });

            applyItemsOverlay(sale, itemsOverlay);

            const result = await emitirDocumentoViaApiNfe({
                sale,
                company,
                modelo: '55',
                req,
                destinatarioOverride: destinatario || null,
                extra
            });
            return res.status(result.httpStatus).json(result.body);
        }

        // Fluxo 2: NF-e avulsa (devolução, transferência, emissão manual)
        const payloadAvulso = {
            ...extra,
            destinatario,
            empresaCnpj: cleanDigits(company.cnpj),
            idempotencyKey: extra.idempotencyKey || `barcash-nfe-avulsa-${Date.now()}`
        };

        const apiResp = await apiNfeClient.emitirNfe(payloadAvulso);
        const doc = apiResp?.documento;
        let xmlPath = null;
        if (doc?.status === 'AUTORIZADO') {
            try {
                const xml = await apiNfeClient.baixarXml(doc.chaveAcesso || doc.id);
                if (xml) xmlPath = saveXmlLocally(company, doc.chaveAcesso, xml);
            } catch {}
        }

        const baseUrl = `${req.protocol}://${req.get('host')}`;
        const ok = doc?.status === 'AUTORIZADO';
        return res.status(ok ? 200 : 400).json({
            success: ok,
            ok,
            idempotent: Boolean(apiResp?.idempotent),
            status: mapApiNfeStatusToLocal(doc?.status),
            modelo: '55',
            message: ok ? 'NF-e (modelo 55) emitida com sucesso' : (doc?.motivo || 'NF-e rejeitada pela SEFAZ'),
            documento: doc,
            pdfUrl: doc?.chaveAcesso ? `${baseUrl}/api/nfce/${doc.chaveAcesso}/danfe-a4` : null,
            xmlUrl: doc?.chaveAcesso ? `${baseUrl}/api/nfce/${doc.chaveAcesso}/xml` : null,
            xmlDebugPath: xmlPath
        });
    } catch (error) {
        const msg = extractApiError(error, 'Erro ao emitir NF-e (modelo 55).');
        const status = error?.response?.status === 400 || error?.code === 'API_NFE_NOT_CONFIGURED' ? 400 : 500;
        return res.status(status).json({ success: false, ok: false, error: msg, message: msg });
    }
};

export const getDetails = async (req, res) => {
    try {
        const { saleId } = req.params;
        const { sync } = req.query;
        const { localDoc, refApiNfe } = await resolveLocalDocAndChave(saleId);

        let apiDoc = null;
        if (sync === 'true' || !localDoc) {
            try {
                apiDoc = await apiNfeClient.buscarDocumento(refApiNfe);
                if (localDoc && apiDoc) {
                    const mapped = mapApiNfeStatusToLocal(apiDoc.status);
                    if (mapped !== localDoc.status || (apiDoc.protocolo && !localDoc.protocolo)) {
                        await prisma.nfce.update({
                            where: { id: localDoc.id },
                            data: {
                                status: mapped,
                                protocolo: apiDoc.protocolo || localDoc.protocolo,
                                motivo: apiDoc.motivo || localDoc.motivo
                            }
                        });
                    }
                }
            } catch (e) {
                if (!localDoc) {
                    return res.status(404).json({ ok: false, error: extractApiError(e, 'Documento fiscal não encontrado.') });
                }
            }
        }

        return res.json({
            ok: true,
            nfce: localDoc,
            documentoApiNfe: apiDoc
        });
    } catch (error) {
        return res.status(500).json({ ok: false, error: error.message });
    }
};

export const baixarDanfeA4 = async (req, res) => {
    try {
        const { saleId, chaveOuId } = req.params;
        const { refApiNfe } = await resolveLocalDocAndChave(chaveOuId || saleId);
        const pdfBuffer = await apiNfeClient.baixarPdf(refApiNfe);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="DANFE_${refApiNfe}.pdf"`);
        return res.send(pdfBuffer);
    } catch (error) {
        return res.status(error?.response?.status || 500).json({
            ok: false,
            error: extractApiError(error, 'Erro ao baixar DANFE PDF na api-nfe.')
        });
    }
};

export const baixarXmlDocumento = async (req, res) => {
    try {
        const { saleId, chaveOuId } = req.params;
        const { localDoc, refApiNfe } = await resolveLocalDocAndChave(chaveOuId || saleId);
        let xml = localDoc?.xml || '';
        if (!xml || !xml.includes('<nfeProc')) {
            try {
                const remoteXml = await apiNfeClient.baixarXml(refApiNfe);
                if (remoteXml) xml = remoteXml;
            } catch (e) {
                if (!xml) throw e;
            }
        }
        if (!xml) return res.status(404).json({ ok: false, error: 'XML não encontrado.' });

        res.setHeader('Content-Type', 'application/xml; charset=utf-8');
        res.setHeader('Content-Disposition', `inline; filename="${localDoc?.chave || refApiNfe}.xml"`);
        return res.send(xml);
    } catch (error) {
        return res.status(error?.response?.status || 500).json({
            ok: false,
            error: extractApiError(error, 'Erro ao baixar XML.')
        });
    }
};

export const cancelarDocumento = async (req, res) => {
    try {
        const { saleId, chaveOuId } = req.params;
        const { justificativa } = req.body || {};
        if (!justificativa || String(justificativa).trim().length < 15) {
            return res.status(400).json({ ok: false, error: 'Justificativa de cancelamento deve ter no mínimo 15 caracteres.' });
        }

        const { localDoc, refApiNfe } = await resolveLocalDocAndChave(chaveOuId || saleId);
        const result = await apiNfeClient.cancelarDocumento(refApiNfe, String(justificativa).trim());
        const autorizado = result?.respostaSefaz?.status === 'AUTORIZADO';

        if (localDoc) {
            if (autorizado) {
                await prisma.nfce.update({
                    where: { id: localDoc.id },
                    data: {
                        status: 'CANCELADA',
                        motivo: result?.respostaSefaz?.motivo || 'Cancelamento homologado'
                    }
                });
            }
            await prisma.nfceEvent.create({
                data: {
                    nfceId: localDoc.id,
                    tipo: 'CANCELAMENTO',
                    sequencia: result?.evento?.sequencia || 1,
                    status: result?.respostaSefaz?.cStat || (autorizado ? '135' : 'REJEITADO'),
                    motivo: result?.respostaSefaz?.motivo || justificativa,
                    protocolo: result?.respostaSefaz?.protocolo || null,
                    xmlEnvio: result?.evento?.xmlConteudo || null
                }
            }).catch(() => {});
        }

        return res.status(autorizado ? 200 : 400).json({
            ok: autorizado,
            success: autorizado,
            message: autorizado ? 'Documento cancelado com sucesso na SEFAZ.' : (result?.respostaSefaz?.motivo || 'Cancelamento rejeitado pela SEFAZ.'),
            ...result
        });
    } catch (error) {
        const msg = extractApiError(error, 'Erro ao cancelar documento fiscal.');
        return res.status(error?.response?.status || 400).json({ ok: false, success: false, error: msg, message: msg });
    }
};

export const enviarCartaCorrecao = async (req, res) => {
    try {
        const { saleId, chaveOuId } = req.params;
        const { correcao } = req.body || {};
        if (!correcao || String(correcao).trim().length < 15) {
            return res.status(400).json({ ok: false, error: 'Texto da Carta de Correção deve ter no mínimo 15 caracteres.' });
        }

        const { localDoc, refApiNfe } = await resolveLocalDocAndChave(chaveOuId || saleId);
        const result = await apiNfeClient.cartaCorrecao(refApiNfe, String(correcao).trim());
        const autorizado = result?.respostaSefaz?.status === 'AUTORIZADO';

        if (localDoc) {
            await prisma.nfceEvent.create({
                data: {
                    nfceId: localDoc.id,
                    tipo: 'CARTA_CORRECAO',
                    sequencia: result?.evento?.sequencia || 1,
                    status: result?.respostaSefaz?.cStat || (autorizado ? '135' : 'REJEITADO'),
                    motivo: result?.respostaSefaz?.motivo || correcao,
                    protocolo: result?.respostaSefaz?.protocolo || null,
                    xmlEnvio: result?.evento?.xmlConteudo || null
                }
            }).catch(() => {});
        }

        return res.status(autorizado ? 200 : 400).json({
            ok: autorizado,
            success: autorizado,
            message: autorizado ? 'Carta de Correção registrada na SEFAZ.' : (result?.respostaSefaz?.motivo || 'Carta de Correção rejeitada pela SEFAZ.'),
            ...result
        });
    } catch (error) {
        const msg = extractApiError(error, 'Erro ao enviar Carta de Correção.');
        return res.status(error?.response?.status || 400).json({ ok: false, success: false, error: msg, message: msg });
    }
};

export const inutilizarFaixa = async (req, res) => {
    try {
        const { modelo = '65', serie = 1, numeroInicial, numeroFinal, justificativa } = req.body || {};
        if (!numeroInicial || !numeroFinal || !justificativa || String(justificativa).trim().length < 15) {
            return res.status(400).json({
                ok: false,
                error: 'Informe numeroInicial, numeroFinal e justificativa (mínimo 15 caracteres).'
            });
        }

        const company = await prisma.company.findFirst();
        if (!company?.cnpj) {
            return res.status(400).json({ ok: false, error: 'Empresa não configurada.' });
        }

        const result = await apiNfeClient.inutilizarNumeracao({
            empresaCnpj: company.cnpj,
            modelo: String(modelo),
            serie: Number(serie),
            numeroInicial: Number(numeroInicial),
            numeroFinal: Number(numeroFinal),
            justificativa: String(justificativa).trim()
        });

        const autorizado = result?.status === 'AUTORIZADO';
        return res.status(autorizado ? 200 : 400).json({
            ok: autorizado,
            success: autorizado,
            message: autorizado
                ? `Numeração ${numeroInicial}–${numeroFinal} inutilizada na SEFAZ (Protocolo: ${result.protocolo || 'N/A'}).`
                : (result?.motivo || 'Inutilização rejeitada pela SEFAZ.'),
            respostaSefaz: result
        });
    } catch (error) {
        const msg = extractApiError(error, 'Erro ao inutilizar numeração na SEFAZ.');
        return res.status(error?.response?.status || 400).json({ ok: false, success: false, error: msg, message: msg });
    }
};

export const listarDocumentosFiscais = async (req, res) => {
    try {
        const { origem, modelo, status, limit = 50 } = req.query;
        if (origem === 'api-nfe') {
            const company = await prisma.company.findFirst();
            const docs = await apiNfeClient.listarDocumentos({
                ...(company?.cnpj ? { empresaCnpj: cleanDigits(company.cnpj) } : {}),
                ...(modelo ? { modelo } : {}),
                ...(status ? { status } : {}),
                limit
            });
            return res.json({ ok: true, origem: 'api-nfe', documentos: docs });
        }

        const where = {};
        if (modelo) where.modelo = String(modelo);
        if (status) where.status = String(status);

        const docs = await prisma.nfce.findMany({
            where,
            take: Math.min(Number(limit) || 50, 200),
            orderBy: { createdAt: 'desc' },
            include: {
                sale: {
                    select: {
                        id: true,
                        total: true,
                        dataVenda: true,
                        tipoVenda: true,
                        cliente: { select: { nome: true, cpf: true, cnpj: true } }
                    }
                },
                eventos: { orderBy: { createdAt: 'desc' } }
            }
        });

        return res.json({ ok: true, origem: 'local', documentos: docs });
    } catch (error) {
        return res.status(500).json({ ok: false, error: extractApiError(error, 'Erro ao listar documentos fiscais.') });
    }
};

export const generatePdf = async (req, res) => {
    try {
        const { saleId } = req.params;
        const sale = await prisma.sale.findUnique({
             where: { id: parseInt(saleId) },
             include: { 
                 itens: { include: { product: true } }, 
                 nfce: true,
                 caixaVendas: true,
                 cliente: true
             }
        });

        if (!sale) return res.status(404).send('Venda não encontrada');

        // Para NF-e (modelo 55), usa o DANFE A4 gerado pela api-nfe
        if (sale.nfce?.modelo === '55') {
            const pdfBuffer = await apiNfeClient.baixarPdf(sale.nfce.apiNfeId || sale.nfce.chave);
            res.setHeader('Content-Type', 'application/pdf');
            res.setHeader('Content-Disposition', `inline; filename="DANFE_NFe_${sale.nfce.chave || saleId}.pdf"`);
            return res.send(pdfBuffer);
        }




        // Buscar dados da empresa globalmente
        const company = await prisma.company.findFirst();

        // Extração dos dados do consumidor (Banco com fallback para o XML da NFC-e)
        let consumidorDoc = sale.cliente?.cpf || sale.cliente?.cnpj || '';
        let consumidorNome = sale.cliente?.nome || '';

        if (!consumidorDoc && sale.nfce?.xml) {
            try {
                const xmlStr = String(sale.nfce.xml);
                const cpfMatch = xmlStr.match(/<dest>[\s\S]*?<CPF>([^<]+)<\/CPF>/i);
                const cnpjMatch = xmlStr.match(/<dest>[\s\S]*?<CNPJ>([^<]+)<\/CNPJ>/i);
                const nomeMatch = xmlStr.match(/<dest>[\s\S]*?<xNome>([^<]+)<\/xNome>/i);

                if (cpfMatch && cpfMatch[1]) {
                    consumidorDoc = cpfMatch[1];
                } else if (cnpjMatch && cnpjMatch[1]) {
                    consumidorDoc = cnpjMatch[1];
                }

                if (nomeMatch && nomeMatch[1] && !nomeMatch[1].includes('SEM VALOR FISCAL')) {
                    consumidorNome = nomeMatch[1];
                }
            } catch (errXml) {
                console.warn("[NFC-e PDF] Erro ao extrair dest do XML:", errXml);
            }
        }

        // Regenerar imagem do QR Code
        let qrCodeImg = '';
        if (sale.nfce?.qrCode) {
            try {
                qrCodeImg = await QRCode.toDataURL(sale.nfce.qrCode);
            } catch (err) {
                console.error("Erro regenerando QR PDF:", err);
            }
        }

        // Recalcular total baseado nos itens + deliveryFee
        const totalItens = sale.itens.reduce((acc, item) => {
            return acc + (Number(item.subtotal) || (Number(item.quantidade) * Number(item.precoUnitario)));
        }, 0);
        
        const fee = Number(sale.deliveryFee || 0);
        const discount = Number(sale.desconto || 0);
        const totalVendaCalculada = totalItens + fee - discount;
        
        // Usar SEMPRE o total calculado para garantir que a impressão bata com a soma dos itens listados + taxas
        // Isso corrige casos onde sale.total no banco pode estar desatualizado ou inconsistente (ex: só com a taxa)
        const totalFinal = totalVendaCalculada;

        console.log("[DEBUG] Generate PDF - ID:", saleId);
        console.log("[DEBUG] Fee:", fee);
        console.log("[DEBUG] Discount:", discount);
        console.log("[DEBUG] TotalFinal:", totalFinal);
        console.log("[DEBUG] CashbackUsado (DB):", sale.cashbackUsado);

        const isContingencia = sale.nfce?.tpEmis === 9;
        const html = `
            <html>
            <head>
                <title>NFC-e ${saleId}</title>
                <style>
                    body { font-family: 'Courier New', monospace; font-size: 12px; margin: 0; padding: 20px; color: #000; width: 300px; margin: auto; }
                    .center { text-align: center; }
                    .bold { font-weight: bold; }
                    .row { display: flex; justify-content: space-between; margin-bottom: 2px; }
                    .divider { border-top: 1px dashed #000; margin: 10px 0; }
                    .contingencia-box { border: 2px solid #000; background: #fff; padding: 8px; margin: 8px 0; text-align: center; }
                    .contingencia-titulo { font-size: 14px; font-weight: bold; letter-spacing: 1px; }
                    .contingencia-info { font-size: 11px; margin-top: 4px; }
                </style>
            </head>
            <body>
                <div class="center bold">${company?.razaoSocial || 'EMPRESA DEMO'}</div>
                <div class="center">CNPJ: ${company?.cnpj || ''}</div>
                <div class="center">${company?.endereco || 'Endereço não cadastrado'}</div>
                
                <div class="divider"></div>
                <div class="center bold">DANFE NFC-e - Documento Auxiliar</div>
                <div class="center">Nota Fiscal de Consumidor Eletrônica</div>
                <div class="center">Não permite aproveitamento de crédito de ICMS</div>
                
                ${isContingencia ? `
                <div class="divider"></div>
                <div class="contingencia-box">
                    <div class="contingencia-titulo">*** EMITIDA EM CONTINGENCIA ***</div>
                    <div class="contingencia-titulo">*** OFFLINE - SEM COMUNICACAO SEFAZ ***</div>
                    <div class="contingencia-info">
                        Inicio Contingencia: ${sale.nfce?.dhCont ? new Date(sale.nfce.dhCont).toLocaleString('pt-BR') : 'N/D'}
                    </div>
                    <div class="contingencia-info" style="word-break:break-word;">
                        Motivo: ${sale.nfce?.xJust || 'Falha de comunicacao com a SEFAZ'}
                    </div>
                    <div class="contingencia-info">
                        <strong>Pendente de transmissao a SEFAZ</strong>
                    </div>
                </div>
                ` : ''}
                
                <div class="divider"></div>
                
                ${sale.itens.map(item => `
                    <div class="row">
                        <span>${item.quantidade}x ${item.product?.nome || item.nomeProduto}</span>
                        <span>R$ ${Number(item.subtotal || (item.quantidade * item.precoUnitario)).toFixed(2)}</span>
                    </div>
                `).join('')}

                ${fee > 0 ? `
                    <div class="row">
                        <span>Taxa de Entrega / Desp.</span>
                        <span>R$ ${fee.toFixed(2)}</span>
                    </div>
                ` : ''}
                
                <div class="divider"></div>
                <div class="row bold">
                    <span>Qtd. Total de Itens</span>
                    <span>${sale.itens.length}</span>
                </div>
                <div class="row bold" style="font-size: 14px">
                    <span>Valor Total R$</span>
                    <span>${totalFinal.toFixed(2)}</span>
                </div>
                <div class="row">
                    <span>Forma de Pagamento</span>
                </div>
                ${(() => {
                    let htmlPag = '';
                    let paymentFound = false;

                    // 1. Tentar usar CaixaVendas (Fonte da verdade)
                    if (sale.caixaVendas && sale.caixaVendas.length > 0) {
                         const paymentsByType = {};
                         sale.caixaVendas.forEach(cv => {
                             const forma = (cv.formaPagamento || 'outros').toLowerCase();
                             const val = Number(cv.valor || 0);
                             if (val > 0) {
                                 paymentsByType[forma] = (paymentsByType[forma] || 0) + val;
                             }
                         });

                         const methodMap = {
                            'dinheiro': 'Dinheiro',
                            'cartao': 'Cartão',
                            'credito': 'Cartão Crédito',
                            'debito': 'Cartão Débito',
                            'pix': 'PIX',
                            'cashback': 'Cashback / Fidelidade'
                         };

                         Object.keys(paymentsByType).forEach(tipo => {
                            let label = methodMap[tipo];
                            if (!label) {
                                if (tipo.includes('credito')) label = 'Cartão Crédito';
                                else if (tipo.includes('debito')) label = 'Cartão Débito';
                                else label = 'Outros';
                            }
                            
                            htmlPag += `
                            <div class="row">
                                <span>${label}</span>
                                <span>${paymentsByType[tipo].toFixed(2)}</span>
                            </div>`;
                         });
                         paymentFound = true;
                    }

                    // 2. Fallback para Colunas da Venda (Se CaixaVendas vazio)
                    if (!paymentFound) {
                        const cashback = Number(sale.cashbackUsado || 0);
                        const total = totalFinal;
                        const mainPayment = total - cashback;
                        
                        if (cashback > 0) {
                            htmlPag += `
                            <div class="row">
                                <span>Cashback / Fidelidade</span>
                                <span>${cashback.toFixed(2)}</span>
                            </div>`;
                        }
                        
                        if (mainPayment > 0.005) {
                             const methodMap = {
                                'dinheiro': 'Dinheiro',
                                'cartao': 'Cartão',
                                'pix': 'PIX',
                                'cashback': 'Cashback'
                             };
                             const methodName = methodMap[sale.formaPagamento] || 'Outros';
                             
                             htmlPag += `
                            <div class="row">
                                <span>${methodName}</span>
                                <span>${mainPayment.toFixed(2)}</span>
                            </div>`;
                        }
                    }
                    
                    return htmlPag;
                })()}
                
                <div class="divider"></div>
                <div class="row bold">
                    <span>Valor Pago R$</span>
                    <span>${totalFinal.toFixed(2)}</span>
                </div>

                <div class="divider"></div>
                <div class="center"><strong>Consulte pela Chave de Acesso em:</strong></div>
                <div class="center" style="word-break: break-all; font-size: 10px; margin: 5px 0;">${sale.nfce?.chave || 'CHAVE NÃO GERADA'}</div>
                
                <div class="divider"></div>
                
                <div class="center">
                    ${consumidorDoc ? 
                        `CONSUMIDOR: ${consumidorDoc}${consumidorNome ? ' - ' + consumidorNome : ''}` : 
                        (consumidorNome ? `CONSUMIDOR: ${consumidorNome}` : (sale.clienteId ? 'CONSUMIDOR IDENTIFICADO' : 'CONSUMIDOR NÃO IDENTIFICADO'))}
                </div>
                <div class="center">
                    Via Consumidor
                </div>
                <div class="center" style="margin-top: 20px">
                    Protocolo de Autorização: ${sale.nfce?.protocolo || 'N/A'}<br>
                    Data de Autorização: ${new Date().toLocaleString()}
                </div>
                
                ${qrCodeImg ? `
                    <div class="center" style="margin-top: 20px;">
                        <img src="${qrCodeImg}" width="150" height="150" />
                    </div>
                ` : ''}
                
                <script>
                    window.onload = function() { window.print(); }
                </script>
            </body>
            </html>
        `;
        
        res.send(html);
    } catch (e) {
        console.error(e);
        res.status(500).send('Erro ao gerar impressão: ' + e.message);
    }
};

export const sendPdfEmail = async (req, res) => {
    try {
        const { saleId } = req.params;
        const { emailTo } = req.body;

        if (!emailTo) {
            return res.status(400).json({ ok: false, message: 'E-mail de destino é obrigatório.' });
        }

        // Puxar config de SMTP
        const getConfigValue = async (key) => {
            const setting = await prisma.appSetting.findUnique({ where: { key } });
            return setting ? setting.value : '';
        };

        const host = await getConfigValue('smtp_host');
        const port = await getConfigValue('smtp_port');
        const user = await getConfigValue('smtp_user');
        const pass = await getConfigValue('smtp_password');
        const sender = await getConfigValue('smtp_sender');

        if (!host || !user || !pass) {
            return res.status(400).json({ ok: false, message: 'Configuração SMTP incompleta. Acesse as Configurações de E-mail antes.', emailError: true });
        }

        // Buscar dados da venda e NFC-e (para anexar também o XML autorizado)
        const sale = await prisma.sale.findUnique({
            where: { id: parseInt(saleId) },
            include: { nfce: true }
        });

        // Gerar o PDF nativamente aqui usando o Puppeteer
        const pdfUrl = `${req.protocol}://${req.get('host')}/api/nfce/${saleId}/pdf`;
        
        console.log("[BACKEND-PDF] Iniciando criação de PDF virtual na url:", pdfUrl);

        let pdfBuffer;
        if (sale?.nfce?.modelo === '55') {
            pdfBuffer = await apiNfeClient.baixarPdf(sale.nfce.apiNfeId || sale.nfce.chave);
        } else {
            try {
                const browser = await puppeteer.launch({
                    headless: "new",
                    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage']
                });
                const page = await browser.newPage();
                // Desabilita o alert/print que tá solto no html gerado na outra rota (window.print)
                await page.evaluateOnNewDocument(() => {
                    window.print = () => {};
                });
                await page.goto(pdfUrl, { waitUntil: 'networkidle0' });
                pdfBuffer = await page.pdf({ format: 'A4', printBackground: true });
                await browser.close();
                console.log("[BACKEND-PDF] PDF gerado com sucesso.");
            } catch (pupErr) {
                console.error("[BACKEND-PDF] Erro ao gerar com Puppeteer:", pupErr);
                throw new Error("Não foi possível gerar o arquivo PDF nativo.");
            }
        }

        // Localizar XML da NFC-e (no banco ou na pasta xml_nfce)
        let xmlContent = sale?.nfce?.xml || '';
        const chaveNfce = sale?.nfce?.chave || '';
        if (!xmlContent && chaveNfce) {
            const candidatePaths = [
                path.resolve(__dirname, '..', '..', 'xml_nfce', `${chaveNfce}.xml`),
                path.resolve(__dirname, '..', 'xml_nfce', `${chaveNfce}.xml`)
            ];
            for (const p of candidatePaths) {
                if (fs.existsSync(p)) {
                    xmlContent = fs.readFileSync(p, 'utf-8');
                    break;
                }
            }
        }

        const attachments = [
            {
                filename: `Cupom_Fiscal_NFCe_${saleId}.pdf`,
                content: pdfBuffer,
                contentType: 'application/pdf'
            }
        ];

        if (xmlContent) {
            attachments.push({
                filename: `${chaveNfce || `NFCe_${saleId}`}.xml`,
                content: Buffer.from(xmlContent, 'utf-8'),
                contentType: 'application/xml'
            });
        }

        const cleanPass = String(host).toLowerCase().includes('gmail')
            ? String(pass).replace(/\s+/g, '')
            : pass;

        const transporter = nodemailer.createTransport({
            host: String(host).trim(),
            port: Number(port),
            secure: Number(port) === 465,
            auth: { user: String(user).trim(), pass: cleanPass }
        });

        await transporter.sendMail({
            from: `"${sender || user}" <${String(user).trim()}>`,
            to: String(emailTo).trim(),
            subject: `Cupom Fiscal NFC-e (PDF e XML) - Pedido #${saleId}`,
            text: `Olá!\n\nSeguem em anexo o Cupom Fiscal DANFE NFC-e (PDF)${xmlContent ? ' e o arquivo XML autorizado pela SEFAZ' : ''} referentes à sua compra.\n\nObrigado por comprar conosco!`,
            attachments
        });

        res.json({ ok: true, message: 'Cupom Fiscal (PDF e XML) enviado para o e-mail com sucesso!' });
    } catch (error) {
        console.error('Erro ao enviar PDF/XML por e-mail:', error);
        let friendlyMsg = 'Erro ao enviar e-mail: ' + (error?.message || error);
        if (error?.code === 'EAUTH' || String(error?.message || '').includes('535') || String(error?.message || '').includes('534')) {
            friendlyMsg = 'Falha de autenticação SMTP no Gmail (534/535): O Google não aceita a senha normal do e-mail. Crie uma "Senha de App" de 16 letras na sua Conta Google (Segurança -> Verificação em duas etapas -> Senhas de app) e salve nas Configurações de E-mail.';
        }
        res.status(500).json({ ok: false, message: friendlyMsg });
    }
};

// ═══════════════════════════════════════════════════════════════
// FUNÇÕES DE CONTINGÊNCIA OFFLINE (novas — não alteram nada acima)
// ═══════════════════════════════════════════════════════════════

/**
 * Ativar modo de contingência offline
 * POST /api/nfce/contingencia/ativar
 * Body: { xJust: string (mínimo 15 chars) }
 */
export const ativarContingencia = async (req, res) => {
    try {
        const { xJust } = req.body;
        if (!xJust || xJust.trim().length < 15) {
            return res.status(400).json({ ok: false, message: 'Justificativa obrigatória (mínimo 15 caracteres).' });
        }
        const dhCont = new Date().toISOString();
        await prisma.appSetting.upsert({
            where: { key: 'contingencia_ativa' },
            update: { value: 'true' },
            create: { key: 'contingencia_ativa', value: 'true' }
        });
        await prisma.appSetting.upsert({
            where: { key: 'contingencia_dhCont' },
            update: { value: dhCont },
            create: { key: 'contingencia_dhCont', value: dhCont }
        });
        await prisma.appSetting.upsert({
            where: { key: 'contingencia_xJust' },
            update: { value: xJust.trim() },
            create: { key: 'contingencia_xJust', value: xJust.trim() }
        });

        // Sincroniza autoContingency=true na api-nfe (sem bloquear se offline)
        try {
            const company = await prisma.company.findFirst();
            const cfg = await getApiNfeSettings();
            if (cfg.configured && company?.cnpj) {
                await apiNfeClient.atualizarConfigEmpresa(company.cnpj, { autoContingency: true });
            }
        } catch (syncErr) {
            console.warn('[Contingência] Ativada localmente, mas sync api-nfe falhou:', extractApiError(syncErr));
        }

        return res.json({ ok: true, message: 'Modo de contingência ativado.', dhCont, xJust: xJust.trim() });
    } catch (e) {
        console.error('[Contingência] Erro ao ativar:', e);
        return res.status(500).json({ ok: false, message: e.message });
    }
};

/**
 * Desativar modo de contingência offline e disparar job de retransmissão
 * POST /api/nfce/contingencia/desativar
 */
export const desativarContingencia = async (req, res) => {
    try {
        await prisma.appSetting.upsert({
            where: { key: 'contingencia_ativa' },
            update: { value: 'false' },
            create: { key: 'contingencia_ativa', value: 'false' }
        });

        // Sincroniza autoContingency na api-nfe conforme preferência padrão
        try {
            const company = await prisma.company.findFirst();
            const cfg = await getApiNfeSettings();
            if (cfg.configured && company?.cnpj) {
                await apiNfeClient.atualizarConfigEmpresa(company.cnpj, { autoContingency: cfg.autoContingency });
            }
        } catch (syncErr) {
            console.warn('[Contingência] Desativada localmente, mas sync api-nfe falhou:', extractApiError(syncErr));
        }

        // Dispara job imediatamente em background (não aguarda)
        import('../services/ContingenciaJobService.js')
            .then(({ executarJobAgora }) => executarJobAgora())
            .catch(e => console.error('[Contingência] Erro ao executar job após desativação:', e));

        return res.json({ ok: true, message: 'Modo de contingência desativado. Retransmissão iniciada.' });
    } catch (e) {
        console.error('[Contingência] Erro ao desativar:', e);
        return res.status(500).json({ ok: false, message: e.message });
    }
};

/**
 * Listar NFC-es em contingência
 * GET /api/nfce/contingencia/lista
 */
export const listarContingencias = async (req, res) => {
    try {
        const nfces = await prisma.nfce.findMany({
            where: {
                status: { in: ['CONTINGENCIA', 'CONTINGENCIA_REJEITADA', 'CONTINGENCIA_EXPIRADA', 'INUTILIZADA', 'FILA_OFFLINE'] }
            },
            include: {
                sale: {
                    select: {
                        id: true,
                        total: true,
                        dataVenda: true,
                        tipoVenda: true,
                        cliente: { select: { nome: true } }
                    }
                }
            },
            orderBy: { createdAt: 'desc' }
        });

        const setting = await prisma.appSetting.findUnique({ where: { key: 'contingencia_ativa' } });
        const dhContSetting = await prisma.appSetting.findUnique({ where: { key: 'contingencia_dhCont' } });
        const xJustSetting = await prisma.appSetting.findUnique({ where: { key: 'contingencia_xJust' } });

        const modoAtivo = setting && setting.value === 'true';

        return res.json({
            ok: true,
            modoAtivo,
            dhCont: dhContSetting?.value || null,
            xJust: xJustSetting?.value || null,
            total: nfces.length,
            pendentes: nfces.filter(n => n.status === 'CONTINGENCIA' || n.status === 'FILA_OFFLINE').length,
            filaOffline: nfces.filter(n => n.status === 'FILA_OFFLINE').length,
            rejeitadas: nfces.filter(n => n.status === 'CONTINGENCIA_REJEITADA').length,
            expiradas: nfces.filter(n => n.status === 'CONTINGENCIA_EXPIRADA').length,
            nfces
        });
    } catch (e) {
        console.error('[Contingência] Erro ao listar:', e);
        return res.status(500).json({ ok: false, message: e.message });
    }
};

export const emitirNfceContingencia = async (req, res) => {
    try {
        const { saleId, itemsOverlay, justificativa } = req.body || {};
        if (!saleId) return res.status(400).json({ ok: false, error: 'saleId obrigatório' });

        const sale = await prisma.sale.findUnique({
            where: { id: parseInt(saleId, 10) },
            include: { itens: { include: { product: true } }, nfce: true, cliente: true, caixaVendas: true }
        });
        if (!sale) return res.status(404).json({ ok: false, error: 'Venda não encontrada' });

        applyItemsOverlay(sale, itemsOverlay);

        const company = await prisma.company.findFirst();
        if (!company || !company.cnpj) {
            return res.status(400).json({ ok: false, error: 'Configuração fiscal incompleta (CNPJ não encontrado)' });
        }

        const xJustSetting = await prisma.appSetting.findUnique({ where: { key: 'contingencia_xJust' } });
        const xJust = justificativa || xJustSetting?.value || 'Falha de comunicacao com a SEFAZ';

        const result = await emitirDocumentoViaApiNfe({
            sale,
            company,
            modelo: '65',
            req,
            forcarContingencia: true,
            justificativa: xJust
        });

        return res.status(result.httpStatus).json(result.body);
    } catch (e) {
        const msg = extractApiError(e, 'Erro na emissão em contingência.');
        console.error('[Contingência] Erro ao emitir:', msg);
        return res.status(e?.response?.status === 400 ? 400 : 500).json({ ok: false, error: msg, message: msg });
    }
};

export const retentarContingencia = async (req, res) => {
    try {
        const { nfceId } = req.params;
        const nfce = await prisma.nfce.findUnique({ where: { id: parseInt(nfceId, 10) } });
        if (!nfce) return res.status(404).json({ ok: false, message: 'Documento fiscal não encontrado.' });
        if (!['CONTINGENCIA', 'CONTINGENCIA_REJEITADA', 'FILA_OFFLINE'].includes(nfce.status)) {
            return res.status(400).json({ ok: false, message: `Documento com status "${nfce.status}" não pode ser retentado.` });
        }

        const company = await prisma.company.findFirst();
        if (!company?.cnpj) {
            return res.status(400).json({ ok: false, message: 'Empresa não configurada.' });
        }

        // Caso 1: Estava na FILA_OFFLINE (bar sem internet) — transmite agora para a api-nfe
        if (nfce.status === 'FILA_OFFLINE') {
            const sale = await prisma.sale.findUnique({
                where: { id: nfce.saleId },
                include: { itens: { include: { product: true } }, nfce: true, cliente: true, caixaVendas: true }
            });
            if (!sale) return res.status(404).json({ ok: false, message: 'Venda original não encontrada.' });

            const result = await emitirDocumentoViaApiNfe({
                sale,
                company,
                modelo: nfce.modelo || '65',
                req,
                forcarContingencia: nfce.tpEmis === 9,
                justificativa: nfce.xJust
            });
            return res.status(result.httpStatus).json(result.body);
        }

        // Caso 2: Documento já existe na api-nfe em CONTINGENCIA — dispara retentativa na api-nfe
        const novasTentativas = (nfce.tentativas || 0) + 1;
        await prisma.nfce.update({
            where: { id: nfce.id },
            data: { tentativas: novasTentativas, ultimaTentativa: new Date() }
        });

        const updatedDoc = await apiNfeClient.retentarContingencia(nfce.apiNfeId || nfce.chave);
        const mappedStatus = mapApiNfeStatusToLocal(updatedDoc.status);

        let xmlContent = nfce.xml;
        if (mappedStatus === 'AUTORIZADA') {
            try {
                xmlContent = await apiNfeClient.baixarXml(updatedDoc.chaveAcesso || updatedDoc.id);
                if (xmlContent) saveXmlLocally(company, updatedDoc.chaveAcesso || nfce.chave, xmlContent);
            } catch {}

            await prisma.nfce.update({
                where: { id: nfce.id },
                data: {
                    status: 'AUTORIZADA',
                    protocolo: updatedDoc.protocolo || '',
                    motivo: updatedDoc.motivo || 'Autorizado',
                    xml: xmlContent || nfce.xml,
                    erroUltimo: null
                }
            });

            await prisma.appSetting.upsert({
                where: { key: 'contingencia_ativa' },
                update: { value: 'false' },
                create: { key: 'contingencia_ativa', value: 'false' }
            });

            return res.json({
                ok: true,
                message: 'NFC-e transmitida com sucesso! Protocolo: ' + (updatedDoc.protocolo || ''),
                documento: updatedDoc
            });
        }

        const statusFalha = mappedStatus === 'CONTINGENCIA' ? 'CONTINGENCIA' : 'CONTINGENCIA_REJEITADA';
        await prisma.nfce.update({
            where: { id: nfce.id },
            data: {
                status: statusFalha,
                erroUltimo: updatedDoc.motivo || 'Falha na transmissão'
            }
        });

        return res.status(400).json({
            ok: false,
            message: 'Falha na transmissão: ' + (updatedDoc.motivo || 'SEFAZ indisponível')
        });
    } catch (e) {
        const msg = extractApiError(e, 'Erro ao retentar contingência.');
        console.error('[Contingência] Erro ao retentar:', msg);
        return res.status(e?.response?.status === 400 ? 400 : 500).json({ ok: false, message: msg });
    }
};

export const inutilizarContingencia = async (req, res) => {
    try {
        const { nfceId } = req.params;
        const { xJust, justificativa } = req.body || {};

        const nfce = await prisma.nfce.findUnique({ where: { id: parseInt(nfceId, 10) } });
        if (!nfce) return res.status(404).json({ ok: false, message: 'NFC-e não encontrada.' });

        const company = await prisma.company.findFirst();
        if (!company?.cnpj) return res.status(400).json({ ok: false, message: 'Empresa não configurada.' });

        const justFinal = String(justificativa || xJust || nfce.xJust || 'Numeracao de contingencia nao transmitida').trim();
        if (justFinal.length < 15) {
            return res.status(400).json({ ok: false, message: 'Justificativa deve ter no mínimo 15 caracteres.' });
        }

        // Envio REAL da inutilização na SEFAZ via api-nfe (quando já houve número alocado)
        let respostaSefaz = null;
        if (nfce.numero && nfce.numero > 0) {
            respostaSefaz = await apiNfeClient.inutilizarNumeracao({
                empresaCnpj: company.cnpj,
                modelo: nfce.modelo || '65',
                serie: nfce.serie || 1,
                numeroInicial: nfce.numero,
                numeroFinal: nfce.numero,
                justificativa: justFinal
            });

            if (respostaSefaz?.status !== 'AUTORIZADO') {
                return res.status(400).json({
                    ok: false,
                    message: 'Inutilização rejeitada pela SEFAZ: ' + (respostaSefaz?.motivo || 'Erro desconhecido'),
                    respostaSefaz
                });
            }
        }

        await prisma.nfce.update({
            where: { id: nfce.id },
            data: {
                status: 'INUTILIZADA',
                motivo: 'Inutilizada: ' + (respostaSefaz?.motivo || justFinal),
                protocolo: respostaSefaz?.protocolo || nfce.protocolo,
                erroUltimo: null
            }
        });

        await prisma.nfceEvent.create({
            data: {
                nfceId: nfce.id,
                tipo: 'INUTILIZACAO',
                sequencia: 1,
                status: respostaSefaz?.cStat || '102',
                protocolo: respostaSefaz?.protocolo || null,
                motivo: respostaSefaz?.motivo || justFinal
            }
        });

        return res.json({
            ok: true,
            message: respostaSefaz?.protocolo
                ? `Numeração inutilizada na SEFAZ com sucesso! Protocolo: ${respostaSefaz.protocolo}`
                : 'Registro offline cancelado/inutilizado com sucesso.',
            respostaSefaz
        });
    } catch (e) {
        const msg = extractApiError(e, 'Erro ao inutilizar numeração.');
        console.error('[Contingência] Erro ao inutilizar:', msg);
        return res.status(e?.response?.status === 400 ? 400 : 500).json({ ok: false, message: msg });
    }
};

