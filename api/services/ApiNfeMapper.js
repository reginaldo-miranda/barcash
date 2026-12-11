/**
 * ApiNfeMapper.js
 * Funções puras de tradução entre os modelos do BarCash (Company, Sale, Product, Customer)
 * e o contrato JSON da api-nfe (NFC-e 65 e NF-e 55).
 */

export function cleanDigits(value) {
  return String(value || '').replace(/\D/g, '');
}

export function cleanCnpjCpf(value) {
  return String(value || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

export function mapRegimeToCrt(regimeTributario) {
  const regime = String(regimeTributario || '').toLowerCase().trim();
  if (regime === 'simples_nacional_mei' || regime === 'mei' || regime === '4') return '4';
  if (regime === 'lucro_presumido' || regime === 'lucro_real' || regime === '3') return '3';
  if (regime === '2') return '2';
  return '1';
}

export function mapApiNfeStatusToLocal(apiStatus) {
  switch (String(apiStatus || '').toUpperCase()) {
    case 'AUTORIZADO':
      return 'AUTORIZADA';
    case 'CONTINGENCIA':
      return 'CONTINGENCIA';
    case 'CANCELADO':
      return 'CANCELADA';
    case 'INUTILIZADO':
      return 'INUTILIZADA';
    case 'REJEITADO':
    case 'ERRO_COMUNICACAO':
    default:
      return 'REJEITADA';
  }
}

export function isNetworkError(err) {
  if (!err) return false;
  if (err.response) return false;
  const code = String(err.code || '').toUpperCase();
  const networkCodes = new Set([
    'ECONNREFUSED',
    'ENOTFOUND',
    'ETIMEDOUT',
    'ECONNABORTED',
    'ENETUNREACH',
    'EHOSTUNREACH',
    'EAI_AGAIN',
    'ECONNRESET',
    'ERR_NETWORK',
    'UND_ERR_CONNECT_TIMEOUT'
  ]);
  if (networkCodes.has(code)) return true;
  const msg = String(err.message || '').toLowerCase();
  return (
    msg.includes('network error') ||
    msg.includes('fetch failed') ||
    msg.includes('timeout') ||
    msg.includes('econnrefused') ||
    msg.includes('enotfound')
  );
}

export function extractApiError(err, fallback = 'Erro ao comunicar com a api-nfe.') {
  if (!err) return fallback;
  const data = err.response?.data;
  if (data && typeof data === 'object') {
    if (data.error) return String(data.error);
    if (data.message) return String(data.message);
    if (data.motivo) return String(data.motivo);
  }
  if (typeof data === 'string' && data.trim()) return data.trim();
  return err.message || fallback;
}

export function extractQrCodeFromXml(xml) {
  if (!xml) return null;
  const match = String(xml).match(/<qrCode>(?:<!\[CDATA\[)?([\s\S]*?)(?:\]\]>)?<\/qrCode>/);
  return match ? match[1].trim() : null;
}

export function mapPaymentMethodToTPag(formaPagamento) {
  const forma = String(formaPagamento || '').toLowerCase().trim();
  if (forma === 'dinheiro' || forma === '01') return '01';
  if (forma.includes('credito') || forma.includes('crédito') || forma === '03') return '03';
  if (forma.includes('debito') || forma.includes('débito') || forma === '04') return '04';
  if (forma === 'cartao' || forma === 'cartão') return '03';
  if (forma === 'pix' || forma === '17') return '17';
  if (forma === 'cashback' || forma === 'fidelidade' || forma === '19') return '19';
  return '99';
}

export function buildCompanyApiNfePayload(company, extra = {}) {
  return {
    cnpj: cleanDigits(company.cnpj),
    razaoSocial: company.razaoSocial || 'Empresa',
    nomeFantasia: company.nomeFantasia || company.nomeImpressao || null,
    inscricaoEstadual: company.inscricaoEstadual || null,
    inscricaoMunicipal: company.inscricaoMunicipal || null,
    crt: mapRegimeToCrt(company.regimeTributario),
    uf: String(company.uf || '').toUpperCase().slice(0, 2),
    ibge: cleanDigits(company.ibge),
    logradouro: company.logradouro || 'Rua Principal',
    numero: company.numero || 'SN',
    complemento: company.complemento || null,
    bairro: company.bairro || 'Centro',
    cidade: company.cidade || '',
    cep: cleanDigits(company.cep),
    telefone: company.telefone || null,
    ambiente: company.ambienteFiscal === 'producao' ? 'producao' : 'homologacao',
    cscId: company.cscId ? String(company.cscId) : null,
    ...(company.csc ? { cscToken: String(company.csc) } : {}),
    ...(extra.autoContingency !== undefined ? { autoContingency: Boolean(extra.autoContingency) } : {}),
    ...(extra.reformaAtiva !== undefined ? { reformaAtiva: Boolean(extra.reformaAtiva) } : {}),
    ...(extra.webhookUrl !== undefined ? { webhookUrl: extra.webhookUrl } : {})
  };
}

export function buildPagamentosFromSale(sale, totalCalculado) {
  const pagamentosAgg = {};

  if (Array.isArray(sale.caixaVendas) && sale.caixaVendas.length > 0) {
    for (const cv of sale.caixaVendas) {
      const val = Number(cv.valor || 0);
      if (val <= 0.005) continue;
      const tipo = mapPaymentMethodToTPag(cv.formaPagamento);
      pagamentosAgg[tipo] = Number(((pagamentosAgg[tipo] || 0) + val).toFixed(2));
    }
  }

  const lista = Object.entries(pagamentosAgg)
    .filter(([, valor]) => valor > 0.005)
    .map(([tipo, valor]) => ({ tipo, valor }));

  if (lista.length > 0) return lista;

  // Fallback para colunas da própria venda
  const cashback = Number(sale.cashbackUsado || 0);
  const total = Number(totalCalculado || sale.total || 0);
  const restante = Number(Math.max(0, total - cashback).toFixed(2));
  const fallback = [];

  if (cashback > 0.005) {
    fallback.push({ tipo: '19', valor: Number(cashback.toFixed(2)) });
  }
  if (restante > 0.005 || fallback.length === 0) {
    fallback.push({
      tipo: mapPaymentMethodToTPag(sale.formaPagamento),
      valor: Number((restante > 0.005 ? restante : total).toFixed(2))
    });
  }
  return fallback;
}

export function buildDestinatarioPayload(cliente, override = null) {
  const src = override || cliente;
  if (!src) return undefined;

  const doc = cleanCnpjCpf(src.cnpj || src.cpf || src.documento);
  if (doc.length !== 11 && doc.length !== 14) return undefined;

  const dest = {
    ...(doc.length === 11 ? { cpf: doc } : { cnpj: doc }),
    nome: src.nome || src.razaoSocial || 'CONSUMIDOR',
    ...(src.inscricaoEstadual ? { inscricaoEstadual: cleanDigits(src.inscricaoEstadual) } : {}),
    ...(src.indIEDest ? { indIEDest: String(src.indIEDest) } : {})
  };

  // Endereço (obrigatório em NF-e 55; aceita objeto `endereco` ou campos planos do Customer)
  const end = src.endereco || (
    (src.logradouro || src.enderecoRua || src.cidade || src.cep)
      ? {
          logradouro: src.logradouro || src.enderecoRua || src.endereco || 'Rua Principal',
          numero: src.numero || src.enderecoNumero || 'SN',
          bairro: src.bairro || src.enderecoBairro || 'Centro',
          ibge: src.ibge || src.codigoMunicipio || undefined,
          cidade: src.cidade || undefined,
          uf: src.uf || src.estado || undefined,
          cep: src.cep || undefined
        }
      : null
  );

  if (end) {
    dest.endereco = {
      logradouro: end.logradouro || 'Rua Principal',
      numero: end.numero || 'SN',
      bairro: end.bairro || 'Centro',
      ...(end.ibge ? { ibge: cleanDigits(end.ibge) } : {}),
      ...(end.cidade ? { cidade: end.cidade } : {}),
      ...(end.uf ? { uf: String(end.uf).toUpperCase().slice(0, 2) } : {}),
      ...(end.cep ? { cep: cleanDigits(end.cep) } : {})
    };
  }

  return dest;
}

export function buildSaleFiscalPayload({
  sale,
  company,
  modelo = '65',
  idempotencyKey,
  serie,
  forcarContingencia = false,
  autoContingency,
  justificativa,
  destinatarioOverride = null,
  extra = {}
}) {
  const mod = String(modelo) === '55' ? '55' : '65';
  const itensRaw = Array.isArray(sale.itens) ? sale.itens : [];

  const itens = itensRaw.map((item, idx) => {
    const prod = item.product || {};
    const quantidade = Number(item.quantidade || 1);
    const precoUnitario = Number(item.precoUnitario || 0);

    return {
      codigo: String(prod.codigo || item.productId || item.id || idx + 1),
      ean: prod.codigoBarras || prod.ean || 'SEM GTIN',
      descricao: prod.nome || item.nomeProduto || `Item ${idx + 1}`,
      ncm: cleanDigits(prod.ncm || '00000000').padStart(8, '0').slice(0, 8),
      ...(prod.cest ? { cest: cleanDigits(prod.cest) } : {}),
      cfop: cleanDigits(prod.cfop || (mod === '55' ? '5102' : '5102')) || '5102',
      unidade: String(prod.unidade || 'UN').toUpperCase().slice(0, 6),
      quantidade,
      precoUnitario,
      origem: prod.origem !== undefined && prod.origem !== null ? String(prod.origem) : '0',
      csosn: prod.csosn ? cleanDigits(prod.csosn) : '102',
      ...(prod.icmsSituacao ? { icmsCst: cleanDigits(prod.icmsSituacao) } : {}),
      ...(prod.icmsAliquota !== undefined && prod.icmsAliquota !== null ? { icmsAliquota: Number(prod.icmsAliquota) } : {}),
      ...(prod.ibsCst ? { ibsCst: String(prod.ibsCst) } : {}),
      ...(prod.ibsClassTrib ? { ibsClassTrib: String(prod.ibsClassTrib) } : {}),
      ...(prod.ibsAliquota !== undefined && prod.ibsAliquota !== null ? { ibsAliquota: Number(prod.ibsAliquota) } : {}),
      ...(prod.cbsAliquota !== undefined && prod.cbsAliquota !== null ? { cbsAliquota: Number(prod.cbsAliquota) } : {}),
      ...(prod.isAliquota !== undefined && prod.isAliquota !== null ? { isAliquota: Number(prod.isAliquota) } : {})
    };
  });

  const totalProdutos = itens.reduce((acc, it) => acc + Number((it.quantidade * it.precoUnitario).toFixed(2)), 0);
  const valorOutros = Number(extra.valorOutros ?? sale.deliveryFee ?? 0);
  const valorDesconto = Number(extra.valorDesconto ?? sale.desconto ?? 0);
  const valorFrete = Number(extra.valorFrete ?? 0);
  const valorSeguro = Number(extra.valorSeguro ?? 0);
  const totalCalculado = Number((totalProdutos + valorOutros + valorFrete + valorSeguro - valorDesconto).toFixed(2));

  const pagamentos = Array.isArray(extra.pagamentos) && extra.pagamentos.length > 0
    ? extra.pagamentos
    : buildPagamentosFromSale(sale, totalCalculado);

  const destinatario = buildDestinatarioPayload(sale.cliente, destinatarioOverride);

  const payload = {
    empresaCnpj: cleanDigits(company.cnpj),
    idempotencyKey: idempotencyKey || `barcash-sale-${sale.id}-mod${mod}`,
    serie: Number(serie || company.serieNfce || 1),
    itens,
    pagamentos,
    troco: Number(extra.troco || 0),
    ...(valorOutros > 0 ? { valorOutros } : {}),
    ...(valorDesconto > 0 ? { valorDesconto } : {}),
    ...(valorFrete > 0 ? { valorFrete } : {}),
    ...(valorSeguro > 0 ? { valorSeguro } : {}),
    ...(destinatario ? { destinatario } : {}),
    ...(forcarContingencia ? { forcarContingencia: true } : {}),
    ...(autoContingency !== undefined ? { autoContingency: Boolean(autoContingency) } : {}),
    ...(justificativa ? { justificativa } : {}),
    ...(extra.naturezaOperacao ? { naturezaOperacao: extra.naturezaOperacao } : {}),
    ...(extra.tipoOperacao !== undefined ? { tipoOperacao: String(extra.tipoOperacao) } : {}),
    ...(extra.idDest !== undefined ? { idDest: String(extra.idDest) } : {}),
    ...(extra.finalidade !== undefined ? { finalidade: String(extra.finalidade) } : {}),
    ...(extra.consumidorFinal !== undefined ? { consumidorFinal: String(extra.consumidorFinal) } : {}),
    ...(extra.presenca !== undefined ? { presenca: String(extra.presenca) } : {}),
    ...(extra.modFrete !== undefined ? { modFrete: String(extra.modFrete) } : {}),
    ...(extra.informacoesAdicionais ? { informacoesAdicionais: String(extra.informacoesAdicionais) } : {})
  };

  return payload;
}
