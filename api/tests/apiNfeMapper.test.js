import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildCompanyApiNfePayload,
  buildDestinatarioPayload,
  buildPagamentosFromSale,
  buildSaleFiscalPayload,
  extractApiError,
  extractQrCodeFromXml,
  isNetworkError,
  mapApiNfeStatusToLocal,
  mapRegimeToCrt
} from '../services/ApiNfeMapper.js';

const mockCompany = {
  cnpj: '12.345.678/0001-95',
  razaoSocial: 'Bar Cash LTDA',
  nomeFantasia: 'Bar Cash',
  inscricaoEstadual: '123456789',
  regimeTributario: 'simples_nacional',
  uf: 'rs',
  ibge: '4314902',
  logradouro: 'Av Borges de Medeiros',
  numero: '100',
  bairro: 'Centro',
  cidade: 'Porto Alegre',
  cep: '90020-020',
  ambienteFiscal: 'homologacao',
  serieNfce: 1,
  numeroInicialNfce: 42,
  cscId: '000001',
  csc: 'TOKEN-CSC-123'
};

const mockSale = {
  id: 77,
  total: 115,
  deliveryFee: 15,
  desconto: 0,
  formaPagamento: 'pix',
  cashbackUsado: 10,
  cliente: {
    nome: 'Maria Silva',
    cpf: '123.456.789-01',
    logradouro: 'Rua das Flores',
    numero: '50',
    bairro: 'Centro',
    cidade: 'Porto Alegre',
    uf: 'RS',
    cep: '90010-000',
    ibge: '4314902'
  },
  itens: [
    {
      id: 1,
      productId: 10,
      nomeProduto: 'Hamburguer Artesanal',
      quantidade: 2,
      precoUnitario: 50,
      product: {
        nome: 'Hamburguer Artesanal',
        ncm: '2106.90.90',
        cfop: '5102',
        csosn: '102',
        unidade: 'un',
        origem: 0
      }
    }
  ],
  caixaVendas: [
    { formaPagamento: 'pix', valor: 105 },
    { formaPagamento: 'cashback', valor: 10 }
  ]
};

test('mapRegimeToCrt e mapApiNfeStatusToLocal mapeiam valores corretamente', () => {
  assert.equal(mapRegimeToCrt('simples_nacional'), '1');
  assert.equal(mapRegimeToCrt('simples_nacional_mei'), '4');
  assert.equal(mapRegimeToCrt('lucro_presumido'), '3');
  assert.equal(mapRegimeToCrt('lucro_real'), '3');

  assert.equal(mapApiNfeStatusToLocal('AUTORIZADO'), 'AUTORIZADA');
  assert.equal(mapApiNfeStatusToLocal('CONTINGENCIA'), 'CONTINGENCIA');
  assert.equal(mapApiNfeStatusToLocal('CANCELADO'), 'CANCELADA');
  assert.equal(mapApiNfeStatusToLocal('INUTILIZADO'), 'INUTILIZADA');
  assert.equal(mapApiNfeStatusToLocal('REJEITADO'), 'REJEITADA');
});

test('buildCompanyApiNfePayload sanitiza CNPJ, CEP, IBGE e CRT', () => {
  const payload = buildCompanyApiNfePayload(mockCompany, { autoContingency: true, reformaAtiva: true });
  assert.equal(payload.cnpj, '12345678000195');
  assert.equal(payload.cep, '90020020');
  assert.equal(payload.uf, 'RS');
  assert.equal(payload.crt, '1');
  assert.equal(payload.cscToken, 'TOKEN-CSC-123');
  assert.equal(payload.autoContingency, true);
  assert.equal(payload.reformaAtiva, true);
});

test('buildSaleFiscalPayload monta NFC-e (65) com pagamentos mistos e deliveryFee em valorOutros', () => {
  const payload = buildSaleFiscalPayload({
    sale: mockSale,
    company: mockCompany,
    modelo: '65'
  });

  assert.equal(payload.empresaCnpj, '12345678000195');
  assert.equal(payload.idempotencyKey, 'barcash-sale-77-mod65');
  assert.equal(payload.valorOutros, 15);
  assert.equal(payload.itens.length, 1);
  assert.equal(payload.itens[0].ncm, '21069090');
  assert.deepEqual(payload.pagamentos, [
    { tipo: '17', valor: 105 },
    { tipo: '19', valor: 10 }
  ]);
  assert.equal(payload.destinatario.cpf, '12345678901');
});

test('buildSaleFiscalPayload monta NF-e (55) com endereço do destinatário e fallback de pagamento', () => {
  const saleSemCaixa = { ...mockSale, caixaVendas: [] };
  const payload = buildSaleFiscalPayload({
    sale: saleSemCaixa,
    company: mockCompany,
    modelo: '55',
    extra: { naturezaOperacao: 'VENDA DE MERCADORIA', finalidade: '1' }
  });

  assert.equal(payload.idempotencyKey, 'barcash-sale-77-mod55');
  assert.equal(payload.naturezaOperacao, 'VENDA DE MERCADORIA');
  assert.equal(payload.destinatario.endereco.cep, '90010000');
  assert.deepEqual(payload.pagamentos, [
    { tipo: '19', valor: 10 },
    { tipo: '17', valor: 105 }
  ]);
});

test('isNetworkError distingue queda de internet de erro HTTP da api-nfe', () => {
  assert.equal(isNetworkError({ code: 'ECONNREFUSED', message: 'connect ECONNREFUSED' }), true);
  assert.equal(isNetworkError({ code: 'ETIMEDOUT', message: 'timeout' }), true);
  assert.equal(isNetworkError({ response: { status: 400, data: { error: 'NCM inválido' } } }), false);
  assert.equal(extractApiError({ response: { data: { error: 'NCM inválido' } } }), 'NCM inválido');
});

test('extractQrCodeFromXml extrai URL com ou sem CDATA', () => {
  const xml1 = '<NFe><infNFeSupl><qrCode>https://svrs.rs.gov.br/qr?p=1</qrCode></infNFeSupl></NFe>';
  const xml2 = '<NFe><infNFeSupl><qrCode><![CDATA[https://svrs.rs.gov.br/qr?p=2]]></qrCode></infNFeSupl></NFe>';
  assert.equal(extractQrCodeFromXml(xml1), 'https://svrs.rs.gov.br/qr?p=1');
  assert.equal(extractQrCodeFromXml(xml2), 'https://svrs.rs.gov.br/qr?p=2');
  assert.equal(buildDestinatarioPayload(null), undefined);
  assert.deepEqual(buildPagamentosFromSale({ total: 50, formaPagamento: 'credito' }, 50), [{ tipo: '03', valor: 50 }]);
});
