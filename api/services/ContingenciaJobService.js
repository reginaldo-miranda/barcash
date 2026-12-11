/**
 * ContingenciaJobService.js
 * Job periódico do BarCash integrado à api-nfe:
 *  1) Drena a FILA_OFFLINE (vendas concluídas quando o estabelecimento ficou sem internet)
 *     transmitindo para a api-nfe com a idempotencyKey original da venda.
 *  2) Faz polling na api-nfe das notas em CONTINGENCIA para atualizar status, protocolo
 *     e baixar o XML protocolado (<nfeProc>) para o banco e pasta mensal local.
 */

import prisma from '../lib/prisma.js';
import apiNfeClient, {
    buildSaleFiscalPayload,
    extractApiError,
    extractQrCodeFromXml,
    getApiNfeSettings,
    isNetworkError,
    mapApiNfeStatusToLocal,
    saveXmlLocally
} from './ApiNfeClient.js';

const INTERVAL_MS = Number(process.env.FISCAL_SYNC_INTERVAL_MS || 2 * 60 * 1000);
const MAX_TENTATIVAS_OFFLINE = 20;

let jobInterval = null;
let isRunning = false;

async function isModoContingenciaAtivo() {
    const setting = await prisma.appSetting.findUnique({ where: { key: 'contingencia_ativa' } });
    return setting && setting.value === 'true';
}

async function processarFilaOffline(company) {
    const fila = await prisma.nfce.findMany({
        where: { status: 'FILA_OFFLINE' },
        orderBy: { createdAt: 'asc' },
        take: 20
    });

    if (fila.length === 0) return { networkDown: false };

    console.log(`[FiscalSyncJob] ${fila.length} documento(s) na FILA_OFFLINE aguardando transmissão para api-nfe.`);

    for (const item of fila) {
        const novasTentativas = (item.tentativas || 0) + 1;
        await prisma.nfce.update({
            where: { id: item.id },
            data: { tentativas: novasTentativas, ultimaTentativa: new Date() }
        });

        try {
            const modelo = item.modelo === '55' ? '55' : '65';
            let payload = item.payloadPendente;

            if (!payload || typeof payload !== 'object') {
                const sale = await prisma.sale.findUnique({
                    where: { id: item.saleId },
                    include: { itens: { include: { product: true } }, cliente: true, caixaVendas: true }
                });
                if (!sale) {
                    await prisma.nfce.update({
                        where: { id: item.id },
                        data: { status: 'REJEITADA', erroUltimo: 'Venda original não encontrada.' }
                    });
                    continue;
                }
                payload = buildSaleFiscalPayload({
                    sale,
                    company,
                    modelo,
                    idempotencyKey: item.idempotencyKey || `barcash-sale-${sale.id}-mod${modelo}`,
                    forcarContingencia: item.tpEmis === 9,
                    justificativa: item.xJust || undefined
                });
            }

            const apiResp = modelo === '55'
                ? await apiNfeClient.emitirNfe(payload)
                : await apiNfeClient.emitirNfce(payload);

            const doc = apiResp?.documento;
            if (!doc) continue;

            let xmlContent = '';
            if (['AUTORIZADO', 'CONTINGENCIA'].includes(doc.status)) {
                try {
                    xmlContent = await apiNfeClient.baixarXml(doc.chaveAcesso || doc.id);
                    if (xmlContent) saveXmlLocally(company, doc.chaveAcesso, xmlContent);
                } catch {}
            }

            const qrCodeUrl = modelo === '65' ? (doc.qrCodeUrl || extractQrCodeFromXml(xmlContent)) : null;
            const localStatus = mapApiNfeStatusToLocal(doc.status);
            const isCont = localStatus === 'CONTINGENCIA';
            const dhCont = doc.dhContingencia ? new Date(doc.dhContingencia) : (isCont ? new Date() : null);

            await prisma.nfce.update({
                where: { id: item.id },
                data: {
                    chave: doc.chaveAcesso,
                    apiNfeId: doc.id,
                    numero: Number(doc.numero || 0),
                    serie: Number(doc.serie || 1),
                    status: localStatus,
                    ambiente: doc.ambiente === 'producao' ? 'producao' : 'homologacao',
                    protocolo: doc.protocolo || '',
                    motivo: doc.motivo || null,
                    xml: xmlContent || '',
                    qrCode: qrCodeUrl,
                    urlConsulta: qrCodeUrl,
                    tpEmis: Number(doc.tipoEmissao || 1),
                    dhCont,
                    prazoLimite: isCont ? new Date((dhCont || new Date()).getTime() + 24 * 60 * 60 * 1000) : null,
                    payloadPendente: null,
                    erroUltimo: localStatus === 'REJEITADA' ? (doc.motivo || 'Rejeitada pela SEFAZ') : null
                }
            });

            console.log(`[FiscalSyncJob] ✅ FILA_OFFLINE ID=${item.id} transmitida -> ${localStatus} (Chave=${doc.chaveAcesso})`);
        } catch (err) {
            if (isNetworkError(err)) {
                console.log('[FiscalSyncJob] 🌐 Sem conexão com a api-nfe; aguardando próximo ciclo.');
                await prisma.nfce.update({
                    where: { id: item.id },
                    data: { erroUltimo: extractApiError(err) }
                });
                return { networkDown: true };
            }

            const motivo = extractApiError(err);
            const excedeu = novasTentativas >= MAX_TENTATIVAS_OFFLINE;
            await prisma.nfce.update({
                where: { id: item.id },
                data: {
                    status: excedeu ? 'REJEITADA' : 'FILA_OFFLINE',
                    erroUltimo: motivo
                }
            });
            console.warn(`[FiscalSyncJob] ⚠️ Erro ao transmitir FILA_OFFLINE ID=${item.id}: ${motivo}`);
        }
    }

    return { networkDown: false };
}

async function sincronizarContingencias(company) {
    // 1. Marca contingências vencidas (> 24h)
    const agora = new Date();
    const expiradas = await prisma.nfce.findMany({
        where: {
            status: 'CONTINGENCIA',
            prazoLimite: { lt: agora }
        }
    });

    for (const nfce of expiradas) {
        await prisma.nfce.update({
            where: { id: nfce.id },
            data: {
                status: 'CONTINGENCIA_EXPIRADA',
                erroUltimo: 'Prazo de transmissão esgotado (24h).'
            }
        });
        console.warn(`[FiscalSyncJob] NFC-e ${nfce.chave} marcada como CONTINGENCIA_EXPIRADA.`);
    }

    // 2. Consulta status atualizado na api-nfe para todas as notas em CONTINGENCIA
    const pendentes = await prisma.nfce.findMany({
        where: { status: 'CONTINGENCIA' },
        orderBy: { createdAt: 'asc' },
        take: 20
    });

    if (pendentes.length === 0) return;

    const modoContAtivo = await isModoContingenciaAtivo();
    console.log(`[FiscalSyncJob] Sincronizando ${pendentes.length} documento(s) em CONTINGENCIA com a api-nfe...`);

    for (const nfce of pendentes) {
        const ref = nfce.apiNfeId || nfce.chave;
        if (!ref || ref.startsWith('OFFLINE-')) continue;

        try {
            let apiDoc = await apiNfeClient.buscarDocumento(ref);

            // Se ainda está em CONTINGENCIA na api-nfe e o modo manual foi desativado, solicita retentativa ativa
            if (apiDoc.status === 'CONTINGENCIA' && !modoContAtivo) {
                try {
                    apiDoc = await apiNfeClient.retentarContingencia(ref);
                } catch (retryErr) {
                    if (isNetworkError(retryErr)) return;
                    console.warn(`[FiscalSyncJob] Retentativa contingência ${ref}: ${extractApiError(retryErr)}`);
                }
            }

            if (apiDoc.status === 'AUTORIZADO') {
                let xmlContent = nfce.xml;
                try {
                    const downloaded = await apiNfeClient.baixarXml(apiDoc.chaveAcesso || apiDoc.id);
                    if (downloaded) {
                        xmlContent = downloaded;
                        saveXmlLocally(company, apiDoc.chaveAcesso || nfce.chave, downloaded);
                    }
                } catch {}

                await prisma.nfce.update({
                    where: { id: nfce.id },
                    data: {
                        status: 'AUTORIZADA',
                        protocolo: apiDoc.protocolo || '',
                        motivo: apiDoc.motivo || 'Autorizado',
                        xml: xmlContent || nfce.xml,
                        erroUltimo: null,
                        ultimaTentativa: new Date()
                    }
                });

                if (modoContAtivo) {
                    await prisma.appSetting.upsert({
                        where: { key: 'contingencia_ativa' },
                        update: { value: 'false' },
                        create: { key: 'contingencia_ativa', value: 'false' }
                    });
                }

                console.log(`[FiscalSyncJob] ✅ Contingência ID=${nfce.id} sincronizada -> AUTORIZADA (Protocolo=${apiDoc.protocolo})`);
            } else if (apiDoc.status === 'REJEITADO') {
                await prisma.nfce.update({
                    where: { id: nfce.id },
                    data: {
                        status: 'CONTINGENCIA_REJEITADA',
                        erroUltimo: apiDoc.motivo || 'Rejeitada pela SEFAZ',
                        ultimaTentativa: new Date()
                    }
                });
                console.error(`[FiscalSyncJob] ❌ Contingência ID=${nfce.id} -> CONTINGENCIA_REJEITADA: ${apiDoc.motivo}`);
            } else {
                await prisma.nfce.update({
                    where: { id: nfce.id },
                    data: {
                        tentativas: Number(apiDoc.tentativas || nfce.tentativas || 0),
                        ultimaTentativa: new Date(),
                        erroUltimo: apiDoc.motivo || nfce.erroUltimo
                    }
                });
            }
        } catch (err) {
            if (isNetworkError(err)) {
                console.log('[FiscalSyncJob] 🌐 Sem conexão com a api-nfe durante polling de contingência.');
                return;
            }
            console.warn(`[FiscalSyncJob] Erro ao consultar documento ${ref} na api-nfe: ${extractApiError(err)}`);
        }
    }
}

async function executarJob() {
    if (isRunning) return;
    isRunning = true;

    try {
        const cfg = await getApiNfeSettings();
        if (!cfg.configured) return;

        const company = await prisma.company.findFirst();
        if (!company?.cnpj) return;

        const { networkDown } = await processarFilaOffline(company);
        if (networkDown) return;

        await sincronizarContingencias(company);
    } catch (e) {
        console.error('[FiscalSyncJob] Erro no ciclo:', e?.message || e);
    } finally {
        isRunning = false;
    }
}

export function iniciarContingenciaJob() {
    if (jobInterval) return;
    console.log(`[FiscalSyncJob] Job de sincronização fiscal api-nfe iniciado (intervalo: ${Math.round(INTERVAL_MS / 1000)}s).`);
    executarJob();
    jobInterval = setInterval(executarJob, INTERVAL_MS);
}

export function pararContingenciaJob() {
    if (jobInterval) {
        clearInterval(jobInterval);
        jobInterval = null;
        console.log('[FiscalSyncJob] Job parado.');
    }
}

export async function executarJobAgora() {
    await executarJob();
}
